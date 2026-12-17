import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  KeyRound,
  Lock,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wrench,
  XCircle,
} from "lucide-react";
import type {
  AiApprovalDto,
  AiErrorGroupDto,
  AiMode,
  AiModelOptionDto,
  AiOverviewDto,
  AiPermissionMatrixDto,
  AiProviderId,
} from "@/apiAiOps";
import { AiProviderBrandSvg } from "./BrandMark";
import { ModelIcon } from "@/components/ui/ai-agent-input";

const NON_TECH_TERM_MAP: Array<[RegExp, string]> = [
  [/\bLockService\b/gi, "shared update lock"],
  [/\bApps Script\b/gi, "Google Workspace sync"],
  [/\bSnapNPay_Registry\b/gi, "reimbursement tracking log"],
  [/\bRegistry\b/gi, "tracking log"],
  [/\bAPI\b/gi, "SnapNPay server"],
];

export function toFriendlyText(input?: string): string {
  let out = String(input || "").trim();
  for (const [rx, replacement] of NON_TECH_TERM_MAP) {
    out = out.replace(rx, replacement);
  }
  return out;
}

const FRIENDLY_ERROR_TITLES: Array<[RegExp, string]> = [
  [/LOCK|TIMEOUT/i, "Spreadsheet update was temporarily blocked."],
  [/BRIDGE|UPSTREAM/i, "Connection to Google Workspace was interrupted."],
  [/AUTH|TOKEN|SIGN/i, "User sign-in session could not be verified."],
  [/DRIVE|FILE|FOLDER/i, "Receipt attachment or folder needs attention."],
  [/DUPLICATE|ROW/i, "Two claims pointed to the same spreadsheet row."],
  [/OCR|AMOUNT|MISMATCH/i, "Receipt amount did not match the entered amount."],
  [/QUOTA|RATE/i, "Google or AI provider rate limit was reached."],
];

function getFriendlyErrorTitle(err: AiErrorGroupDto): string {
  for (const [rx, title] of FRIENDLY_ERROR_TITLES) {
    if (rx.test(err.errorCode) || rx.test(err.sampleMessage)) return title;
  }
  return toFriendlyText(err.recommendedFix || err.sampleMessage || "System attention needed");
}

function getFriendlyServiceName(rawService: string): string {
  const s = String(rawService || "").toLowerCase();
  if (s.includes("sheet") || s.includes("registry")) return "Google Sheets";
  if (s.includes("drive")) return "Google Drive";
  if (s.includes("gmail") || s.includes("mail")) return "Email Notifications";
  if (s.includes("script") || s.includes("bridge")) return "Workspace Sync";
  if (s.includes("auth") || s.includes("firebase")) return "Sign-In & Access";
  if (s.includes("ocr") || s.includes("ai")) return "AI Receipt Reader";
  return rawService || "SnapNPay Service";
}

function deriveModelTags(m: AiModelOptionDto): string[] {
  const tags: string[] = [];
  const hay = `${m.id} ${m.label} ${m.tier || ""}`.toLowerCase();
  if (hay.includes("flash") || hay.includes("mini") || hay.includes("haiku") || hay.includes("fast")) {
    tags.push("Fast");
  }
  if (m.supportsVision) tags.push("Vision");
  if (hay.includes("pro") || hay.includes("sonnet") || hay.includes("opus") || hay.includes("gemini-2")) {
    tags.push("Large context");
  }
  if (!tags.length) tags.push("General");
  return tags.slice(0, 3);
}

/* ============================================================================
   1. ERRORS PANEL
   ============================================================================ */
