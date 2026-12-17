import React, { useMemo, useState } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import {
  type MobileAiMode,
  type MobileAiModelOption,
  type MobileAiProviderId,
} from '../../api/aiOpsClient';
import { AiProviderBrandSvg, WorkspaceToolSvg, type WorkspaceToolKind } from '../../components/BrandMark';
import { Card, PrimaryButton, StatusBadge } from '../../components/UiComponents';
import { DEFAULT_MOBILE_THEME as T } from '../../constants/theme';

const AI_BLUE = '#0052CC';
const AI_INK = '#1A1F2E';
const AI_MUTED = '#64748B';
const AI_BORDER = '#E8E6E3';
const AI_GREEN = '#2D7F4A';
const AI_GREEN_BG = '#F0F7F2';

function redactMobileSecrets(input: string): string {
  return String(input || '')
    .replace(/sk-[a-zA-Z0-9_-]{12,}/g, '[REDACTED]')
    .replace(/AIza[a-zA-Z0-9_-]{16,}/g, '[REDACTED]')
    .replace(/AQ\.[a-zA-Z0-9_.-]{16,}/g, '[REDACTED]')
    .replace(/Bearer\s+[a-zA-Z0-9_.-]{16,}/gi, '[REDACTED]')
    .replace(/-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g, '[REDACTED]');
}

export function friendlyMobileText(raw?: string): string {
  return redactMobileSecrets(String(raw || ''))
    .replace(/\bLockService\b/gi, 'shared update lock')
    .replace(/\bApps Script\b/gi, 'Google Workspace sync')
    .replace(/\bSnapNPay_Registry\b/gi, 'reimbursement tracking log')
    .replace(/\bRegistry\b/gi, 'tracking log')
    .replace(/\bAPI\b/gi, 'SnapNPay server')
    .trim();
}

export function friendlyServiceTitle(service: string): string {
  const s = String(service || '').toLowerCase();
  if (s.includes('sheet') || s.includes('registry')) return 'Google Sheets';
  if (s.includes('drive')) return 'Google Drive';
  if (s.includes('gmail') || s.includes('mail')) return 'Email Notifications';
  if (s.includes('script') || s.includes('bridge')) return 'Workspace Sync';
  if (s.includes('auth') || s.includes('firebase')) return 'Sign-In & Access';
  if (s.includes('ocr') || s.includes('ai')) return 'AI Receipt Reader';
  return service || 'SnapNPay Service';
}

export interface MobileUsageItem {
  date?: string;
  month?: string;
  provider?: string;
  model?: string;
  requests?: number;
  estimatedUsd?: number;
}

export interface MobileMemoryItem {
  id: string;
  category: string;
  title: string;
  summary: string;
  sourcePath?: string;
  lastVerifiedAt: string;
}

