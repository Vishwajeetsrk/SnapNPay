import type http from 'node:http';
import { z } from 'zod';
import type { BackendEnv } from '../config/env.ts';
import type { IDataRepository } from '../repositories/types.ts';
import { ValidationError } from '../services/validationService.ts';
import { AiOpsStore, PROVIDER_MODEL_CATALOG } from '../services/aiOpsStore.ts';
import { AiOrchestrator } from '../services/aiOrchestrator.ts';
import {
  assertAiAdmin,
  evaluateToolPermission,
} from '../services/aiPermissionEngine.ts';
import { AiProviderRouter } from '../services/aiProviderRouter.ts';
import { redactSecrets } from '../services/aiSecretVault.ts';
import { buildScopedTools } from '../services/aiWorkspaceTools.ts';
import { runSystemCheckMatrix } from '../services/aiWorkspaceToolsHelpers.ts';
import type { AiMode, AiProviderId } from '../types/aiOps.ts';
import type { UserRecord } from '../types/domain.ts';

export interface AiOpsServices {
  store: AiOpsStore;
  router: AiProviderRouter;
  orchestrator: AiOrchestrator;
}

export function createAiOpsServices(env: BackendEnv, repo: IDataRepository): AiOpsServices {
  const store = new AiOpsStore(env, repo);
  const router = new AiProviderRouter(env, store);
  const orchestrator = new AiOrchestrator(env, repo, store, router);
  return { store, router, orchestrator };
}

const providerSchema = z.enum(['CLAUDE', 'GEMINI', 'OPENAI', 'OPENROUTER']);
const modeSchema = z.enum([
  'EXPLAIN',
  'DIAGNOSE',
  'FIX',
  'REVIEW',
  'VERIFY',
  'AUDIT',
  'OPTIMIZE',
  'DOCUMENT',
  'DEPLOY',
]);

const queryBodySchema = z.object({
  prompt: z.string().min(1).max(8000),
  mode: modeSchema.optional(),
  provider: providerSchema.optional(),
  model: z.string().max(120).optional(),
  agentRequestId: z.string().max(80).optional(),
  attachedFile: z
    .object({
      filename: z.string().min(1).max(200),
      content: z.string().max(300000),
    })
    .optional(),
});