export function ErrorsPanel({
  errors,
  onSendToAgent,
  onIgnore,
}: {
  errors: AiErrorGroupDto[];
  onSendToAgent: (prompt: string, mode: AiMode) => void;
  onIgnore: (errorCode: string) => Promise<void>;
}) {
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const [menuOpenCode, setMenuOpenCode] = useState<string | null>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);

  if (errors.length === 0) {
    return (
      <div className="card flex flex-col items-center justify-center py-10 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
          <CheckCircle2 size={24} />
        </div>
        <h4 className="m-0 text-base font-extrabold text-[#142847]">Everything looks healthy.</h4>
        <p className="mt-1 max-w-md text-sm text-slate-500">
          No open errors were found across expense submissions, Google Sheets, Google Drive, or sign-in checks.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="card mb-0">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="card-title m-0">Problems Found in the System ({errors.length})</h4>
            <p className="mt-0.5 text-xs text-slate-500">
              Plain-English summary of active system issues with one-click AI investigation.
            </p>
          </div>
        </div>

        {/* Desktop cards & compact view */}
        <div className="hidden gap-3 md:grid">
          {errors.map((e) => {
            const isHigh = e.severity === "CRITICAL" || e.severity === "HIGH";
            const isExpanded = expandedCode === e.errorCode;
            return (
              <div
                key={e.errorCode}
                className="rounded-xl border border-slate-200 bg-white p-4 transition-shadow hover:shadow-sm"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          isHigh ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"
                        }`}
                      >
                        <AlertTriangle size={11} />
                        {e.severity}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                        {getFriendlyServiceName(e.service)}
                      </span>
                      <span className="text-xs font-semibold text-slate-500">
                        {e.occurrences} occurrence{e.occurrences === 1 ? "" : "s"}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                        {e.errorCode}
                      </span>
                    </div>

                    <div className="mt-1.5 text-[15px] font-extrabold text-[#142847]">
                      {getFriendlyErrorTitle(e)}
                    </div>
                    <div className="mt-1 text-[13px] text-slate-600">
                      <span className="font-semibold text-slate-700">What to do:</span>{" "}
                      {toFriendlyText(e.recommendedFix)}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="btn btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
                      onClick={() =>
                        onSendToAgent(`Explain why ${e.errorCode} happened and what it affects: ${e.sampleMessage}`, "EXPLAIN")
                      }
                    >
                      Explain
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary min-h-[38px] px-3 py-1.5 text-xs"
                      onClick={() =>
                        onSendToAgent(`Diagnose error ${e.errorCode} in ${e.service}: ${e.sampleMessage}`, "DIAGNOSE")
                      }
                    >
                      Diagnose
                    </button>
                    {e.autoFixSafe ? (
                      <button
                        type="button"
                        className="btn btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
                        onClick={() =>
                          onSendToAgent(`Prepare a safe fix for error ${e.errorCode}: ${e.sampleMessage}`, "FIX")
                        }
                      >
                        Fix
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
                      disabled={busyCode === e.errorCode}
                      onClick={async () => {
                        setBusyCode(e.errorCode);
                        try {
                          await onIgnore(e.errorCode);
                        } finally {
                          setBusyCode(null);
                        }
                      }}
                    >
                      Ignore
                    </button>
                  </div>
                </div>

                <div className="mt-2.5 border-t border-slate-100 pt-2">
                  <button
                    type="button"
                    className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs font-semibold text-slate-500 hover:text-[#142847]"
                    onClick={() => setExpandedCode(isExpanded ? null : e.errorCode)}
                  >
                    {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    Technical details
                  </button>
                  {isExpanded ? (
                    <div className="mt-2 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
                      <div><strong>Code:</strong> {e.errorCode}</div>
                      <div><strong>Raw message:</strong> {e.sampleMessage}</div>
                      <div><strong>Affected users:</strong> {e.affectedUsers.join(", ") || "Workspace"}</div>
                      <div><strong>Last seen:</strong> {e.lastSeen.slice(0, 19).replace("T", " ")}</div>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        {/* Mobile single-primary-action cards (< 768px) */}
        <div className="grid gap-3 md:hidden">
          {errors.map((e) => {
            const isHigh = e.severity === "CRITICAL" || e.severity === "HIGH";
            const isExpanded = expandedCode === e.errorCode;
            const menuOpen = menuOpenCode === e.errorCode;
            return (
              <div key={e.errorCode} className="rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs font-bold text-[#142847]">{e.errorCode}</div>
                    <div className="mt-0.5 text-xs font-medium text-slate-500">
                      {getFriendlyServiceName(e.service)} • {e.occurrences} occurrences
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      isHigh ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    <AlertTriangle size={11} />
                    {e.severity}
                  </span>
                </div>

                <div className="mt-2 text-sm font-bold text-[#142847]">{getFriendlyErrorTitle(e)}</div>
                <div className="mt-1 text-xs text-slate-600">{toFriendlyText(e.recommendedFix)}</div>

                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-primary min-h-[44px] flex-1 text-sm"
                    onClick={() =>
                      onSendToAgent(`Diagnose error ${e.errorCode}: ${e.sampleMessage}`, "DIAGNOSE")
                    }
                  >
                    Diagnose Issue
                  </button>
                  <button
                    type="button"
                    aria-label="More error actions"
                    className="btn btn-secondary min-h-[44px] px-3"
                    onClick={() => setMenuOpenCode(menuOpen ? null : e.errorCode)}
                  >
                    <MoreHorizontal size={18} />
                  </button>
                </div>

                {menuOpen ? (
                  <div className="mt-2 grid gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2">
                    <button
                      type="button"
                      className="btn btn-secondary min-h-[44px] w-full justify-start text-xs"
                      onClick={() =>
                        onSendToAgent(`Explain ${e.errorCode}: ${e.sampleMessage}`, "EXPLAIN")
                      }
                    >
                      Explain simply
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary min-h-[44px] w-full justify-start text-xs"
                      onClick={() =>
                        onSendToAgent(`Prepare safe fix for ${e.errorCode}: ${e.sampleMessage}`, "FIX")
                      }
                    >
                      Prepare safe fix
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary min-h-[44px] w-full justify-start text-xs"
                      onClick={() => setExpandedCode(isExpanded ? null : e.errorCode)}
                    >
                      {isExpanded ? "Hide technical details" : "View technical details"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary min-h-[44px] w-full justify-start text-xs text-rose-700"
                      onClick={() => void onIgnore(e.errorCode)}
                    >
                      Ignore error code
                    </button>
                  </div>
                ) : null}

                {isExpanded ? (
                  <div className="mt-2 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
                    <div><strong>Message:</strong> {e.sampleMessage}</div>
                    <div><strong>Last seen:</strong> {e.lastSeen.slice(0, 19).replace("T", " ")}</div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   2. REPAIRS PANEL
   ============================================================================ */
function approvalStatusBadge(status: AiApprovalDto["status"]) {
  if (status === "PENDING") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
        <Clock size={11} /> Waiting for Review
      </span>
    );
  }
  if (status === "EXECUTED") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
        <CheckCircle2 size={11} /> Successful
      </span>
    );
  }
  if (status === "ROLLED_BACK") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
        <RotateCcw size={11} /> Rolled Back
      </span>
    );
  }
  if (status === "FAILED") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
        <XCircle size={11} /> Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
      Cancelled
    </span>
  );
}

export function RepairsPanel({
  approvals,
  busyKey,
  onPreviewSheetRepair,
  onFixDuplicates,
  onDecideApproval,
  onRollbackApproval,
}: {
  approvals: AiApprovalDto[];
  busyKey: string;
  onPreviewSheetRepair: () => Promise<void>;
  onFixDuplicates: () => Promise<void>;
  onDecideApproval: (approval: AiApprovalDto, decision: "APPROVE" | "CANCEL") => Promise<void>;
  onRollbackApproval: (approvalId: string) => Promise<void>;
}) {
  const [confirmHighRiskId, setConfirmHighRiskId] = useState<string | null>(null);
  const [detailsOpenId, setDetailsOpenId] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      <div className="card mb-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="card-title m-0">Fixes & Approval Workflow</h4>
            <p className="mt-0.5 text-xs text-slate-500">
              Review proposed changes carefully before anything updates Google Sheets or financial rows.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-secondary min-h-[44px] text-xs"
              onClick={() => void onPreviewSheetRepair()}
            >
              <Eye size={14} /> Preview Safe Sheet Check
            </button>
            <button
              type="button"
              className="btn btn-secondary min-h-[44px] text-xs"
              onClick={() => void onFixDuplicates()}
            >
              <Wrench size={14} /> Check Duplicate Rows
            </button>
          </div>
        </div>
      </div>

      {approvals.length === 0 ? (
        <div className="card flex flex-col items-center justify-center py-10 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-[#142847]">
            <ShieldCheck size={24} />
          </div>
          <h4 className="m-0 text-base font-extrabold text-[#142847]">No repairs are waiting for approval.</h4>
          <p className="mt-1 max-w-md text-sm text-slate-500">
            Ask the AI Agent to fix an issue or click Check Duplicate Rows above to prepare an approval card.
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          {approvals.map((a) => {
            const isHighRisk = /HIGH|CRITICAL|FINANCIAL|LEVEL_3|LEVEL_4|DESTRUCTIVE/i.test(String(a.risk || ""));
            const showConfirm = confirmHighRiskId === a.approvalId;
            const showDetails = detailsOpenId === a.approvalId;
            return (
              <div
                key={a.approvalId}
                className={`card mb-0 border ${
                  a.status === "PENDING" ? "border-amber-200 bg-[#FFFDF7]" : "border-slate-200 bg-white"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className="m-0 text-[15px] font-extrabold text-[#142847]">{a.title}</h4>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span className="font-semibold">Risk: {a.risk}</span>
                      <span>•</span>
                      <span>Affected: {a.affectedRecords.length || 1} record(s)</span>
                      <span>•</span>
                      <span>Location: {toFriendlyText(a.where)}</span>
                    </div>
                  </div>
                  {approvalStatusBadge(a.status)}
                </div>

                <div className="mt-3 grid gap-2 rounded-xl border border-slate-200/80 bg-white p-3 text-[13px] md:grid-cols-2">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Problem / Why</div>
                    <div className="mt-0.5 text-slate-700">{toFriendlyText(a.why || a.whatWillChange)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      Change Preview &amp; Verification
                    </div>
                    <div className="mt-0.5 text-slate-800">
                      <strong>Before:</strong> {a.oldValue} <span className="mx-1">→</span>{" "}
                      <strong>After:</strong> {a.newValue}
                    </div>
                    <div className="mt-0.5 text-xs text-emerald-700 font-semibold">
                      Rollback safe: {a.rollbackMethod || "Available"}
                    </div>
                  </div>
                </div>

                {a.executionResult ? (
                  <div className="mt-2 rounded-lg bg-emerald-100 px-3 py-2 text-xs font-semibold text-emerald-900">
                    Result: {a.executionResult}
                  </div>
                ) : null}

                {showDetails ? (
                  <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700">
                    <div><strong>Tool:</strong> {a.toolName}</div>
                    <div><strong>Approval ID:</strong> {a.approvalId}</div>
                    <div><strong>Affected IDs:</strong> {a.affectedRecords.join(", ") || "Workspace"}</div>
                  </div>
                ) : null}

                {showConfirm && a.status === "PENDING" ? (
                  <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                    <div className="font-extrabold">Confirm {a.risk} Risk Execution</div>
                    <div className="mt-1">
                      This will apply "{a.title}" across {a.affectedRecords.length || 1} item(s). A backup/rollback path ({a.rollbackMethod}) will be recorded.
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="btn btn-primary min-h-[44px] text-xs"
                        disabled={busyKey === a.approvalId}
                        onClick={async () => {
                          setConfirmHighRiskId(null);
                          await onDecideApproval(a, "APPROVE");
                        }}
                      >
                        Confirm &amp; Execute
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary min-h-[44px] text-xs"
                        onClick={() => setConfirmHighRiskId(null)}
                      >
                        Go Back
                      </button>
                    </div>
                  </div>
                ) : null}

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-secondary min-h-[44px] text-xs"
                    onClick={() => setDetailsOpenId(showDetails ? null : a.approvalId)}
                  >
                    <Eye size={14} /> {showDetails ? "Hide Details" : "View Changes"}
                  </button>
                  {a.status === "PENDING" && !showConfirm ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary min-h-[44px] text-xs"
                        disabled={busyKey === a.approvalId}
                        onClick={() => void onDecideApproval(a, "CANCEL")}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary min-h-[44px] text-xs"
                        disabled={busyKey === a.approvalId}
                        onClick={() => {
                          if (isHighRisk) {
                            setConfirmHighRiskId(a.approvalId);
                          } else {
                            void onDecideApproval(a, "APPROVE");
                          }
                        }}
                      >
                        <CheckCircle2 size={14} /> Approve &amp; Repair
                      </button>
                    </>
                  ) : null}
                  {a.status === "EXECUTED" && a.rollbackPayload ? (
                    <button
                      type="button"
                      className="btn btn-secondary min-h-[44px] text-xs"
                      disabled={busyKey === a.approvalId}
                      onClick={() => void onRollbackApproval(a.approvalId)}
                    >
                      <RotateCcw size={14} /> Undo / Rollback
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   3. PROVIDERS PANEL
   ============================================================================ */
const PROVIDER_META: Record<AiProviderId, { title: string; subtitle: string }> = {
  CLAUDE: { title: "Claude (Anthropic)", subtitle: "Deep operational analysis & careful verification" },
  GEMINI: { title: "Gemini (Google)", subtitle: "Built-in Vision OCR & long spreadsheet scanning" },
  OPENAI: { title: "OpenAI (ChatGPT)", subtitle: "Fast general reasoning & structured checks" },
  OPENROUTER: { title: "OpenRouter", subtitle: "Multi-model router via single API key" },
};

export function ProvidersPanel({
  overview,
  liveCatalog,
  modelSource,
  keyInputs,
  modelInputs,
  busyKey,
  onChangeKey,
  onChangeModel,
  onRefreshCatalog,
  onSaveProvider,
  onTestProvider,
  onSetDefault,
  onToggleEnable,
  onDeleteProvider,
}: {
  overview: AiOverviewDto;
  liveCatalog: Partial<Record<AiProviderId, AiModelOptionDto[]>>;
  modelSource: Partial<Record<AiProviderId, string>>;
  keyInputs: Partial<Record<AiProviderId, string>>;
  modelInputs: Partial<Record<AiProviderId, string>>;
  busyKey: string;
  onChangeKey: (pid: AiProviderId, val: string) => void;
  onChangeModel: (pid: AiProviderId, val: string) => void;
  onRefreshCatalog: (pid: AiProviderId) => Promise<void>;
  onSaveProvider: (pid: AiProviderId) => Promise<void>;
  onTestProvider: (pid: AiProviderId) => Promise<void>;
  onSetDefault: (pid: AiProviderId) => Promise<void>;
  onToggleEnable: (pid: AiProviderId, nextEnabled: boolean) => Promise<void>;
  onDeleteProvider: (pid: AiProviderId) => Promise<void>;
}) {
  const [configuring, setConfiguring] = useState<Partial<Record<AiProviderId, boolean>>>({});

  const usageByProvider = useMemo(() => {
    const map: Record<string, { requests: number; usd: number }> = {};
    for (const u of overview.usage || []) {
      const k = String(u.provider || "").toUpperCase();
      if (!map[k]) map[k] = { requests: 0, usd: 0 };
      map[k].requests += u.requests || 0;
      map[k].usd += u.estimatedUsd || 0;
    }
    return map;
  }, [overview.usage]);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {(["CLAUDE", "GEMINI", "OPENAI", "OPENROUTER"] as AiProviderId[]).map((pid) => {
        const p = overview.providers[pid];
        const modelList = liveCatalog[pid] || overview.modelCatalog?.[pid] || [];
        const currentModel = modelInputs[pid] ?? p.model;
        const activeOption = modelList.find((m) => m.id === currentModel);
        const isDefault = overview.budget.preferredProvider === pid;
        const isConfigOpen = Boolean(configuring[pid]);
        const meta = PROVIDER_META[pid];
        const pUsage = usageByProvider[pid];

        return (
          <div
            key={pid}
            className={`card mb-0 border ${
              isDefault ? "border-[#0052CC] bg-white shadow-md ring-1 ring-[#d6e4ff]" : "border-[#E8E6E3] bg-white"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E8E6E3] bg-[#faf9f7]">
                  <AiProviderBrandSvg provider={pid} size={26} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-[15px] text-[#1A1F2E]">{meta.title}</strong>
                    {isDefault ? (
                      <span className="rounded-full bg-[#0052CC] px-2 py-0.5 text-[10.5px] font-bold text-white">
                        Default
                      </span>
                    ) : null}
                  </div>
                  <div className="text-xs text-[#64748b]">{meta.subtitle}</div>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  p.status === "CONNECTED"
                    ? "bg-[#f0f7f2] text-[#2D7F4A]"
                    : p.status === "FAILED"
                      ? "bg-rose-50 text-rose-700"
                      : "bg-[#F3F1EF] text-[#64748b]"
                }`}
              >
                {p.status === "CONNECTED" ? <CheckCircle2 size={11} /> : <AlertTriangle size={11} />}
                {p.status === "CONNECTED"
                  ? "Connected"
                  : p.status === "DISABLED"
                    ? "Disabled"
                    : p.status === "FAILED"
                      ? "Needs Attention"
                      : "Not Connected"}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs sm:grid-cols-3">
              <div>
                <div className="text-[10.5px] font-bold uppercase text-slate-500">Current Model</div>
                <div className="mt-0.5 truncate font-bold text-[#142847]" title={p.model}>
                  {p.model || "Not selected"}
                </div>
                {activeOption ? (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {deriveModelTags(activeOption).map((tag) => (
                      <span key={tag} className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200">
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
              <div>
                <div className="text-[10.5px] font-bold uppercase text-slate-500">API Key Vault</div>
                <div className="mt-0.5 font-mono font-bold text-[#142847]">{p.maskedKey || "Not set"}</div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  {p.lastTestedAt ? `Tested ${p.lastTestedAt.slice(0, 10)}` : "Not tested yet"}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] font-bold uppercase text-slate-500">Usage Recorded</div>
                <div className="mt-0.5 font-bold text-[#142847]">
                  {pUsage ? `${pUsage.requests} req` : "0 req"}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  {pUsage ? `$${pUsage.usd.toFixed(4)}` : "No charges"}
                </div>
              </div>
            </div>

            {p.lastError ? (
              <div className="mt-2 rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700">
                {toFriendlyText(p.lastError)}
              </div>
            ) : null}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn btn-secondary min-h-[44px] flex-1 px-3 text-xs sm:flex-initial"
                onClick={() => setConfiguring((prev) => ({ ...prev, [pid]: !isConfigOpen }))}
              >
                <KeyRound size={14} /> {isConfigOpen ? "Done" : "Configure"}
              </button>
              <button
                type="button"
                className="btn btn-secondary min-h-[44px] px-3 text-xs"
                disabled={busyKey === `test_${pid}`}
                onClick={() => void onTestProvider(pid)}
              >
                {busyKey === `test_${pid}` ? "Testing..." : "Test"}
              </button>
              {!isDefault ? (
                <button
                  type="button"
                  className="btn btn-primary min-h-[44px] px-3 text-xs"
                  disabled={busyKey === `def_${pid}`}
                  onClick={() => void onSetDefault(pid)}
                >
                  Set Default
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-secondary min-h-[44px] px-3 text-xs"
                onClick={() => void onToggleEnable(pid, !p.enabled)}
              >
                {p.enabled ? "Disable" : "Enable"}
              </button>
            </div>

            {isConfigOpen ? (
              <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
                <div className="field mb-0">
                  <label>{p.configured ? "Replace API Key (Encrypted Server Vault)" : "Add API Key (Encrypted Server Vault)"}</label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    className="input"
                    value={keyInputs[pid] || ""}
                    onChange={(e) => onChangeKey(pid, e.target.value)}
                    placeholder={`Enter ${pid} API key (never revealed after saving)`}
                  />
                </div>
                <div className="field mb-0">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="mb-0">Choose Model</label>
                    <button
                      type="button"
                      className="inline-flex min-h-[30px] cursor-pointer items-center gap-1 border-0 bg-transparent px-2 text-xs font-bold text-[#142847]"
                      disabled={busyKey === `models_${pid}`}
                      onClick={() => void onRefreshCatalog(pid)}
                    >
                      <RefreshCw size={12} /> {busyKey === `models_${pid}` ? "Loading..." : "Refresh Model List"}
                    </button>
                  </div>
                  <select
                    className="select mb-2"
                    value={modelList.some((m) => m.id === currentModel) ? currentModel : ""}
                    onChange={(e) => e.target.value && onChangeModel(pid, e.target.value)}
                  >
                    <option value="">-- Select from {modelList.length} model(s) --</option>
                    {modelList.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} • {deriveModelTags(m).join(" · ")}
                      </option>
                    ))}
                  </select>
                  <input
                    className="input"
                    value={currentModel}
                    placeholder={`Or enter exact ${pid} model ID...`}
                    onChange={(e) => onChangeModel(pid, e.target.value)}
                  />
                  {modelSource[pid] ? <div className="mt-1 text-[11.5px] text-slate-500">{modelSource[pid]}</div> : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-primary min-h-[44px] text-xs"
                    disabled={busyKey === `save_${pid}`}
                    onClick={() => void onSaveProvider(pid)}
                  >
                    {busyKey === `save_${pid}` ? "Saving..." : "Save Key & Model"}
                  </button>
                  {p.configured && !p.envConfigured ? (
                    <button
                      type="button"
                      className="btn btn-danger min-h-[44px] text-xs"
                      onClick={() => void onDeleteProvider(pid)}
                    >
                      <Trash2 size={14} /> Remove Key
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/* ============================================================================
   4. PERMISSIONS PANEL
   ============================================================================ */
type PermissionKey = keyof Omit<AiPermissionMatrixDto, "superAdminEmails">;

const PERMISSION_CATEGORIES: Array<{
  id: string;
  title: string;
  subtitle: string;
  defaultOpen?: boolean;
  items: Array<[PermissionKey, string, string]>;
}> = [
  {
    id: "workspace",
    title: "Google Workspace",
    subtitle: "What the AI Agent can check in Gmail, Google Drive & Google Sheets",
    defaultOpen: true,
    items: [
      ["sheetsRead", "Sheets Read & Formula Audit", "Reads tabs, headers, and formulas without overwriting rows."],
      ["driveRead", "Google Drive Read / Verify", "Verifies receipt files and employee Drive folders."],
      ["gmailRead", "Gmail Read (Scoped)", "Checks SnapNPay notification history."],
      ["gmailDraft", "Gmail Draft Only", "Prepares draft alert text for review."],
      ["gmailSendWhitelisted", "Send Whitelisted Alert Emails", "Sends approved notification emails."],
    ],
  },
  {
    id: "repair",
    title: "Data Repair & Communication",
    subtitle: "Fixing broken receipt links, missing tabs, or duplicate row mappings",
    defaultOpen: false,
    items: [
      ["sheetsSafeRepair", "Safe Auto-Repair (Headers & Formulas)", "Restores missing headers or summary formulas safely."],
      ["sheetsAdminEdit", "Admin Approved Cell Edits", "Updates individual cells only after Admin confirmation."],
      ["driveRepairLinks", "Drive Repair Receipt Links", "Updates broken attachment links after verification."],
      ["driveCreateFolders", "Create Private Employee Folders", "Provisions missing employee folders in Drive."],
      ["autoSafeRepair", "Automatic Level-2 Safe Repairs", "Runs low-risk cleanup automatically when enabled."],
    ],
  },
  {
    id: "code",
    title: "Code, Apps Script & Deployment",
    subtitle: "Read-only diagnostics on script configuration and live hosting status",
    defaultOpen: false,
    items: [
      ["appsScriptInspect", "Google Workspace Script Inspection", "Checks non-secret configuration properties."],
      ["codeRead", "Repository Architecture Read", "Inspects frontend/workflow logic to answer How & Where questions."],
      ["deploymentInspect", "Deployment Inspection", "Checks health of live hosting environments."],
    ],
  },
];

export function PermissionsPanel({
  permissions,
  onTogglePermission,
}: {
  permissions: AiPermissionMatrixDto;
  onTogglePermission: (key: PermissionKey, nextVal: boolean) => Promise<void>;
}) {
  const [openCat, setOpenCat] = useState<Record<string, boolean>>({ workspace: true });

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <div className="space-y-3 lg:col-span-2">
        {PERMISSION_CATEGORIES.map((cat) => {
          const isOpen = Boolean(openCat[cat.id]);
          const enabledCount = cat.items.filter(([k]) => Boolean(permissions[k])).length;
          return (
            <div key={cat.id} className="card mb-0">
              <button
                type="button"
                aria-expanded={isOpen}
                className="flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 border-0 bg-transparent p-0 text-left"
                onClick={() => setOpenCat((prev) => ({ ...prev, [cat.id]: !isOpen }))}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <strong className="text-[15px] text-[#142847]">{cat.title}</strong>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                      {enabledCount}/{cat.items.length} enabled
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">{cat.subtitle}</div>
                </div>
                {isOpen ? <ChevronUp size={18} className="text-slate-500" /> : <ChevronDown size={18} className="text-slate-500" />}
              </button>

              {isOpen ? (
                <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                  {cat.items.map(([k, label, desc]) => (
                    <label
                      key={k}
                      className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#E8E6E3] bg-[#faf9f7] px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-bold text-[#1A1F2E]">{label}</div>
                        <div className="text-xs text-[#64748b]">{desc}</div>
                      </div>
                      <input
                        type="checkbox"
                        className="h-5 w-5 shrink-0 accent-[#0052CC]"
                        checked={Boolean(permissions[k])}
                        onChange={(e) => void onTogglePermission(k, e.target.checked)}
                      />
                    </label>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* Hard Security Enforcements Panel */}
      <div className="card mb-0 h-fit border border-slate-200 bg-white">
        <div className="mb-3 flex items-center gap-2">
          <Lock size={17} className="text-[#142847]" />
          <h4 className="m-0 text-[15px] font-extrabold text-[#142847]">Hard Security Rules</h4>
        </div>
        <div className="space-y-3 text-[13px]">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <div className="font-bold text-emerald-900">Allowed automatically</div>
            <ul className="mb-0 mt-1 space-y-1 pl-4 text-emerald-950">
              <li>Read-only diagnostics</li>
              <li>Formula &amp; link checks</li>
            </ul>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
            <div className="font-bold text-amber-900">Approval required</div>
            <ul className="mb-0 mt-1 space-y-1 pl-4 text-amber-950">
              <li>Financial edits &amp; duplicates</li>
              <li>User role changes</li>
              <li>Sending emails or deploys</li>
            </ul>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3">
            <div className="font-bold text-rose-800">Always blocked</div>
            <ul className="mb-0 mt-1 space-y-1 pl-4 text-rose-950">
              <li>Reveal API keys or secrets</li>
              <li>Reveal passwords or tokens</li>
              <li>Bypass access controls</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   5. USAGE PANEL
   ============================================================================ */
export function UsagePanel({
  overview,
  todayUsd,
  monthUsd,
  onToggleFallback,
}: {
  overview: AiOverviewDto;
  todayUsd: number;
  monthUsd: number;
  onToggleFallback: (nextVal: boolean) => Promise<void>;
}) {
  const providerBreakdown = useMemo(() => {
    const totals: Record<AiProviderId, { requests: number; usd: number }> = {
      CLAUDE: { requests: 0, usd: 0 },
      GEMINI: { requests: 0, usd: 0 },
      OPENAI: { requests: 0, usd: 0 },
      OPENROUTER: { requests: 0, usd: 0 },
    };
    for (const u of overview.usage || []) {
      const p = String(u.provider || "").toUpperCase() as AiProviderId;
      if (totals[p]) {
        totals[p].requests += u.requests || 0;
        totals[p].usd += u.estimatedUsd || 0;
      }
    }
    return totals;
  }, [overview.usage]);

  const totalRequests = (overview.usage || []).reduce((sum, u) => sum + (u.requests || 0), 0);
  const maxUsd = Math.max(0.0001, ...Object.values(providerBreakdown).map((x) => x.usd));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="kpi-tile">
          <div className="kpi-val">${todayUsd.toFixed(4)}</div>
          <div className="kpi-lbl">Today&apos;s AI usage</div>
          <div className="mt-1 text-[11px] text-slate-500">Daily cap: ${overview.budget.maxDailyUsd}</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-val">${monthUsd.toFixed(4)}</div>
          <div className="kpi-lbl">This month&apos;s usage</div>
          <div className="mt-1 text-[11px] text-slate-500">Monthly cap: ${overview.budget.maxMonthlyUsd}</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-val flex items-center gap-2 text-lg sm:text-xl">
            <ModelIcon id={overview.budget.preferredProvider} provider={overview.budget.preferredProvider} />
            {overview.budget.preferredProvider}
          </div>
          <div className="kpi-lbl">Current provider</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-val">{totalRequests}</div>
          <div className="kpi-lbl">Recorded AI checks</div>
        </div>
      </div>

      <div className="card mb-0">
        <h4 className="card-title flex items-center gap-2">
          <BarChart3 size={16} /> Provider Breakdown
        </h4>
        {totalRequests === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
            No AI provider usage has been recorded yet. Spend and request counts appear automatically after running checks.
          </div>
        ) : (
          <div className="space-y-3">
            {(["CLAUDE", "GEMINI", "OPENAI", "OPENROUTER"] as AiProviderId[]).map((pid) => {
              const row = providerBreakdown[pid];
              const pct = Math.min(100, Math.round((row.usd / maxUsd) * 100));
              return (
                <div key={pid} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-bold text-[#142847]">
                    <span className="flex items-center gap-2">
                      <ModelIcon id={pid} provider={pid} /> {pid}
                    </span>
                    <span>
                      {row.requests} request{row.requests === 1 ? "" : "s"} • ${row.usd.toFixed(4)}
                    </span>
                  </div>
                  <div className="bar-track">
                    <div className="bar-fill" style={{ width: `${row.requests > 0 ? Math.max(4, pct) : 0}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <label className="mt-4 flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-[13px] font-semibold text-[#142847]">
          <span>Switch automatically to another configured provider only if allowed</span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-[#142847]"
            checked={overview.budget.autoFallback}
            onChange={(e) => void onToggleFallback(e.target.checked)}
          />
        </label>
      </div>
    </div>
  );
}

/* ============================================================================
   6. ACTIVITY TIMELINE & SYSTEM CHECK PANEL
   ============================================================================ */
export function ActivityAndSystemPanel({ overview }: { overview: AiOverviewDto }) {
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [expandedService, setExpandedService] = useState<string | null>(null);

  const selectedEvent = overview.activity[selectedIdx] || null;

  return (
    <div className="space-y-4">
      {/* System Check Card */}
      <div className="card mb-0">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="card-title m-0">System Check (All Services)</h4>
            <p className="mt-0.5 text-xs text-slate-500">
              Live connection status for Google Workspace, AI providers, and deployments.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {overview.systemCheck.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-sm text-slate-600 md:col-span-2">
              No service checks reported yet. Click Refresh above to inspect connected Workspace and AI services.
            </div>
          ) : null}
          {overview.systemCheck.map((item) => {
            const isOpen = expandedService === item.service;
            const badgeCls =
              item.status === "READY"
                ? "bg-yellow-100 text-yellow-900"
                : item.status === "FAILED"
                  ? "bg-rose-50 text-rose-700"
                  : item.status === "NOT_CONFIGURED"
                    ? "bg-slate-100 text-slate-600"
                    : "bg-amber-50 text-amber-800";
            return (
              <div key={item.service} className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-[#142847]">{getFriendlyServiceName(item.service)}</div>
                    <div className="text-xs text-slate-600">{toFriendlyText(item.what)}</div>
                  </div>
                  <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${badgeCls}`}>
                    {item.status === "READY" ? (
                      <CheckCircle2 size={11} />
                    ) : item.status === "FAILED" ? (
                      <XCircle size={11} />
                    ) : (
                      <AlertTriangle size={11} />
                    )}
                    {item.status.replace(/_/g, " ")}
                  </span>
                </div>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  className="mt-2 inline-flex min-h-[36px] cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[11.5px] font-semibold text-slate-500 hover:text-[#142847]"
                  onClick={() => setExpandedService(isOpen ? null : item.service)}
                >
                  {isOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />} Technical details
                </button>
                {isOpen ? (
                  <div className="mt-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-700">
                    <div><strong>Service key:</strong> {item.service}</div>
                    <div><strong>Why:</strong> {item.why}</div>
                    {item.howToFix ? <div><strong>Next step:</strong> {item.howToFix}</div> : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {/* Chronological Timeline + Details Panel on Desktop */}
      <div className="card mb-0">
        <h4 className="card-title">Agent Activity Timeline</h4>
        {overview.activity.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-600">
            No Agent activity yet. Actions and approvals will appear here chronologically.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
            <div className="space-y-2 lg:col-span-3">
              {overview.activity.map((a, idx) => {
                const isSelected = idx === selectedIdx;
                return (
                  <div key={`${a.agentRequestId}-${idx}`} className="space-y-2">
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelectedIdx(idx)}
                      className={`flex min-h-[44px] w-full cursor-pointer items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                        isSelected ? "border-[#142847] bg-[#F4F7FA]" : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <div className="mt-0.5 rounded-lg bg-[#142847]/10 px-2 py-1 font-mono text-[11px] font-bold text-[#142847]">
                        {a.timestamp.slice(11, 16) || a.timestamp.slice(0, 10)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13.5px] font-bold text-[#142847]">
                          {toFriendlyText(a.action)} • {getFriendlyServiceName(a.tool)}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-600">
                          {a.adminUser} • {toFriendlyText(a.result)}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10.5px] font-bold text-slate-700 ring-1 ring-slate-200">
                        {a.approvalStatus}
                      </span>
                    </button>
                    {isSelected ? (
                      <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 text-xs text-slate-700 lg:hidden">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Event Details</div>
                        <div className="mt-1 space-y-1">
                          <div><strong>Admin:</strong> {a.adminUser}</div>
                          <div><strong>Provider / Model:</strong> {a.provider} ({a.model})</div>
                          <div><strong>Resource:</strong> {toFriendlyText(a.resource)}</div>
                          <div><strong>Risk:</strong> {a.risk}</div>
                          <div><strong>Result:</strong> {a.result}</div>
                          {a.before || a.after ? (
                            <div><strong>Change:</strong> {a.before || "—"} → {a.after || "—"}</div>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {selectedEvent ? (
              <div className="hidden rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 lg:col-span-2 lg:block">
                <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Event Details</div>
                <div className="mt-1 text-[15px] font-extrabold text-[#142847]">
                  {toFriendlyText(selectedEvent.action)}
                </div>
                <div className="mt-3 space-y-1.5 text-xs text-slate-700">
                  <div><strong>When:</strong> {selectedEvent.timestamp.slice(0, 19).replace("T", " ")}</div>
                  <div><strong>Admin:</strong> {selectedEvent.adminUser}</div>
                  <div><strong>Provider / Model:</strong> {selectedEvent.provider} ({selectedEvent.model})</div>
                  <div><strong>Tool:</strong> {selectedEvent.tool}</div>
                  <div><strong>Resource:</strong> {toFriendlyText(selectedEvent.resource)}</div>
                  <div><strong>Risk:</strong> {selectedEvent.risk}</div>
                  <div><strong>Result:</strong> {selectedEvent.result}</div>
                  {selectedEvent.before || selectedEvent.after ? (
                    <div><strong>Change:</strong> {selectedEvent.before || "—"} → {selectedEvent.after || "—"}</div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
   7. SNAPNPAY KNOWLEDGE (MEMORY) PANEL
   ============================================================================ */
const MEMORY_CATEGORIES = ["All", "Architecture", "Known Issues", "Rules", "Runbooks", "Recent Learning"] as const;

function mapMemorySection(rawCat: string): (typeof MEMORY_CATEGORIES)[number] {
  const c = String(rawCat || "").toLowerCase();
  if (c.includes("rule") || c.includes("guard") || c.includes("security")) return "Rules";
  if (c.includes("issue") || c.includes("bug") || c.includes("error")) return "Known Issues";
  if (c.includes("runbook") || c.includes("guide") || c.includes("fix")) return "Runbooks";
  if (c.includes("learn") || c.includes("recent") || c.includes("repair")) return "Recent Learning";
  return "Architecture";
}

export function MemoryPanel({
  memory,
}: {
  memory: AiOverviewDto["memory"];
}) {
  const [catFilter, setCatFilter] = useState<(typeof MEMORY_CATEGORIES)[number]>("All");

  const filtered = useMemo(() => {
    if (catFilter === "All") return memory;
    return memory.filter((m) => mapMemorySection(m.category) === catFilter);
  }, [memory, catFilter]);

  return (
    <div className="card mb-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="card-title m-0 flex items-center gap-2">
            <BookOpen size={17} /> SnapNPay Knowledge
          </h4>
          <p className="mt-0.5 text-xs text-slate-500">
            Verified rules, architecture notes, and runbooks the AI Agent follows automatically.
          </p>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-1.5">
        {MEMORY_CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCatFilter(c)}
            className={`min-h-[38px] cursor-pointer rounded-full border px-3.5 py-1 text-xs font-bold transition-colors ${
              catFilter === c
                ? "border-[#142847] bg-[#142847] text-white"
                : "border-slate-200 bg-white text-[#142847] hover:bg-slate-50"
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-600">
          SnapNPay hasn&apos;t stored project knowledge in this section yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filtered.map((m) => {
            const friendlyCat = mapMemorySection(m.category);
            return (
              <div key={m.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <strong className="text-[14.5px] text-[#142847]">{m.title}</strong>
                  <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                    {friendlyCat}
                  </span>
                </div>
                <p className="mb-2 mt-1.5 text-[13px] leading-relaxed text-slate-600">
                  {toFriendlyText(m.summary)}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11.5px] text-slate-500">
                  <span>{m.sourcePath ? `Source: ${m.sourcePath}` : "SnapNPay verified rule"}</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                    <Sparkles size={11} /> Verified {m.lastVerifiedAt.slice(0, 10)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function AiErrorFallbackCard({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const [showTech, setShowTech] = useState(false);
  return (
    <div className="card border border-rose-200 bg-white p-5">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
          <ShieldAlert size={20} />
        </div>
        <div className="min-w-0 flex-1">
          <h4 className="m-0 text-base font-extrabold text-[#142847]">Unable to load AI Operations.</h4>
          <p className="mt-1 text-sm text-slate-600">
            Why: Your sign-in session may have expired or the SnapNPay server is waking up.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-primary min-h-[44px]" onClick={onRetry}>
              <RefreshCw size={15} /> Try Again
            </button>
            <button
              type="button"
              className="btn btn-secondary min-h-[44px]"
              onClick={() => setShowTech((v) => !v)}
            >
              {showTech ? "Hide technical details" : "Technical details"}
            </button>
          </div>
          {showTech ? (
            <pre className="mt-3 overflow-auto rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
              {message}
            </pre>
          ) : null}
        </div>
      </div>
    </div>
  );
}