export function MobileToolCallsAccordion({
  steps,
}: {
  steps: Array<{ label: string; status: string; detail?: string }>;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!steps || steps.length === 0) return null;

  const toolKindForLabel = (label: string): WorkspaceToolKind => {
    const l = label.toLowerCase();
    if (l.includes('sheet') || l.includes('formula') || l.includes('tab') || l.includes('registry') || l.includes('excel')) {
      return 'sheets';
    }
    if (l.includes('script') || l.includes('bridge') || l.includes('workspace')) return 'apps_script';
    if (l.includes('drive') || l.includes('receipt') || l.includes('file') || l.includes('folder')) return 'drive';
    if (l.includes('mail') || l.includes('notif')) return 'gmail';
    if (l.includes('ocr') || l.includes('ai') || l.includes('vision')) return 'ai';
    return 'server';
  };

  const uniqueTools: WorkspaceToolKind[] = [];
  for (const s of steps) {
    const k = toolKindForLabel(`${s.label} ${s.detail || ''}`);
    if (!uniqueTools.includes(k)) uniqueTools.push(k);
    if (uniqueTools.length >= 4) break;
  }

  return (
    <View style={styles.toolBox}>
      <Pressable
        accessibilityRole="button"
        onPress={() => setExpanded((v) => !v)}
        style={styles.toolHeader}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {uniqueTools.map((toolKind, idx) => (
              <View
                key={`${toolKind}-${idx}`}
                style={[styles.toolStackBadge, idx > 0 && { marginLeft: -8 }, { zIndex: 40 - idx * 5 }]}
              >
                <WorkspaceToolSvg tool={toolKind} size={15} />
              </View>
            ))}
          </View>
          <Text style={styles.toolTitle}>
            Used {steps.length} {steps.length === 1 ? 'tool' : 'tools'}
          </Text>
        </View>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={AI_MUTED} />
      </Pressable>

      {expanded ? (
        <View style={styles.toolList}>
          {steps.map((s, idx) => {
            const st = String(s.status || '').toUpperCase();
            const isOk = st === 'DONE' || st === 'COMPLETE' || st === 'PASS';
            const isFail = st.includes('FAIL') || st.includes('ERR');
            const labelTxt = isOk ? 'Complete' : isFail ? 'Failed' : st === 'STOPPED' ? 'Waiting' : 'Checked';
            const toolKind = toolKindForLabel(`${s.label} ${s.detail || ''}`);
            return (
              <View key={`${s.label}-${idx}`} style={styles.toolRow}>
                <View style={styles.toolStepIconTile}>
                  <WorkspaceToolSvg tool={toolKind} size={14} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.toolStepName}>{friendlyMobileText(s.label)}</Text>
                  {s.detail ? <Text style={styles.toolStepDetail}>{friendlyMobileText(s.detail)}</Text> : null}
                </View>
                <View style={[styles.statusChip, isOk ? styles.chipOk : isFail ? styles.chipErr : styles.chipWarn]}>
                  <Text style={[styles.statusChipTxt, isOk ? styles.txtOk : isFail ? styles.txtErr : styles.txtWarn]}>
                    {labelTxt}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

export function MobileErrorsTab({
  errors,
  onSendToAgent,
}: {
  errors: Array<{
    errorCode: string;
    severity: string;
    service: string;
    occurrences: number;
    sampleMessage: string;
    recommendedFix: string;
  }>;
  onSendToAgent: (prompt: string, mode: MobileAiMode) => void;
}) {
  const [expandedCode, setExpandedCode] = useState<string | null>(null);

  if (errors.length === 0) {
    return (
      <Card>
        <View style={styles.emptyWrap}>
          <Ionicons name="checkmark-circle-outline" size={34} color={T.success} />
          <Text style={styles.emptyTitle}>Everything looks healthy.</Text>
          <Text style={styles.emptySub}>No open issues were detected across expenses, Sheets, or Drive.</Text>
        </View>
      </Card>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      {errors.map((e) => {
        const isOpen = expandedCode === e.errorCode;
        return (
          <Card key={e.errorCode}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Text style={styles.codeMono}>{e.errorCode}</Text>
              <StatusBadge status={e.severity} />
            </View>
            <Text style={styles.metaLine}>
              {friendlyServiceTitle(e.service)} • {e.occurrences} occurrences
            </Text>
            <Text style={styles.cardBodyBold}>{friendlyMobileText(e.recommendedFix || e.sampleMessage)}</Text>
            <View style={{ marginTop: 12 }}>
              <PrimaryButton
                label="Diagnose with AI"
                iconName="sparkles-outline"
                onPress={() => onSendToAgent(`Diagnose error ${e.errorCode}: ${e.sampleMessage}`, 'DIAGNOSE')}
              />
            </View>
            <View style={styles.secondaryRow}>
              <Pressable
                onPress={() => onSendToAgent(`Explain why ${e.errorCode} happened: ${e.sampleMessage}`, 'EXPLAIN')}
                style={styles.textLinkBtn}
              >
                <Text style={styles.textLinkLabel}>Explain simply</Text>
              </Pressable>
              <Pressable
                onPress={() => setExpandedCode(isOpen ? null : e.errorCode)}
                style={styles.textLinkBtn}
              >
                <Text style={styles.textLinkLabel}>{isOpen ? 'Hide details' : 'Technical details'}</Text>
              </Pressable>
            </View>
            {isOpen ? (
              <View style={styles.techBox}>
                <Text style={styles.techText}>{e.sampleMessage}</Text>
              </View>
            ) : null}
          </Card>
        );
      })}
    </View>
  );
}

export function MobileRepairsTab({
  approvals,
  busyKey,
  onApprove,
  onCancel,
  onRollback,
}: {
  approvals: Array<{
    approvalId: string;
    title: string;
    where: string;
    oldValue: string;
    newValue: string;
    risk: string;
    rollbackMethod: string;
    status: string;
    rollbackPayload?: Record<string, unknown>;
  }>;
  busyKey: string;
  onApprove: (id: string, risk: string, title: string) => void;
  onCancel: (id: string) => void;
  onRollback: (id: string) => void;
}) {
  if (approvals.length === 0) {
    return (
      <Card>
        <View style={styles.emptyWrap}>
          <Ionicons name="shield-checkmark-outline" size={34} color={T.primary} />
          <Text style={styles.emptyTitle}>No repairs are waiting for approval.</Text>
          <Text style={styles.emptySub}>Fixes proposed by the AI Agent appear here for your confirmation.</Text>
        </View>
      </Card>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      {approvals.map((a) => (
        <Card key={a.approvalId}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Text style={[styles.cardHeading, { flex: 1 }]}>{a.title}</Text>
            <StatusBadge status={a.status === 'EXECUTED' ? 'PASS' : a.status} />
          </View>
          <Text style={styles.metaLine}>Risk: {a.risk} • {friendlyMobileText(a.where)}</Text>
          <View style={styles.diffBox}>
            <Text style={styles.diffText}>Before: {a.oldValue}</Text>
            <Text style={styles.diffText}>After: {a.newValue}</Text>
            <Text style={styles.rollbackText}>Rollback: {a.rollbackMethod || 'Available'}</Text>
          </View>
          {a.status === 'PENDING' ? (
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <View style={{ flex: 1 }}>
                <PrimaryButton label="Cancel" variant="secondary" disabled={busyKey === a.approvalId} onPress={() => onCancel(a.approvalId)} />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton label="Approve & Fix" loading={busyKey === a.approvalId} onPress={() => onApprove(a.approvalId, a.risk, a.title)} />
              </View>
            </View>
          ) : null}
          {a.status === 'EXECUTED' && a.rollbackPayload ? (
            <View style={{ marginTop: 10 }}>
              <PrimaryButton label="Rollback Change" variant="secondary" disabled={busyKey === a.approvalId} onPress={() => onRollback(a.approvalId)} />
            </View>
          ) : null}
        </Card>
      ))}
    </View>
  );
}

export function MobileActivityTab({
  activity,
}: {
  activity: Array<{
    agentRequestId: string;
    adminUser: string;
    tool: string;
    action: string;
    risk: string;
    result: string;
    timestamp: string;
  }>;
}) {
  const [openIdx, setOpenIdx] = useState<number | null>(null);

  if (activity.length === 0) {
    return (
      <Card>
        <View style={styles.emptyWrap}>
          <Ionicons name="time-outline" size={34} color={T.muted} />
          <Text style={styles.emptyTitle}>No Agent activity yet.</Text>
          <Text style={styles.emptySub}>Recent investigations, checks, and repairs appear in a timeline here.</Text>
        </View>
      </Card>
    );
  }

  return (
    <Card title="Agent Activity Timeline">
      {activity.map((a, idx) => {
        const isOpen = openIdx === idx;
        return (
          <Pressable
            key={`${a.agentRequestId}-${idx}`}
            onPress={() => setOpenIdx(isOpen ? null : idx)}
            style={styles.timelineRow}
          >
            <View style={styles.timePill}>
              <Text style={styles.timePillText}>{a.timestamp.slice(11, 16) || a.timestamp.slice(0, 10)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardBodyBold}>
                {friendlyMobileText(a.action)} • {friendlyServiceTitle(a.tool)}
              </Text>
              <Text style={styles.metaLine}>
                {a.adminUser} • {friendlyMobileText(a.result)}
              </Text>
              {isOpen ? (
                <View style={styles.techBox}>
                  <Text style={styles.techText}>Tool: {a.tool} • Risk: {a.risk}</Text>
                  <Text style={styles.techText}>Request ID: {a.agentRequestId}</Text>
                </View>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </Card>
  );
}

export function MobileUsageTab({
  usage,
  budget,
  onToggleFallback,
}: {
  usage: MobileUsageItem[];
  budget: { maxDailyUsd: number; maxMonthlyUsd: number; preferredProvider: MobileAiProviderId; autoFallback: boolean };
  onToggleFallback: (next: boolean) => void;
}) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const monthStr = todayStr.slice(0, 7);
  const todayUsd = usage.filter((u) => u.date === todayStr).reduce((s, u) => s + Number(u.estimatedUsd || 0), 0);
  const monthUsd = usage.filter((u) => u.month === monthStr).reduce((s, u) => s + Number(u.estimatedUsd || 0), 0);

  const byProv = useMemo(() => {
    const out: Record<MobileAiProviderId, { req: number; usd: number }> = {
      CLAUDE: { req: 0, usd: 0 },
      GEMINI: { req: 0, usd: 0 },
      OPENAI: { req: 0, usd: 0 },
      OPENROUTER: { req: 0, usd: 0 },
    };
    for (const u of usage) {
      const k = String(u.provider || '').toUpperCase() as MobileAiProviderId;
      if (out[k]) {
        out[k].req += Number(u.requests || 0);
        out[k].usd += Number(u.estimatedUsd || 0);
      }
    }
    return out;
  }, [usage]);

  const maxUsd = Math.max(0.0001, ...Object.values(byProv).map((v) => v.usd));

  return (
    <View style={{ gap: 10 }}>
      <Card title="AI Usage & Spend">
        <View style={styles.kpiGrid}>
          <View style={styles.kpiTile}>
            <Text style={styles.kpiVal}>${todayUsd.toFixed(4)}</Text>
            <Text style={styles.kpiLbl}>Today&apos;s usage (Cap ${budget.maxDailyUsd})</Text>
          </View>
          <View style={styles.kpiTile}>
            <Text style={styles.kpiVal}>${monthUsd.toFixed(4)}</Text>
            <Text style={styles.kpiLbl}>Month&apos;s usage (Cap ${budget.maxMonthlyUsd})</Text>
          </View>
          <View style={styles.kpiTile}>
            <Text style={styles.kpiVal}>{budget.preferredProvider}</Text>
            <Text style={styles.kpiLbl}>Primary provider</Text>
          </View>
          <View style={styles.kpiTile}>
            <Text style={styles.kpiVal}>{usage.reduce((s, u) => s + Number(u.requests || 0), 0)}</Text>
            <Text style={styles.kpiLbl}>Total AI checks</Text>
          </View>
        </View>
      </Card>

      <Card title="Provider Breakdown">
        {usage.reduce((s, u) => s + Number(u.requests || 0), 0) === 0 ? (
          <View style={styles.emptyWrap}>
            <Ionicons name="bar-chart-outline" size={28} color={T.muted} />
            <Text style={styles.emptySub}>No AI usage recorded yet. Checks run in the Agent tab will appear here.</Text>
          </View>
        ) : (
          (['CLAUDE', 'GEMINI', 'OPENAI', 'OPENROUTER'] as MobileAiProviderId[]).map((pid) => {
            const item = byProv[pid];
            const pct = item.req > 0 ? Math.max(6, Math.min(100, Math.round((item.usd / maxUsd) * 100))) : 0;
            return (
              <View key={pid} style={{ marginBottom: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                  <Text style={styles.cardBodyBold}>{pid}</Text>
                  <Text style={styles.metaLine}>
                    {item.req} req • ${item.usd.toFixed(4)}
                  </Text>
                </View>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${pct}%` }]} />
                </View>
              </View>
            );
          })
        )}
        <View style={styles.switchRow}>
          <Text style={[styles.cardBodyBold, { flex: 1, paddingRight: 8 }]}>
            Allow automatic fallback between configured providers
          </Text>
          <Switch value={budget.autoFallback} onValueChange={onToggleFallback} />
        </View>
      </Card>
    </View>
  );
}

export function MobileMemoryTab({ memory }: { memory: MobileMemoryItem[] }) {
  const [cat, setCat] = useState<'ALL' | 'Architecture' | 'Rules' | 'Known Issues' | 'Runbooks' | 'Recent Learning'>('ALL');
  const mapCat = (raw: string) => {
    const c = raw.toLowerCase();
    if (c.includes('rule') || c.includes('guard')) return 'Rules';
    if (c.includes('issue') || c.includes('error')) return 'Known Issues';
    if (c.includes('runbook') || c.includes('fix')) return 'Runbooks';
    if (c.includes('learn') || c.includes('recent') || c.includes('repair')) return 'Recent Learning';
    return 'Architecture';
  };
  const filtered = cat === 'ALL' ? memory : memory.filter((m) => mapCat(m.category) === cat);

  if (memory.length === 0) {
    return (
      <Card>
        <View style={styles.emptyWrap}>
          <Ionicons name="book-outline" size={34} color={T.muted} />
          <Text style={styles.emptyTitle}>SnapNPay hasn&apos;t stored project knowledge here yet.</Text>
        </View>
      </Card>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {(['ALL', 'Architecture', 'Rules', 'Known Issues', 'Runbooks', 'Recent Learning'] as const).map((c) => (
            <Pressable
              key={c}
              onPress={() => setCat(c)}
              style={[styles.filterChip, cat === c && styles.filterChipActive]}
            >
              <Text style={[styles.filterChipTxt, cat === c && { color: '#fff' }]}>{c}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
      {filtered.map((m) => (
        <Card key={m.id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Text style={[styles.cardHeading, { flex: 1 }]}>{m.title}</Text>
            <StatusBadge status="PASS" />
          </View>
          <Text style={styles.metaLine}>{friendlyMobileText(m.summary)}</Text>
          {m.sourcePath ? <Text style={[styles.metaLine, { marginTop: 6 }]}>Source: {m.sourcePath}</Text> : null}
        </Card>
      ))}
    </View>
  );
}

export function MobilePermissionsTab({
  permissions,
  onToggle,
}: {
  permissions: Record<string, boolean | string[]>;
  onToggle: (key: string, nextVal: boolean) => void;
}) {
  const [group, setGroup] = useState<'workspace' | 'repair' | 'code'>('workspace');

  const groups: Record<'workspace' | 'repair' | 'code', Array<[string, string]>> = {
    workspace: [
      ['sheetsRead', 'Google Sheets Read & Formula Audit'],
      ['driveRead', 'Google Drive Receipt Verification'],
      ['gmailRead', 'Gmail Alert History Read'],
      ['gmailSendWhitelisted', 'Send Approved Notification Emails'],
    ],
    repair: [
      ['sheetsSafeRepair', 'Safe Sheet Header & Formula Repair'],
      ['sheetsAdminEdit', 'Admin Approved Cell Edit'],
      ['driveRepairLinks', 'Repair Broken Receipt Links'],
      ['autoSafeRepair', 'Automatic Level-2 Safe Repairs'],
    ],
    code: [
      ['appsScriptInspect', 'Google Workspace Script Check'],
      ['codeRead', 'Repository Architecture Read'],
      ['deploymentInspect', 'Deployment Health Inspection'],
    ],
  };

  return (
    <View style={{ gap: 10 }}>
      <Card title="AI Access Categories">
        <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
          {(
            [
              ['workspace', 'Google Workspace'],
              ['repair', 'Data Repair'],
              ['code', 'System & Code'],
            ] as const
          ).map(([id, lbl]) => (
            <Pressable
              key={id}
              onPress={() => setGroup(id)}
              style={[styles.filterChip, group === id && styles.filterChipActive]}
            >
              <Text style={[styles.filterChipTxt, group === id && { color: '#fff' }]}>{lbl}</Text>
            </Pressable>
          ))}
        </View>
        {groups[group].map(([k, label]) => (
          <View key={k} style={styles.switchRow}>
            <Text style={[styles.cardBodyBold, { flex: 1, paddingRight: 10 }]}>{label}</Text>
            <Switch value={Boolean(permissions?.[k])} onValueChange={(v) => onToggle(k, v)} />
          </View>
        ))}
      </Card>

      <Card title="Hard Security Rules">
        <Text style={styles.ruleOk}>✓ Allowed automatically: Read-only diagnostics</Text>
        <Text style={styles.ruleWarn}>⚠ Approval required: Financial edits, user roles &amp; deploys</Text>
        <Text style={styles.ruleBlock}>✕ Always blocked: Reveal API keys, passwords or bypass access</Text>
      </Card>
    </View>
  );
}

export function MobileSystemCheckTab({
  checks,
}: {
  checks: Array<{ service: string; status: string; what: string; howToFix: string }>;
}) {
  const [openService, setOpenService] = useState<string | null>(null);
  return (
    <Card title="System Readiness Check">
      {checks.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Ionicons name="pulse-outline" size={30} color={T.muted} />
          <Text style={styles.emptySub}>No system readiness checks available yet. Pull to refresh.</Text>
        </View>
      ) : null}
      {checks.map((s) => {
        const isOpen = openService === s.service;
        return (
          <Pressable
            key={s.service}
            onPress={() => setOpenService(isOpen ? null : s.service)}
            style={styles.timelineRow}
          >
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <Text style={styles.cardHeading}>{friendlyServiceTitle(s.service)}</Text>
                <StatusBadge status={s.status === 'READY' ? 'PASS' : s.status} />
              </View>
              <Text style={styles.metaLine}>{friendlyMobileText(s.what)}</Text>
              {isOpen ? (
                <View style={styles.techBox}>
                  <Text style={styles.techText}>Service ID: {s.service}</Text>
                  {s.howToFix ? <Text style={styles.techText}>Action: {s.howToFix}</Text> : null}
                </View>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </Card>
  );
}

export function MobileProvidersTab({
  providers,
  modelCatalog,
  liveCatalog,
  preferredProvider,
  keyDrafts,
  modelDrafts,
  busyKey,
  onChangeKey,
  onChangeModel,
  onRefreshModels,
  onSave,
  onTest,
  onSetDefault,
}: {
  providers: Record<MobileAiProviderId, { provider: MobileAiProviderId; enabled: boolean; configured: boolean; maskedKey?: string; model: string; status: string }>;
  modelCatalog?: Record<MobileAiProviderId, MobileAiModelOption[]>;
  liveCatalog: Partial<Record<MobileAiProviderId, MobileAiModelOption[]>>;
  preferredProvider: MobileAiProviderId;
  keyDrafts: Partial<Record<MobileAiProviderId, string>>;
  modelDrafts: Partial<Record<MobileAiProviderId, string>>;
  busyKey: string;
  onChangeKey: (pid: MobileAiProviderId, v: string) => void;
  onChangeModel: (pid: MobileAiProviderId, v: string) => void;
  onRefreshModels: (pid: MobileAiProviderId) => void;
  onSave: (pid: MobileAiProviderId) => void;
  onTest: (pid: MobileAiProviderId) => void;
  onSetDefault: (pid: MobileAiProviderId) => void;
}) {
  const [openConfig, setOpenConfig] = useState<Partial<Record<MobileAiProviderId, boolean>>>({});
  return (
    <View style={{ gap: 10 }}>
      {(['CLAUDE', 'GEMINI', 'OPENAI', 'OPENROUTER'] as MobileAiProviderId[]).map((pid) => {
        const p = providers?.[pid];
        const models = liveCatalog[pid] || modelCatalog?.[pid] || [];
        const currentModel = modelDrafts[pid] ?? p?.model ?? '';
        const isDefault = preferredProvider === pid;
        const isOpen = Boolean(openConfig[pid]);

        return (
          <Card key={pid}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <AiProviderBrandSvg provider={pid} size={28} />
                <View style={{ flex: 1, flexShrink: 1 }}>
                  <Text style={styles.cardHeading}>
                    {pid} {isDefault ? '★ Default' : ''}
                  </Text>
                  <Text style={styles.metaLine} numberOfLines={2}>
                    Key: {p?.maskedKey || 'Not set'} • {p?.model || 'Default'}
                  </Text>
                </View>
              </View>
              <StatusBadge status={p?.status === 'CONNECTED' ? 'PASS' : p?.status || 'NOT_CONFIGURED'} />
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label={isOpen ? 'Close Config' : 'Configure'}
                  variant="secondary"
                  onPress={() => setOpenConfig((prev) => ({ ...prev, [pid]: !isOpen }))}
                />
              </View>
              {!isDefault ? (
                <View style={{ flex: 1 }}>
                  <PrimaryButton label="Set Default" onPress={() => onSetDefault(pid)} />
                </View>
              ) : (
                <View style={{ flex: 1 }}>
                  <PrimaryButton label="Test" variant="secondary" onPress={() => onTest(pid)} />
                </View>
              )}
            </View>

            {isOpen ? (
              <View style={{ marginTop: 12, borderTopWidth: 1, borderTopColor: T.border, paddingTop: 12 }}>
                <TextInput
                  value={keyDrafts[pid] || ''}
                  onChangeText={(v) => onChangeKey(pid, v)}
                  placeholder={`Enter ${pid} API Key (Encrypted Vault)`}
                  secureTextEntry
                  style={styles.input}
                />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
                  <Text style={styles.metaLine}>Choose or type model ({models.length} available)</Text>
                  <Pressable
                    accessibilityRole="button"
                    hitSlop={8}
                    style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 }}
                    onPress={() => onRefreshModels(pid)}
                  >
                    <Text style={{ color: T.primary, fontWeight: '800', fontSize: 12 }}>
                      {busyKey === `models_${pid}` ? 'Fetching…' : 'Refresh List'}
                    </Text>
                  </Pressable>
                </View>
                {models.length > 0 ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {models.slice(0, 12).map((m) => (
                        <Pressable
                          key={m.id}
                          onPress={() => onChangeModel(pid, m.id)}
                          style={[styles.filterChip, currentModel === m.id && styles.filterChipActive]}
                        >
                          <Text style={[styles.filterChipTxt, currentModel === m.id && { color: '#fff' }]}>
                            {m.label || m.id}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </ScrollView>
                ) : null}
                <TextInput
                  value={currentModel}
                  onChangeText={(v) => onChangeModel(pid, v)}
                  placeholder={`Model ID for ${pid}`}
                  style={[styles.input, { marginTop: 8 }]}
                />
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                  <View style={{ flex: 1 }}>
                    <PrimaryButton label="Save Key / Model" onPress={() => onSave(pid)} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <PrimaryButton label="Test" variant="secondary" onPress={() => onTest(pid)} />
                  </View>
                </View>
              </View>
            ) : null}
          </Card>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  toolBox: {
    marginTop: 10,
    borderTopWidth: 1,
    borderTopColor: AI_BORDER,
    paddingTop: 6,
  },
  toolHeader: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  toolStackBadge: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolStepIconTile: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolTitle: { fontSize: 13, fontWeight: '600', color: AI_MUTED },
  toolList: {
    marginTop: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: AI_BORDER,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  toolRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  toolStepName: { fontSize: 12.5, fontWeight: '600', color: AI_INK },
  toolStepDetail: { fontSize: 11.5, color: AI_MUTED, marginTop: 2 },
  statusChip: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  chipOk: { backgroundColor: AI_GREEN_BG },
  chipWarn: { backgroundColor: '#FEF3C7' },
  chipErr: { backgroundColor: '#FEE2E2' },
  statusChipTxt: { fontSize: 10.5, fontWeight: '700' },
  txtOk: { color: AI_GREEN },
  txtWarn: { color: '#92400E' },
  txtErr: { color: '#991B1B' },
  emptyWrap: { alignItems: 'center', paddingVertical: 20, gap: 6 },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: AI_INK, textAlign: 'center' },
  emptySub: { fontSize: 13, color: AI_MUTED, textAlign: 'center' },
  codeMono: { fontSize: 13, fontWeight: '800', color: AI_INK },
  metaLine: { fontSize: 12.5, color: AI_MUTED, marginTop: 2 },
  cardHeading: { fontSize: 15, fontWeight: '800', color: AI_INK },
  cardBodyBold: { fontSize: 13.5, fontWeight: '600', color: AI_INK, marginTop: 4 },
  secondaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  textLinkBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  textLinkLabel: { fontSize: 12.5, fontWeight: '700', color: AI_BLUE },
  techBox: { marginTop: 8, borderRadius: 10, backgroundColor: '#FAF9F7', padding: 10, gap: 4 },
  techText: { fontSize: 12, color: AI_MUTED },
  diffBox: { marginTop: 8, borderRadius: 10, backgroundColor: '#F0F5FF', borderWidth: 1, borderColor: '#D6E4FF', padding: 10, gap: 3 },
  diffText: { fontSize: 12.5, color: AI_INK },
  rollbackText: { fontSize: 12, color: AI_GREEN, fontWeight: '700' },
  timelineRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: AI_BORDER },
  timePill: { borderRadius: 8, backgroundColor: '#F0F5FF', paddingHorizontal: 8, paddingVertical: 4 },
  timePillText: { fontSize: 11.5, fontWeight: '700', color: AI_BLUE },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiTile: { width: '48%', borderRadius: 12, borderWidth: 1, borderColor: AI_BORDER, backgroundColor: '#FAF9F7', padding: 12 },
  kpiVal: { fontSize: 18, fontWeight: '800', color: AI_BLUE },
  kpiLbl: { fontSize: 11.5, color: AI_MUTED, marginTop: 2 },
  barTrack: { height: 8, borderRadius: 4, backgroundColor: '#E2E8F0', overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: AI_BLUE, borderRadius: 4 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: AI_BORDER },
  filterChip: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: AI_BORDER, backgroundColor: '#fff' },
  filterChipActive: { backgroundColor: AI_BLUE, borderColor: AI_BLUE },
  filterChipTxt: { fontSize: 12.5, fontWeight: '700', color: AI_INK },
  ruleOk: { fontSize: 13, color: '#166534', fontWeight: '600', marginBottom: 6 },
  ruleWarn: { fontSize: 13, color: '#92400E', fontWeight: '600', marginBottom: 6 },
  ruleBlock: { fontSize: 13, color: '#991B1B', fontWeight: '600' },
  input: { minHeight: 44, borderWidth: 1, borderColor: T.border, borderRadius: 12, paddingHorizontal: 12, backgroundColor: '#fff', color: T.text },
});