export async function handleAiOpsRoute(params: {
  req: http.IncomingMessage;
  path: string;
  method: string;
  user: UserRecord;
  env: BackendEnv;
  repo: IDataRepository;
  ai: AiOpsServices;
  respond: (status: number, body: Record<string, unknown>, cacheControl?: string) => void;
  readJsonBody: (req: http.IncomingMessage) => Promise<Record<string, unknown>>;
}): Promise<boolean> {
  const { req, path, method, user, env, repo, ai, respond, readJsonBody } = params;
  if (!path.startsWith('/api/admin/ai')) return false;

  const snap = await ai.store.getSnapshot(user.email);
  assertAiAdmin(user, snap.permissions);

  if (method === 'GET' && path === '/api/admin/ai/overview') {
    const tools = buildScopedTools(env, repo, snap.ignoredErrorCodes, { router: ai.router, store: ai.store });
    const withTimeout = <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
      Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);
    const [errorCenter, systemCheck] = await Promise.all([
      withTimeout(
        tools['error_center.summary'].execute(user, {}).catch(() => ({ openCount: 0, mismatchCount: 0, errors: [] })),
        7500,
        { openCount: 0, mismatchCount: 0, errors: [], timedOut: true }
      ),
      withTimeout(
        runSystemCheckMatrix({ env, repo, actorEmail: user.email, providers: snap.providers }),
        7500,
        []
      ),
    ]);
    respond(
      200,
      {
        ok: true,
        ...snap,
        modelCatalog: PROVIDER_MODEL_CATALOG,
        errorCenter,
        systemCheck,
      },
      'no-store'
    );
    return true;
  }

  if (method === 'POST' && path === '/api/admin/ai/query') {
    const raw = await readJsonBody(req);
    const parsed = queryBodySchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(
        'Invalid AI Operations query payload.',
        parsed.error.issues.map((i) => i.message)
      );
    }
    const result = await ai.orchestrator.runQuery({
      actor: user,
      prompt: parsed.data.prompt,
      mode: parsed.data.mode as AiMode | undefined,
      provider: parsed.data.provider as AiProviderId | undefined,
      model: parsed.data.model,
      agentRequestId: parsed.data.agentRequestId,
      attachedFile: parsed.data.attachedFile,
    });
    respond(200, { ok: true, result });
    return true;
  }

  const stopMatch = path.match(/^\/api\/admin\/ai\/runs\/([^/]+)\/stop$/);
  if (method === 'POST' && stopMatch) {
    const runId = decodeURIComponent(stopMatch[1]);
    const stopRes = ai.orchestrator.stopRun(runId);
    await ai.store.appendActivity(user.email, {
      agentRequestId: runId,
      adminUser: user.email,
      provider: 'SYSTEM',
      model: 'stop-control',
      mode: 'AUDIT',
      tool: 'orchestrator.stop',
      action: 'STOP_AGENT',
      resource: runId,
      risk: 'LEVEL_1_READ',
      approvalStatus: 'STOPPED',
      timestamp: new Date().toISOString(),
      result: stopRes.stopped ? 'Aborted active run' : 'Run already finished',
    });
    respond(200, { ok: true, ...stopRes });
    return true;
  }

  const provMatch = path.match(/^\/api\/admin\/ai\/providers\/(CLAUDE|GEMINI|OPENAI|OPENROUTER)$/i);
  if (provMatch) {
    const provider = provMatch[1].toUpperCase() as AiProviderId;
    if (method === 'PUT') {
      const body = await readJsonBody(req);
      const updated = await ai.store.saveProviderKey({
        actorEmail: user.email,
        provider,
        apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
        model: typeof body.model === 'string' ? body.model : undefined,
        enabled: body.enabled !== undefined ? Boolean(body.enabled) : undefined,
      });
      await ai.store.appendActivity(user.email, {
        agentRequestId: `KEY-${Date.now()}`,
        adminUser: user.email,
        provider,
        model: updated.model,
        mode: 'AUDIT',
        tool: 'vault.saveProvider',
        action: body.apiKey ? 'SAVE_KEY' : 'UPDATE_PROVIDER',
        resource: provider,
        risk: 'LEVEL_3_HIGH_IMPACT',
        approvalStatus: 'APPROVED',
        timestamp: new Date().toISOString(),
        result: `Configured=${updated.configured} Masked=${updated.maskedKey || 'none'}`,
      });
      respond(200, { ok: true, provider: updated });
      return true;
    }
    if (method === 'DELETE') {
      const updated = await ai.store.deleteProviderKey(user.email, provider);
      await ai.store.appendActivity(user.email, {
        agentRequestId: `KEY-${Date.now()}`,
        adminUser: user.email,
        provider,
        model: updated.model,
        mode: 'AUDIT',
        tool: 'vault.deleteProvider',
        action: 'DELETE_KEY',
        resource: provider,
        risk: 'LEVEL_4_DESTRUCTIVE',
        approvalStatus: 'APPROVED',
        timestamp: new Date().toISOString(),
        result: 'Vault key removed.',
      });
      respond(200, { ok: true, provider: updated });
      return true;
    }
  }

  const provModelsMatch = path.match(/^\/api\/admin\/ai\/providers\/(CLAUDE|GEMINI|OPENAI|OPENROUTER)\/models$/i);
  if (method === 'GET' && provModelsMatch) {
    const provider = provModelsMatch[1].toUpperCase() as AiProviderId;
    const catalogRes = await ai.router.listAvailableModels(user.email, provider);
    respond(200, { ok: true, ...catalogRes }, 'no-store');
    return true;
  }

  const provTestMatch = path.match(/^\/api\/admin\/ai\/providers\/(CLAUDE|GEMINI|OPENAI|OPENROUTER)\/test$/i);
  if (method === 'POST' && provTestMatch) {
    const provider = provTestMatch[1].toUpperCase() as AiProviderId;
    const testRes = await ai.router.testConnection(user.email, provider);
    respond(200, { ...testRes });
    return true;
  }

  if (method === 'PUT' && path === '/api/admin/ai/permissions') {
    const body = await readJsonBody(req);
    const updated = await ai.store.updatePermissions(user.email, body);
    await ai.store.appendActivity(user.email, {
      agentRequestId: `PERM-${Date.now()}`,
      adminUser: user.email,
      provider: 'SYSTEM',
      model: 'policy-engine',
      mode: 'AUDIT',
      tool: 'permissions.update',
      action: 'UPDATE_PERMISSIONS',
      resource: 'AiPermissionMatrix',
      risk: 'LEVEL_3_HIGH_IMPACT',
      approvalStatus: 'APPROVED',
      timestamp: new Date().toISOString(),
      result: 'Updated permission matrix.',
    });
    respond(200, { ok: true, permissions: updated });
    return true;
  }

  if (method === 'PUT' && path === '/api/admin/ai/budget') {
    const body = await readJsonBody(req);
    const updated = await ai.store.updateBudget(user.email, body);
    respond(200, { ok: true, budget: updated });
    return true;
  }

  if (method === 'POST' && path === '/api/admin/ai/errors/ignore') {
    const body = await readJsonBody(req);
    const list = await ai.store.ignoreErrorCode(user.email, String(body.errorCode || ''));
    respond(200, { ok: true, ignoredErrorCodes: list });
    return true;
  }

  if (method === 'POST' && path === '/api/admin/ai/memory') {
    const body = await readJsonBody(req);
    const item = await ai.store.addMemoryItem(user.email, {
      id: String(body.id || `mem-${Date.now()}`),
      category: (String(body.category || 'RUNBOOK').toUpperCase() as 'RUNBOOK' | 'ARCHITECTURE' | 'KNOWN_ISSUE' | 'PAST_REPAIR' | 'RULE'),
      title: redactSecrets(String(body.title || '').slice(0, 120)),
      summary: redactSecrets(String(body.summary || '').slice(0, 1200)),
      sourcePath: typeof body.sourcePath === 'string' ? body.sourcePath.slice(0, 140) : undefined,
      lastVerifiedAt: new Date().toISOString(),
    });
    respond(200, { ok: true, item });
    return true;
  }

  const toolMatch = path.match(/^\/api\/admin\/ai\/tools\/([a-zA-Z0-9._-]+)$/);
  if (method === 'POST' && toolMatch) {
    const toolName = decodeURIComponent(toolMatch[1]);
    const body = await readJsonBody(req);
    const tools = buildScopedTools(env, repo, snap.ignoredErrorCodes, { router: ai.router, store: ai.store });
    const tool = tools[toolName];
    if (!tool) {
      respond(404, { ok: false, errorCode: 'SNP-AI-TOOL-404', message: `Tool ${toolName} is not registered.` });
      return true;
    }
    const perm = evaluateToolPermission({
      user,
      toolName: tool.name,
      risk: tool.risk,
      permissionKey: tool.permissionKey,
      requiresSuperAdmin: tool.requiresSuperAdmin,
      perms: snap.permissions,
    });
    if (!perm.allowed) {
      respond(403, { ok: false, errorCode: 'SNP-AUTH-005', message: perm.reason || 'Tool disabled by policy.' });
      return true;
    }
    if (perm.requiresApproval) {
      const approval = await ai.store.upsertApproval(user.email, {
        approvalId: `APR-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        agentRequestId: `TOOL-${Date.now()}`,
        requestedBy: user.email,
        toolName: tool.name,
        risk: tool.risk,
        title: `Approve ${tool.name}`,
        whatWillChange: tool.description,
        where: tool.name,
        oldValue: 'Current state preserved',
        newValue: redactSecrets(JSON.stringify(body).slice(0, 220)),
        why: tool.description,
        affectedRecords: [],
        rollbackMethod: 'Restore previous snapshot where supported.',
        payload: body,
        status: 'PENDING',
        createdAt: new Date().toISOString(),
      });
      respond(202, { ok: true, approvalRequired: true, approval });
      return true;
    }
    const data = await tool.execute(user, body);
    await ai.store.appendActivity(user.email, {
      agentRequestId: `TOOL-${Date.now()}`,
      adminUser: user.email,
      provider: 'SYSTEM',
      model: 'direct-tool',
      mode: 'DIAGNOSE',
      tool: tool.name,
      action: 'EXECUTE',
      resource: redactSecrets(JSON.stringify(body).slice(0, 120)),
      risk: tool.risk,
      approvalStatus: 'AUTO',
      timestamp: new Date().toISOString(),
      result: 'OK',
    });
    respond(200, { ok: true, approvalRequired: false, data });
    return true;
  }

  const decideMatch = path.match(/^\/api\/admin\/ai\/approvals\/([^/]+)\/decide$/);
  if (method === 'POST' && decideMatch) {
    const body = await readJsonBody(req);
    const decision = String(body.decision || '').toUpperCase() === 'APPROVE' ? 'APPROVE' : 'CANCEL';
    const approval = await ai.orchestrator.decideApproval({
      actor: user,
      approvalId: decodeURIComponent(decideMatch[1]),
      decision,
    });
    respond(200, { ok: true, approval });
    return true;
  }

  const rollbackMatch = path.match(/^\/api\/admin\/ai\/approvals\/([^/]+)\/rollback$/);
  if (method === 'POST' && rollbackMatch) {
    const approval = await ai.orchestrator.rollbackApproval(user, decodeURIComponent(rollbackMatch[1]));
    respond(200, { ok: true, approval });
    return true;
  }

  respond(404, { ok: false, errorCode: 'SNP-NOT-FOUND', message: 'AI Operations endpoint not found.' });
  return true;
}
