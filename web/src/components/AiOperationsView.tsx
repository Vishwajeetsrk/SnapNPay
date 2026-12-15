import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Bot,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  OctagonX,
  Play,
  RefreshCw,
  RotateCcw,
  Shield,
  Sliders,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  aiOpsWebApi,
  type AiApprovalDto,
  type AiMode,
  type AiModelOptionDto,
  type AiOverviewDto,
  type AiProviderId,
  type AiQueryResultDto,
} from '../apiAiOps';
import { AiProviderBrandSvg } from './BrandMark';

type AiSubTab = 'AGENT' | 'ERRORS' | 'REPAIRS' | 'PROVIDERS' | 'PERMISSIONS' | 'USAGE' | 'ACTIVITY' | 'MEMORY';

const MODES: AiMode[] = ['EXPLAIN', 'DIAGNOSE', 'FIX', 'REVIEW', 'VERIFY', 'AUDIT', 'OPTIMIZE', 'DOCUMENT', 'DEPLOY'];
const QUICK_PROMPTS = [
  'Calculate total expenses & breakdown across Excel sheet',
  'Run AI Vision OCR check on pending receipts',
  "Why are today's reimbursements failing?",
  'Inspect Google Sheet workbook, headers & formulas',
  'Check why a user cannot sign in',
  'Check broken Drive receipt links & folders',
  'Where is login & receipt upload implemented?',
];

export function AiOperationsView() {
  const [subTab, setSubTab] = useState<AiSubTab>('AGENT');
  const [overview, setOverview] = useState<AiOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');

  // Agent Console state
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<AiMode>('DIAGNOSE');
  const [selectedProvider, setSelectedProvider] = useState<AiProviderId | ''>('');
  const [selectedModel, setSelectedModel] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<AiQueryResultDto | null>(null);
  const [attachedFile, setAttachedFile] = useState<{ filename: string; content: string } | null>(null);

  // BYOK Provider Key Form state
  const [keyInputs, setKeyInputs] = useState<Partial<Record<AiProviderId, string>>>({});
  const [modelInputs, setModelInputs] = useState<Partial<Record<AiProviderId, string>>>({});
  const [liveCatalog, setLiveCatalog] = useState<Partial<Record<AiProviderId, AiModelOptionDto[]>>>({});
  const [modelSource, setModelSource] = useState<Partial<Record<AiProviderId, string>>>({});
  const [busyKey, setBusyKey] = useState('');

  async function refreshProviderCatalog(pid: AiProviderId) {
    setBusyKey(`models_${pid}`);
    try {
      const r = await aiOpsWebApi.listProviderModels(pid);
      setLiveCatalog((prev) => ({ ...prev, [pid]: r.models }));
      setModelSource((prev) => ({ ...prev, [pid]: r.note || (r.source === 'LIVE_API' ? `Live API (${r.models.length} models)` : `Catalog (${r.models.length} models)`) }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : `Unable to fetch ${pid} models`);
    } finally {
      setBusyKey('');
    }
  }

  async function reloadOverview() {
    setErr('');
    try {
      const res = await aiOpsWebApi.getOverview();
      setOverview(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load AI Operations Center.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reloadOverview();
  }, []);

  async function handleRunQuery(customPrompt?: string, customMode?: AiMode) {
    const q = (customPrompt ?? prompt).trim();
    if (!q || runningId) return;
    const reqId = `AGT-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    setRunningId(reqId);
    setErr('');
    setNotice('');
    try {
      const res = await aiOpsWebApi.queryAgent({
        prompt: q,
        mode: customMode || mode,
        provider: selectedProvider || undefined,
        model: selectedModel.trim() || undefined,
        agentRequestId: reqId,
        attachedFile: attachedFile || undefined,
      });
      setLatestResult(res.result);
      await reloadOverview();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Agent run failed.');
    } finally {
      setRunningId(null);
    }
  }

  async function handleStopAgent() {
    if (!runningId) return;
    try {
      await aiOpsWebApi.stopRun(runningId);
      setNotice(`Stopped agent run ${runningId}. Completed steps remain audited.`);
      setRunningId(null);
      await reloadOverview();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Stop request failed.');
    }
  }

  async function handleApprovalDecision(approval: AiApprovalDto, decision: 'APPROVE' | 'CANCEL') {
    setBusyKey(approval.approvalId);
    setErr('');
    try {
      const res = await aiOpsWebApi.decideApproval(approval.approvalId, decision);
      setNotice(`${res.approval.title}: ${res.approval.status}`);
      await reloadOverview();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Approval action failed.');
    } finally {
      setBusyKey('');
    }
  }

  const aiTabs: Array<{ id: AiSubTab; label: string; icon: JSX.Element }> = [
    { id: 'AGENT', label: 'Agent', icon: <Bot size={14} /> },
    { id: 'ERRORS', label: `Errors (${overview?.errorCenter.openCount ?? 0})`, icon: <AlertTriangle size={14} /> },
    { id: 'REPAIRS', label: `Repairs (${(overview?.approvals || []).filter((a) => a.status === 'PENDING').length})`, icon: <Wrench size={14} /> },
    { id: 'PROVIDERS', label: 'Providers', icon: <KeyRound size={14} /> },
    { id: 'PERMISSIONS', label: 'Permissions', icon: <Lock size={14} /> },
    { id: 'USAGE', label: 'Usage', icon: <BarChart3 size={14} /> },
    { id: 'ACTIVITY', label: 'Activity', icon: <Activity size={14} /> },
    { id: 'MEMORY', label: 'Memory', icon: <BookOpen size={14} /> },
  ];

  const todayStr = new Date().toISOString().slice(0, 10);
  const monthStr = todayStr.slice(0, 7);
  const todayUsd = (overview?.usage || []).filter((u) => u.date === todayStr).reduce((s, u) => s + u.estimatedUsd, 0);
  const monthUsd = (overview?.usage || []).filter((u) => u.month === monthStr).reduce((s, u) => s + u.estimatedUsd, 0);

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="card">
        <div className="toolbar-row" style={{ marginBottom: 10 }}>
          <div>
            <h3 className="card-title" style={{ marginBottom: 2, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Shield size={18} color="var(--green)" /> SnapNPay AI Operations Center (Admin Only)
            </h3>
            <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
              Zero-overwrite workbook diagnostics, RNP traces, Drive/Gmail checks, BYOK Secret Vault & approval-gated repairs.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {runningId ? (
              <button type="button" className="btn btn-danger" onClick={() => void handleStopAgent()}>
                <OctagonX size={15} /> STOP AGENT
              </button>
            ) : null}
            <button type="button" className="btn btn-secondary" onClick={() => void reloadOverview()}>
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        </div>

        <div className="nav-pills">
          {aiTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`nav-btn ${subTab === t.id ? 'active' : ''}`}
              onClick={() => setSubTab(t.id)}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        {err ? <div className="badge badge-err" style={{ marginTop: 10, padding: '8px 12px', borderRadius: 10 }}>{err}</div> : null}
        {notice ? <div className="badge badge-ok" style={{ marginTop: 10, padding: '8px 12px', borderRadius: 10 }}>{notice}</div> : null}
      </div>

      {loading && !overview ? <div className="card">Loading AI Operations Center…</div> : null}

      {subTab === 'AGENT' ? (
        <div className="grid-2">
          <div className="card">
            <h4 className="card-title">Ask, Trace, Diagnose or Prepare Safe Fix</h4>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
              {MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`nav-btn ${mode === m ? 'active' : ''}`}
                  style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }}
                  onClick={() => setMode(m)}
                >
                  {m}
                </button>
              ))}
            </div>
            <div className="grid-2" style={{ gap: 10 }}>
              <div className="field" style={{ marginBottom: 8 }}>
                <label>Preferred Provider (Explicit — no silent switching)</label>
                <select
                  className="select"
                  value={selectedProvider}
                  onChange={(e) => {
                    const nextP = (e.target.value || '') as AiProviderId | '';
                    setSelectedProvider(nextP);
                    setSelectedModel('');
                  }}
                >
                  <option value="">Default ({overview?.budget.preferredProvider || 'CLAUDE'})</option>
                  {(['CLAUDE', 'GEMINI', 'OPENAI', 'OPENROUTER'] as AiProviderId[]).map((p) => (
                    <option key={p} value={p}>
                      {p} ({overview?.providers[p]?.configured ? overview.providers[p].status : 'Not Configured'})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field" style={{ marginBottom: 8 }}>
                <label>Model Selection (All Models Unlocked)</label>
                {(() => {
                  const activeProv = (selectedProvider || overview?.budget.preferredProvider || 'CLAUDE') as AiProviderId;
                  const models = liveCatalog[activeProv] || overview?.modelCatalog?.[activeProv] || [];
                  const savedModel = overview?.providers[activeProv]?.model || '';
                  return (
                    <select
                      className="select"
                      value={selectedModel}
                      onChange={(e) => setSelectedModel(e.target.value)}
                    >
                      <option value="">Provider Default ({savedModel || 'Auto'})</option>
                      {models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} {m.supportsVision ? '• Vision' : ''}
                        </option>
                      ))}
                    </select>
                  );
                })()}
              </div>
            </div>
            <div className="field">
              <label>Operational Request or Trace Command</label>
              <textarea
                className="textarea"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="e.g. Trace reimbursement RNP-20261214-XXXX, or Why can't Vishwajeet log in?"
              />
            </div>
            <div className="field">
              <label>Optional Workbook Export / CSV / JSON / Log Attachment</label>
              <input
                type="file"
                accept=".csv,.json,.md,.txt,.log"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) {
                    setAttachedFile(null);
                    return;
                  }
                  const text = await f.text();
                  setAttachedFile({ filename: f.name, content: text.slice(0, 150000) });
                }}
              />
              {attachedFile ? (
                <div style={{ fontSize: 12, color: 'var(--green)', marginTop: 4 }}>
                  Attached: {attachedFile.filename} ({Math.round(attachedFile.content.length / 1024)} KB)
                </div>
              ) : null}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={Boolean(runningId) || !prompt.trim()}
                onClick={() => void handleRunQuery()}
              >
                <Play size={15} /> {runningId ? 'Running Operational Checks…' : `Run (${mode})`}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  const id = window.prompt('Enter Reimbursement ID (RNP-...) or MOB-... clientRequestId:');
                  if (id) {
                    setPrompt(`Trace reimbursement ${id.trim()}`);
                    void handleRunQuery(`Trace reimbursement ${id.trim()}`, 'DIAGNOSE');
                  }
                }}
              >
                Trace RNP-XXXX
              </button>
            </div>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--secondary)', marginBottom: 6 }}>Quick Actions</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }}
                  onClick={() => {
                    setPrompt(qp);
                    void handleRunQuery(qp, 'DIAGNOSE');
                  }}
                >
                  {qp}
                </button>
              ))}
            </div>
          </div>

          <div className="card">
            <h4 className="card-title">Operational Output & Progress</h4>
            {!latestResult ? (
              <div style={{ fontSize: 13.5, color: 'var(--muted)' }}>
                Run a query on the left to inspect Google Sheets workbook formulas, Drive receipts, user login blockers, or trace claims. Financial edits always pause for your explicit confirmation.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <span className="badge badge-ok">{latestResult.providerUsed} • {latestResult.modelUsed}</span>
                  <span className="badge badge-warn">{latestResult.risk}</span>
                </div>
                <div style={{ padding: 12, borderRadius: 12, background: 'var(--warm)', border: '1px solid var(--border)' }}>
                  <div style={{ fontWeight: 800, color: 'var(--deep-green)', marginBottom: 4 }}>Plain-Language Summary</div>
                  <div style={{ fontSize: 13.5, whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{latestResult.simpleExplanation}</div>
                </div>
                <div style={{ fontSize: 13, lineHeight: 1.7 }}>
                  <div><strong>What Happened:</strong> {latestResult.whatHappened}</div>
                  <div><strong>Where:</strong> {latestResult.where}</div>
                  <div><strong>Why:</strong> {latestResult.why}</div>
                  <div><strong>What I Did:</strong> {latestResult.whatIDid}</div>
                  <div><strong>Result:</strong> {latestResult.result}</div>
                  <div><strong>Next Step:</strong> {latestResult.nextStep}</div>
                </div>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--secondary)', marginBottom: 4 }}>Operational Steps</div>
                  {latestResult.steps.map((s, idx) => (
                    <div key={idx} style={{ fontSize: 12.5, padding: '2px 0' }}>
                      {s.status === 'DONE' ? '✓' : s.status === 'STOPPED' ? '■' : '✕'} {s.label} {s.detail ? `(${s.detail})` : ''}
                    </div>
                  ))}
                </div>
                {latestResult.links && latestResult.links.length > 0 ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {latestResult.links.map((lnk, idx) => (
                      <a
                        key={`${lnk.url}_${idx}`}
                        href={lnk.url}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-secondary"
                        style={{ minHeight: 30, padding: '4px 10px', fontSize: 12 }}
                      >
                        {lnk.label}
                      </a>
                    ))}
                  </div>
                ) : null}
                {latestResult.previewTable && latestResult.previewTable.rows.length > 0 ? (
                  <div className="table-scroll" style={{ padding: 10, borderRadius: 12, border: '1px solid var(--border)', background: '#fff' }}>
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--deep-green)', marginBottom: 6 }}>
                      {latestResult.previewTable.title}
                    </div>
                    <table className="data-table" style={{ fontSize: 12 }}>
                      <thead>
                        <tr>
                          {latestResult.previewTable.columns.map((col) => (
                            <th key={col}>{col}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {latestResult.previewTable.rows.map((row, rIdx) => (
                          <tr key={rIdx}>
                            {row.map((cell, cIdx) => (
                              <td key={cIdx}>{String(cell)}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {latestResult.previewTable.footer ? (
                      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--secondary)', marginTop: 6 }}>
                        {latestResult.previewTable.footer}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {latestResult.proposedApprovals.map((apr) => (
                  <div key={apr.approvalId} style={{ padding: 12, borderRadius: 12, background: '#FFFBEB', border: '1px solid #FDE68A' }}>
                    <div style={{ fontWeight: 800, color: '#92400E' }}>Approval Required ({apr.risk}): {apr.title}</div>
                    <div style={{ fontSize: 12.5, marginTop: 4 }}>
                      <div><strong>Where:</strong> {apr.where}</div>
                      <div><strong>Before:</strong> {apr.oldValue} → <strong>After:</strong> {apr.newValue}</div>
                      <div><strong>Rollback:</strong> {apr.rollbackMethod}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                      <button type="button" className="btn btn-primary" disabled={busyKey === apr.approvalId} onClick={() => void handleApprovalDecision(apr, 'APPROVE')}>
                        Approve &amp; Execute
                      </button>
                      <button type="button" className="btn btn-secondary" disabled={busyKey === apr.approvalId} onClick={() => void handleApprovalDecision(apr, 'CANCEL')}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ))}
                {latestResult.readyPrompt ? (
                  <div style={{ padding: 10, borderRadius: 10, border: '1px solid var(--border)', background: '#fff' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <strong style={{ fontSize: 12 }}>Copy Prompt for {latestResult.readyPrompt.targetTool}</strong>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ minHeight: 28, padding: '2px 8px', fontSize: 11.5 }}
                        onClick={() => {
                          void navigator.clipboard.writeText(latestResult.readyPrompt!.promptText);
                          setNotice('Copied engineering prompt.');
                        }}
                      >
                        <Copy size={12} /> Copy
                      </button>
                    </div>
                    <pre style={{ margin: 0, fontSize: 11.5, whiteSpace: 'pre-wrap', color: 'var(--secondary)' }}>
                      {latestResult.readyPrompt.promptText}
                    </pre>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {subTab === 'ERRORS' && overview ? (
        <div className="card table-scroll">
          <h4 className="card-title">AI Operations Error Center ({overview.errorCenter.openCount} Open)</h4>
          <table className="data-table">
            <thead>
              <tr><th>Error Code</th><th>Severity</th><th>Service</th><th>Occurrences</th><th>Recommended Fix</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {overview.errorCenter.errors.length === 0 ? (
                <tr><td colSpan={6}>No open system errors detected.</td></tr>
              ) : overview.errorCenter.errors.map((e) => (
                <tr key={e.errorCode}>
                  <td>
                    <strong>{e.errorCode}</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{e.sampleMessage}</div>
                  </td>
                  <td><span className={`badge ${e.severity === 'CRITICAL' || e.severity === 'HIGH' ? 'badge-err' : 'badge-warn'}`}>{e.severity}</span></td>
                  <td>{e.service}</td>
                  <td>{e.occurrences}× ({e.status})</td>
                  <td style={{ fontSize: 12.5 }}>{e.recommendedFix}</td>
                  <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }}
                      onClick={() => {
                        setSubTab('AGENT');
                        setPrompt(`Explain and diagnose error ${e.errorCode}: ${e.sampleMessage}`);
                        void handleRunQuery(`Explain and diagnose error ${e.errorCode}: ${e.sampleMessage}`, 'DIAGNOSE');
                      }}
                    >
                      Analyze
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }}
                      onClick={async () => {
                        await aiOpsWebApi.ignoreErrorCode(e.errorCode);
                        await reloadOverview();
                      }}
                    >
                      Ignore
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {subTab === 'REPAIRS' && overview ? (
        <div className="card">
          <h4 className="card-title">Approval-Gated Repairs & Rollback Controls</h4>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={async () => {
                const res = await aiOpsWebApi.runTool('workspace.repair_sheets_safe', { dryRun: true });
                setNotice(res.approvalRequired ? `Approval queued: ${res.approval?.title}` : 'Dry-run sheet preview complete.');
                await reloadOverview();
              }}
            >
              Preview Safe Sheet Repair
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={async () => {
                const res = await aiOpsWebApi.runTool('workspace.fix_duplicates', {});
                setNotice(res.approvalRequired ? `Approval queued: ${res.approval?.title}` : 'Duplicate verification complete.');
                await reloadOverview();
              }}
            >
              Fix Registry Row Duplicates
            </button>
          </div>
          {overview.approvals.length === 0 ? (
            <div style={{ fontSize: 13.5, color: 'var(--muted)' }}>No approval requests queued or executed yet.</div>
          ) : overview.approvals.map((a) => (
            <div key={a.approvalId} className="card" style={{ marginBottom: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong>{a.title}</strong>
                <span className={`badge ${a.status === 'EXECUTED' ? 'badge-ok' : a.status === 'PENDING' ? 'badge-warn' : 'badge-err'}`}>
                  {a.status}
                </span>
              </div>
              <div style={{ fontSize: 13, marginTop: 6 }}>
                <div><strong>Where:</strong> {a.where} • <strong>Risk:</strong> {a.risk}</div>
                <div><strong>Before:</strong> {a.oldValue} → <strong>After:</strong> {a.newValue}</div>
                <div><strong>Rollback Method:</strong> {a.rollbackMethod}</div>
                {a.executionResult ? <div style={{ color: 'var(--green)', marginTop: 4 }}>Result: {a.executionResult}</div> : null}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                {a.status === 'PENDING' ? (
                  <>
                    <button type="button" className="btn btn-primary" disabled={busyKey === a.approvalId} onClick={() => void handleApprovalDecision(a, 'APPROVE')}>
                      Approve &amp; Execute
                    </button>
                    <button type="button" className="btn btn-secondary" disabled={busyKey === a.approvalId} onClick={() => void handleApprovalDecision(a, 'CANCEL')}>
                      Cancel
                    </button>
                  </>
                ) : null}
                {a.status === 'EXECUTED' && a.rollbackPayload ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busyKey === a.approvalId}
                    onClick={async () => {
                      setBusyKey(a.approvalId);
                      try {
                        await aiOpsWebApi.rollbackApproval(a.approvalId);
                        setNotice(`Rolled back ${a.title}.`);
                        await reloadOverview();
                      } finally {
                        setBusyKey('');
                      }
                    }}
                  >
                    <RotateCcw size={14} /> Rollback
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {subTab === 'PROVIDERS' && overview ? (
        <div className="grid-2">
          {(['CLAUDE', 'GEMINI', 'OPENAI', 'OPENROUTER'] as AiProviderId[]).map((pid) => {
            const p = overview.providers[pid];
            const modelList = liveCatalog[pid] || overview.modelCatalog?.[pid] || [];
            const currentModel = modelInputs[pid] ?? p.model;
            const isDefault = overview.budget.preferredProvider === pid;
            return (
              <div key={pid} className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <AiProviderBrandSvg provider={pid} size={30} />
                    <div>
                      <strong style={{ display: 'block', lineHeight: 1.2 }}>{pid}</strong>
                      <span className="muted" style={{ fontSize: 11.5 }}>
                        {isDefault ? '★ Default Agent Provider' : 'Syncs across Web & Mobile'}
                      </span>
                    </div>
                  </div>
                  <span className={`badge ${p.status === 'CONNECTED' ? 'badge-ok' : p.status === 'FAILED' ? 'badge-err' : 'badge-warn'}`}>
                    {p.status}
                  </span>
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 10 }}>
                  Stored Key: <strong>{p.maskedKey || 'Not set'}</strong>
                  {p.lastTestedAt ? ` • Tested: ${p.lastTestedAt.slice(0, 16).replace('T', ' ')}` : ''}
                </div>
                {p.lastError ? <div className="badge badge-err" style={{ marginBottom: 8 }}>{p.lastError}</div> : null}
                <div className="field">
                  <label>{p.configured ? 'Replace API Key (Encrypted Server Vault)' : 'Add API Key (Encrypted Server Vault)'}</label>
                  <input
                    type="password"
                    className="input"
                    value={keyInputs[pid] || ''}
                    onChange={(e) => setKeyInputs((prev) => ({ ...prev, [pid]: e.target.value }))}
                    placeholder={`Enter ${pid} API key (never shown after save)`}
                  />
                </div>
                <div className="field">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <label style={{ marginBottom: 0 }}>Select Model (All Available Models)</label>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ minHeight: 24, padding: '2px 8px', fontSize: 11.5 }}
                      disabled={busyKey === `models_${pid}`}
                      onClick={() => void refreshProviderCatalog(pid)}
                    >
                      <RefreshCw size={12} /> {busyKey === `models_${pid}` ? 'Fetching…' : 'Load Live Models'}
                    </button>
                  </div>
                  <select
                    className="select"
                    style={{ marginBottom: 6 }}
                    value={modelList.some((m) => m.id === currentModel) ? currentModel : ''}
                    onChange={(e) => {
                      if (e.target.value) setModelInputs((prev) => ({ ...prev, [pid]: e.target.value }));
                    }}
                  >
                    <option value="">-- Choose from {modelList.length} model(s) or type custom below --</option>
                    {modelList.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} {m.supportsVision ? '• Vision OCR' : ''}
                      </option>
                    ))}
                  </select>
                  <input
                    className="input"
                    value={currentModel}
                    placeholder={`Or enter exact ${pid} model ID…`}
                    onChange={(e) => setModelInputs((prev) => ({ ...prev, [pid]: e.target.value }))}
                  />
                  {modelSource[pid] ? (
                    <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>{modelSource[pid]}</div>
                  ) : null}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busyKey === `save_${pid}`}
                    onClick={async () => {
                      setBusyKey(`save_${pid}`);
                      setErr('');
                      try {
                        await aiOpsWebApi.saveProvider(pid, {
                          apiKey: keyInputs[pid] || undefined,
                          model: modelInputs[pid] ?? p.model,
                          enabled: true,
                        });
                        setKeyInputs((prev) => ({ ...prev, [pid]: '' }));
                        setNotice(`${pid} settings encrypted & saved across Web + App.`);
                        await reloadOverview();
                      } catch (e) {
                        setErr(e instanceof Error ? e.message : 'Save failed');
                      } finally {
                        setBusyKey('');
                      }
                    }}
                  >
                    Save Key / Model
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busyKey === `test_${pid}`}
                    onClick={async () => {
                      setBusyKey(`test_${pid}`);
                      setErr('');
                      try {
                        const r = await aiOpsWebApi.testProvider(pid);
                        if (r.ok) setNotice(`${pid}: ${r.detail}`);
                        else setErr(`${pid}: ${r.detail}`);
                        await reloadOverview();
                      } catch (e) {
                        setErr(e instanceof Error ? e.message : 'Connection test failed');
                      } finally {
                        setBusyKey('');
                      }
                    }}
                  >
                    Test Connection
                  </button>
                  {!isDefault ? (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={busyKey === `def_${pid}`}
                      onClick={async () => {
                        setBusyKey(`def_${pid}`);
                        try {
                          await aiOpsWebApi.updateBudget({ preferredProvider: pid });
                          setNotice(`${pid} is now default across Web & Mobile.`);
                          await reloadOverview();
                        } finally {
                          setBusyKey('');
                        }
                      }}
                    >
                      Set Default
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={async () => {
                      await aiOpsWebApi.saveProvider(pid, { enabled: !p.enabled });
                      await reloadOverview();
                    }}
                  >
                    {p.enabled ? 'Disable' : 'Enable'}
                  </button>
                  {p.configured && !p.envConfigured ? (
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={async () => {
                        await aiOpsWebApi.deleteProvider(pid);
                        setNotice(`${pid} key deleted from vault.`);
                        await reloadOverview();
                      }}
                    >
                      <Trash2 size={14} /> Delete
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {subTab === 'PERMISSIONS' && overview ? (
        <div className="grid-2">
          <div className="card">
            <h4 className="card-title"><Sliders size={15} /> Google Workspace & Agent Capabilities</h4>
            {(
              [
                ['gmailRead', 'Gmail Read (Scoped snapnpay alerts)'],
                ['gmailDraft', 'Gmail Draft Only'],
                ['gmailSendWhitelisted', 'Gmail Send Whitelisted Templates'],
                ['driveRead', 'Google Drive Read / Verify'],
                ['driveRepairLinks', 'Drive Repair Receipt Links'],
                ['driveCreateFolders', 'Drive Create Private Employee Folders'],
                ['sheetsRead', 'Google Sheets Read & Formula Audit'],
                ['sheetsSafeRepair', 'Sheets Safe Auto-Repair (Headers/Formulas)'],
                ['sheetsAdminEdit', 'Sheets Admin Approved Cell Edit'],
                ['appsScriptInspect', 'Apps Script Read & Properties Metadata'],
                ['codeRead', 'Repository Architecture Read Access'],
                ['deploymentInspect', 'Deployment Inspection'],
                ['autoSafeRepair', 'Allow Automatic Level-2 Safe Repairs'],
              ] as const
            ).map(([k, label]) => (
              <div key={k} className="toggle-row">
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(overview.permissions[k])}
                  onChange={async (e) => {
                    await aiOpsWebApi.updatePermissions({ [k]: e.target.checked });
                    await reloadOverview();
                  }}
                />
              </div>
            ))}
          </div>
          <div className="card">
            <h4 className="card-title">Hard Security Enforcements (Immutable)</h4>
            <div style={{ fontSize: 13.5, lineHeight: 1.8 }}>
              <div style={{ color: 'var(--green)' }}>✓ <strong>ALLOW (Level 1):</strong> Read Sheets, Drive, Gmail, Logs, Code</div>
              <div style={{ color: '#92400E' }}>⚠ <strong>CONFIRMATION REQUIRED (Level 3/4):</strong> User roles, cell edits, Drive folders, email sends, production deploys</div>
              <div style={{ color: 'var(--danger)' }}>✕ <strong>BLOCKED ALWAYS:</strong> Reveal API keys, export secrets, reveal passwords, bypass RBAC, delete organization, raw sheet overwrites</div>
            </div>
          </div>
        </div>
      ) : null}

      {subTab === 'USAGE' && overview ? (
        <div className="card">
          <h4 className="card-title">AI Usage, Spend Controls & Routing Policy</h4>
          <div className="grid-kpis" style={{ marginBottom: 14 }}>
            <div className="kpi-tile"><div className="kpi-val">${todayUsd.toFixed(4)}</div><div className="kpi-lbl">Today Spend (Cap ${overview.budget.maxDailyUsd})</div></div>
            <div className="kpi-tile"><div className="kpi-val">${monthUsd.toFixed(4)}</div><div className="kpi-lbl">Month Spend (Cap ${overview.budget.maxMonthlyUsd})</div></div>
            <div className="kpi-tile"><div className="kpi-val">{overview.budget.preferredProvider}</div><div className="kpi-lbl">Primary Provider</div></div>
          </div>
          <div className="toggle-row">
            <span>Allow Explicit Auto-Fallback Between Configured Providers (Disabled by default)</span>
            <input
              type="checkbox"
              checked={overview.budget.autoFallback}
              onChange={async (e) => {
                await aiOpsWebApi.updateBudget({ autoFallback: e.target.checked });
                await reloadOverview();
              }}
            />
          </div>
        </div>
      ) : null}

      {subTab === 'ACTIVITY' && overview ? (
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="card">
            <h4 className="card-title">AI Agent System Check (All Subsystems)</h4>
            {overview.systemCheck.map((item) => (
              <div key={item.service} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid var(--border)', gap: 8, flexWrap: 'wrap' }}>
                <div>
                  <strong>{item.service}</strong>
                  <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{item.what} • {item.why}</div>
                </div>
                <span className={`badge ${item.status === 'READY' ? 'badge-ok' : item.status === 'FAILED' ? 'badge-err' : 'badge-warn'}`}>
                  {item.status === 'READY' ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />} {item.status}
                </span>
              </div>
            ))}
          </div>
          <div className="card table-scroll">
            <h4 className="card-title">AI Operations Audit Trail</h4>
            <table className="data-table">
              <thead><tr><th>Time</th><th>Actor</th><th>Tool</th><th>Action</th><th>Risk</th><th>Result</th></tr></thead>
              <tbody>
                {overview.activity.map((a, idx) => (
                  <tr key={`${a.agentRequestId}-${idx}`}>
                    <td>{a.timestamp.slice(0, 19).replace('T', ' ')}</td>
                    <td>{a.adminUser}</td>
                    <td>{a.tool}</td>
                    <td>{a.action} ({a.approvalStatus})</td>
                    <td>{a.risk}</td>
                    <td>{a.result}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {subTab === 'MEMORY' && overview ? (
        <div className="card">
          <h4 className="card-title">Controlled Project Memory & Architecture Index</h4>
          {overview.memory.map((m) => (
            <div key={m.id} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <strong>{m.title}</strong>
                <span className="badge badge-ok">{m.category}</span>
              </div>
              <div style={{ fontSize: 13, marginTop: 4 }}>{m.summary}</div>
              {m.sourcePath ? <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>Source: {m.sourcePath}</div> : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
