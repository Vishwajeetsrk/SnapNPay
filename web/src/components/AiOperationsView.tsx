import { useEffect, useMemo, useRef, useState } from "react";
import {
  AssistantRuntimeProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { MarkdownTextPrimitive } from "@assistant-ui/react-markdown";
import remarkGfm from "remark-gfm";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  OctagonX,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Shield,
  Sparkles,
  Wrench,
} from "lucide-react";
import {
  aiOpsWebApi,
  type AiApprovalDto,
  type AiMode,
  type AiModelOptionDto,
  type AiOverviewDto,
  type AiProviderId,
  type AiQueryResultDto,
} from "../apiAiOps";
import { AiProviderBrandSvg } from "./BrandMark";
import AiMascotInput, {
  AnthropicIcon,
  GeminiIcon,
  OpenAiIcon,
  OpenRouterIcon,
  type AIModel,
} from "@/components/ui/ai-mascot-input";
import {
  ToolCallsSection,
  type ToolCallEntry,
  type ToolOperationalStatus,
} from "@/components/ui/tool-calls-section";
import {
  ActivityAndSystemPanel,
  AiErrorFallbackCard,
  ErrorsPanel,
  MemoryPanel,
  PermissionsPanel,
  ProvidersPanel,
  RepairsPanel,
  UsagePanel,
  toFriendlyText,
} from "./AiOperationsPanels";

type AiSubTab =
  | "AGENT"
  | "ERRORS"
  | "REPAIRS"
  | "PROVIDERS"
  | "PERMISSIONS"
  | "USAGE"
  | "ACTIVITY"
  | "MEMORY";

const PRIMARY_MODES: Array<{ id: AiMode; label: string; hint: string }> = [
  { id: "DIAGNOSE", label: "Diagnose", hint: "Find out what is wrong." },
  { id: "FIX", label: "Fix", hint: "Prepare a safe fix." },
  { id: "VERIFY", label: "Verify", hint: "Check whether it is working." },
  { id: "EXPLAIN", label: "Explain", hint: "Explain clearly in simple terms." },
  { id: "AUDIT", label: "Audit", hint: "Review logs and policy rules." },
];

const EXTRA_MODES: Array<{ id: AiMode; label: string }> = [
  { id: "REVIEW", label: "Review" },
  { id: "OPTIMIZE", label: "Optimize" },
  { id: "DOCUMENT", label: "Document" },
  { id: "DEPLOY", label: "Deploy Check" },
];

const QUICK_SHORTCUTS: Array<{ label: string; prompt: string; mode?: AiMode }> = [
  { label: "Why are today's reimbursements failing?", prompt: "Why are today's reimbursements failing?" },
  { label: "Calculate total Sheet expenses", prompt: "Calculate total expenses & breakdown across Excel sheet" },
  { label: "Check pending receipt bills", prompt: "Run AI Vision OCR check on pending receipts" },
  { label: "Check broken receipt links", prompt: "Check broken Drive receipt links & folders" },
  { label: "Check Google Sheet formulas", prompt: "Inspect Google Sheet workbook, headers & formulas" },
  { label: "Why can't this user sign in?", prompt: "Check why a user cannot sign in" },
  { label: "Trace a reimbursement", prompt: "Trace reimbursement RNP-" },
  { label: "Check system health", prompt: "Check system health and workspace connections" },
];

const TAB_DESCRIPTIONS: Record<AiSubTab, string> = {
  AGENT: "Ask SnapNPay to investigate or help.",
  ERRORS: "Problems found in the system.",
  REPAIRS: "Fixes waiting for approval or already completed.",
  PROVIDERS: "Claude, Gemini and other AI connections.",
  PERMISSIONS: "What the AI is allowed to access.",
  USAGE: "AI usage and spending.",
  ACTIVITY: "What the Agent has done and service health checks.",
  MEMORY: "What the Agent knows about SnapNPay.",
};

interface ChatTurn {
  id: string;
  role: "user" | "assistant" | "error";
  text?: string;
  mode?: AiMode;
  result?: AiQueryResultDto;
  timestamp: string;
}

function classifyStepCategory(label: string): { category: string; integration: string } {
  const l = String(label || "").toLowerCase();
  if (l.includes("sheet") || l.includes("formula") || l.includes("tab") || l.includes("registry") || l.includes("excel")) {
    return { category: "google_sheets", integration: "Google Sheets" };
  }
  if (l.includes("drive") || l.includes("receipt") || l.includes("folder") || l.includes("bill") || l.includes("file")) {
    return { category: "google_drive", integration: "Google Drive" };
  }
  if (l.includes("gmail") || l.includes("email") || l.includes("notif")) {
    return { category: "gmail", integration: "Gmail" };
  }
  if (l.includes("script") || l.includes("bridge") || l.includes("property")) {
    return { category: "apps_script", integration: "Apps Script" };
  }
  if (l.includes("ocr") || l.includes("vision") || l.includes("model") || l.includes("ai")) {
    return { category: "ocr", integration: "AI Analysis" };
  }
  if (l.includes("auth") || l.includes("user") || l.includes("role") || l.includes("security")) {
    return { category: "security", integration: "Access & RBAC" };
  }
  return { category: "backend", integration: "SnapNPay Server" };
}

const AssistantSummaryMarkdown = () => (
  <MarkdownTextPrimitive
    remarkPlugins={[remarkGfm]}
    smooth={false}
    className="text-[14px] font-semibold leading-relaxed text-[#142847] [&_p]:m-0 [&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_code]:rounded [&_code]:bg-slate-200/70 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[12.5px]"
  />
);

function mapStepsToToolCalls(steps: AiQueryResultDto["steps"]): ToolCallEntry[] {
  return (steps || []).map((s, idx) => {
    const { category, integration } = classifyStepCategory(`${s.label} ${s.detail || ""}`);
    const stRaw = String(s.status || "").toUpperCase();
    let status: ToolOperationalStatus = "COMPLETE";
    if (stRaw.includes("FAIL") || stRaw.includes("ERR")) status = "FAILED";
    else if (stRaw.includes("WARN")) status = "WARNING";
    else if (stRaw.includes("STOP") || stRaw.includes("WAIT")) status = "WAITING";
    else if (stRaw.includes("APPROV")) status = "REQUIRES_APPROVAL";

    return {
      tool_call_id: `step-${idx}`,
      tool_name: s.label,
      tool_category: category,
      integration_name: integration,
      message: toFriendlyText(s.label),
      status,
      output: s.detail ? toFriendlyText(s.detail) : undefined,
    };
  });
}

function AssistantMessageCard({
  turn,
  busyKey,
  onFollowUp,
  onDecideApproval,
  onCopySuccess,
}: {
  turn: ChatTurn;
  busyKey: string;
  onFollowUp: (prompt: string, mode: AiMode) => void;
  onDecideApproval: (apr: AiApprovalDto, decision: "APPROVE" | "CANCEL") => Promise<void>;
  onCopySuccess: (msg: string) => void;
}) {
  const [techOpen, setTechOpen] = useState(false);
  const [confirmAprId, setConfirmAprId] = useState<string | null>(null);
  const res = turn.result;
  if (!res) return null;

  const toolCalls = useMemo(() => mapStepsToToolCalls(res.steps), [res.steps]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      {/* Top summary badges */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#142847] text-white">
            <Bot size={15} />
          </div>
          <span className="text-xs font-extrabold text-[#142847]">SnapNPay AI</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
            <AiProviderBrandSvg provider={res.providerUsed as AiProviderId} size={14} />
            {res.providerUsed}
          </span>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
            /HIGH|CRITICAL/i.test(res.risk)
              ? "bg-amber-100 text-amber-900"
              : "bg-emerald-100 text-emerald-800"
          }`}
        >
          <CheckCircle2 size={11} />
          {res.risk === "LOW" || res.risk === "LEVEL_1_READ" ? "Read-only check" : `${res.risk} risk`}
        </span>
      </div>

      {/* 1. Summary (rendered with @assistant-ui/react-markdown GFM) */}
      <div className="rounded-xl border border-slate-200/80 bg-[#F8FAFC] p-3.5">
        <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Summary</div>
        <div className="mt-1">
          <MessagePrimitive.Parts
            components={{
              Text: AssistantSummaryMarkdown,
            }}
          />
        </div>
      </div>

      {/* 2. Problem / Cause / Result */}
      <div className="mt-3 grid gap-2 text-[13px] text-slate-700 md:grid-cols-2">
        {res.whatHappened ? (
          <div className="rounded-xl border border-slate-100 bg-white p-2.5">
            <div className="text-[11px] font-bold uppercase text-slate-500">Problem / Findings</div>
            <div className="mt-0.5 leading-snug text-slate-800">{toFriendlyText(res.whatHappened)}</div>
          </div>
        ) : null}
        {res.why ? (
          <div className="rounded-xl border border-slate-100 bg-white p-2.5">
            <div className="text-[11px] font-bold uppercase text-slate-500">Cause &amp; Location</div>
            <div className="mt-0.5 leading-snug text-slate-800">
              {toFriendlyText(res.why)}
              {res.where ? ` (${toFriendlyText(res.where)})` : ""}
            </div>
          </div>
        ) : null}
      </div>

      {/* 3. What the Agent checked (ToolCallsSection) */}
      {toolCalls.length > 0 ? (
        <div className="mt-3">
          <ToolCallsSection toolCalls={toolCalls} />
        </div>
      ) : null}

      {/* 4. Result + Preview Table + Quick Links */}
      {res.result ? (
        <div className="mt-3 rounded-xl border border-slate-200/80 bg-white p-3 text-[13px] text-slate-800">
          <div className="text-[11px] font-bold uppercase text-slate-500">Result</div>
          <div className="mt-0.5 leading-relaxed">{toFriendlyText(res.result)}</div>
        </div>
      ) : null}

      {res.previewTable && res.previewTable.rows.length > 0 ? (
        <div className="table-scroll mt-3 rounded-xl border border-slate-200 bg-white p-3">
          <div className="mb-2 text-xs font-extrabold text-[#142847]">{res.previewTable.title}</div>
          <table className="data-table text-xs">
            <thead>
              <tr>
                {res.previewTable.columns.map((col) => (
                  <th key={col}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {res.previewTable.rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx}>{String(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {res.previewTable.footer ? (
            <div className="mt-2 text-xs font-bold text-[#142847]">{res.previewTable.footer}</div>
          ) : null}
        </div>
      ) : null}

      {res.links && res.links.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {res.links.map((lnk, idx) => (
            <a
              key={`${lnk.url}_${idx}`}
              href={lnk.url}
              target="_blank"
              rel="noreferrer"
              className="btn btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
            >
              <ExternalLink size={13} /> {lnk.label}
            </a>
          ))}
        </div>
      ) : null}

      {/* 5. Recommended Action + Quick Follow-ups */}
      {res.nextStep ? (
        <div className="mt-3 rounded-xl border border-yellow-300 bg-yellow-50 p-3">
          <div className="text-[11px] font-bold uppercase text-yellow-900">Recommended Action</div>
          <div className="mt-0.5 text-[13px] font-semibold text-[#142847]">{toFriendlyText(res.nextStep)}</div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
              onClick={() => onFollowUp(`Explain clearly what this means for our team: ${res.summary}`, "EXPLAIN")}
            >
              Explain
            </button>
            <button
              type="button"
              className="btn btn-primary min-h-[38px] px-3 py-1.5 text-xs"
              onClick={() => onFollowUp(`Prepare a safe fix for: ${res.nextStep}`, "FIX")}
            >
              Fix Safely
            </button>
            <button
              type="button"
              className="btn btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
              onClick={() => setTechOpen(true)}
            >
              View Details
            </button>
          </div>
        </div>
      ) : null}

      {/* Pending Approvals surfaced directly inside conversation */}
      {res.proposedApprovals.map((apr) => {
        const isHighRisk = /HIGH|CRITICAL|FINANCIAL|LEVEL_3|LEVEL_4|DESTRUCTIVE/i.test(String(apr.risk || ""));
        const confirming = confirmAprId === apr.approvalId;
        return (
          <div key={apr.approvalId} className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5">
            <div className="text-xs font-extrabold uppercase tracking-wide text-amber-900">
              Review Change • {apr.risk} Risk
            </div>
            <div className="mt-1 text-sm font-extrabold text-[#142847]">{apr.title}</div>
            <div className="mt-2 space-y-1 text-xs text-slate-800">
              <div><strong>Where:</strong> {toFriendlyText(apr.where)}</div>
              <div><strong>Before:</strong> {apr.oldValue} → <strong>After:</strong> {apr.newValue}</div>
              <div><strong>Rollback:</strong> {apr.rollbackMethod}</div>
            </div>
            {confirming ? (
              <div className="mt-3 rounded-lg border border-amber-400 bg-white p-2.5 text-xs text-amber-950">
                <div className="font-bold">Confirm {apr.risk} execution?</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-primary min-h-[44px] text-xs"
                    disabled={busyKey === apr.approvalId}
                    onClick={async () => {
                      setConfirmAprId(null);
                      await onDecideApproval(apr, "APPROVE");
                    }}
                  >
                    Confirm &amp; Execute
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary min-h-[44px] text-xs"
                    onClick={() => setConfirmAprId(null)}
                  >
                    Go Back
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn-secondary min-h-[44px] text-xs"
                  disabled={busyKey === apr.approvalId}
                  onClick={() => void onDecideApproval(apr, "CANCEL")}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary min-h-[44px] text-xs"
                  disabled={busyKey === apr.approvalId}
                  onClick={() => (isHighRisk ? setConfirmAprId(apr.approvalId) : void onDecideApproval(apr, "APPROVE"))}
                >
                  <CheckCircle2 size={14} /> Approve &amp; Execute
                </button>
              </div>
            )}
          </div>
        );
      })}

      {/* 6. Collapsible Technical Details */}
      <div className="mt-3 border-t border-slate-100 pt-2">
        <button
          type="button"
          aria-expanded={techOpen}
          className="inline-flex min-h-[40px] cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs font-semibold text-slate-500 hover:text-[#142847]"
          onClick={() => setTechOpen((v) => !v)}
        >
          {techOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          Technical details
        </button>

        {techOpen ? (
          <div className="mt-2 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <div><strong>Request ID:</strong> {res.agentRequestId}</div>
            <div><strong>Model:</strong> {res.providerUsed} • {res.modelUsed}</div>
            {res.technicalExplanation ? (
              <div className="whitespace-pre-wrap leading-relaxed text-slate-700">{res.technicalExplanation}</div>
            ) : null}
            {res.readyPrompt ? (
              <div className="mt-2 rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <strong>Prompt for {res.readyPrompt.targetTool}</strong>
                  <button
                    type="button"
                    className="btn btn-secondary min-h-[28px] px-2 py-1 text-[11px]"
                    onClick={() => {
                      void navigator.clipboard.writeText(res.readyPrompt!.promptText);
                      onCopySuccess("Copied prompt.");
                    }}
                  >
                    <Copy size={12} /> Copy
                  </button>
                </div>
                <pre className="m-0 whitespace-pre-wrap text-[11.5px] text-slate-600">{res.readyPrompt.promptText}</pre>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function AiOperationsView() {
  const [subTab, setSubTab] = useState<AiSubTab>("AGENT");
  const [overview, setOverview] = useState<AiOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");

  // Conversational Agent state
  const [conversation, setConversation] = useState<ChatTurn[]>([]);
  const [draftPrompt, setDraftPrompt] = useState("");
  const [mode, setMode] = useState<AiMode>("DIAGNOSE");
  const [selectedProvider, setSelectedProvider] = useState<AiProviderId | "">("");
  const [selectedModel, setSelectedModel] = useState("");
  const [runningId, setRunningId] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [attachedFile, setAttachedFile] = useState<{ filename: string; content: string } | null>(null);
  const [contextOpen, setContextOpen] = useState(true);

  // BYOK Provider Key Form state
  const [keyInputs, setKeyInputs] = useState<Partial<Record<AiProviderId, string>>>({});
  const [modelInputs, setModelInputs] = useState<Partial<Record<AiProviderId, string>>>({});
  const [liveCatalog, setLiveCatalog] = useState<Partial<Record<AiProviderId, AiModelOptionDto[]>>>({});
  const [modelSource, setModelSource] = useState<Partial<Record<AiProviderId, string>>>({});
  const [busyKey, setBusyKey] = useState("");
  const chatBottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!runningId) {
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [runningId]);

  async function refreshProviderCatalog(pid: AiProviderId) {
    setBusyKey(`models_${pid}`);
    try {
      const r = await aiOpsWebApi.listProviderModels(pid);
      setLiveCatalog((prev) => ({ ...prev, [pid]: r.models }));
      setModelSource((prev) => ({
        ...prev,
        [pid]: r.note || (r.source === "LIVE_API" ? `Live API (${r.models.length} models)` : `Catalog (${r.models.length} models)`),
      }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : `Unable to fetch ${pid} models`);
    } finally {
      setBusyKey("");
    }
  }

  async function reloadOverview() {
    setErr("");
    try {
      const res = await aiOpsWebApi.getOverview();
      setOverview(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Unable to load AI Operations Center.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reloadOverview();
  }, []);

  async function handleRunQuery(
    customPrompt: string,
    customMode?: AiMode,
    overrideFile?: { filename: string; content: string } | null,
  ) {
    const q = customPrompt.trim();
    if (!q || runningId) return;
    const activeMode = customMode || mode;
    const reqId = `AGT-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const userTurn: ChatTurn = {
      id: `${reqId}-u`,
      role: "user",
      text: q,
      mode: activeMode,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setConversation((prev) => [...prev, userTurn]);
    setRunningId(reqId);
    setErr("");
    setNotice("");
    const scrollBehaviorStart: ScrollBehavior =
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    requestAnimationFrame(() => chatBottomRef.current?.scrollIntoView({ behavior: scrollBehaviorStart, block: "end" }));

    try {
      const res = await aiOpsWebApi.queryAgent({
        prompt: q,
        mode: activeMode,
        provider: selectedProvider || undefined,
        model: selectedModel.trim() || undefined,
        agentRequestId: reqId,
        attachedFile: (overrideFile !== undefined ? overrideFile : attachedFile) || undefined,
      });
      setConversation((prev) => [
        ...prev,
        {
          id: `${reqId}-a`,
          role: "assistant",
          result: res.result,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      await reloadOverview();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Agent request could not complete.";
      setErr(msg);
      setConversation((prev) => [
        ...prev,
        {
          id: `${reqId}-e`,
          role: "error",
          text: msg,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } finally {
      setRunningId(null);
      const scrollBehaviorEnd: ScrollBehavior =
        typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
      requestAnimationFrame(() => chatBottomRef.current?.scrollIntoView({ behavior: scrollBehaviorEnd, block: "end" }));
    }
  }

  async function handleStopAgent() {
    if (!runningId) return;
    try {
      await aiOpsWebApi.stopRun(runningId);
      setNotice("Stopped agent run cleanly. Completed steps remain audited.");
      setRunningId(null);
      await reloadOverview();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Stop request failed.");
    }
  }

  async function handleApprovalDecision(approval: AiApprovalDto, decision: "APPROVE" | "CANCEL") {
    setBusyKey(approval.approvalId);
    setErr("");
    try {
      const res = await aiOpsWebApi.decideApproval(approval.approvalId, decision);
      setNotice(`${res.approval.title}: ${res.approval.status}`);
      await reloadOverview();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Approval action failed.");
    } finally {
      setBusyKey("");
    }
  }

  const firstAvailableProvider = useMemo<AiProviderId | undefined>(() => {
    const order: AiProviderId[] = ["CLAUDE", "GEMINI", "OPENAI", "OPENROUTER"];
    return order.find((pid) => overview?.providers[pid]?.configured && overview?.providers[pid]?.enabled);
  }, [overview?.providers]);

  const preferredIsAvailable = Boolean(
    overview?.budget.preferredProvider &&
      overview.providers[overview.budget.preferredProvider]?.configured &&
      overview.providers[overview.budget.preferredProvider]?.enabled,
  );

  const activeProvider = (selectedProvider ||
    (preferredIsAvailable ? overview?.budget.preferredProvider : firstAvailableProvider) ||
    overview?.budget.preferredProvider ||
    "GEMINI") as AiProviderId;

  const mascotModels = useMemo<AIModel[]>(() => {
    const providerMeta: Record<
      AiProviderId,
      {
        label: string;
        icon: AIModel["icon"];
        badgeColor: string;
        accentColor: string;
      }
    > = {
      GEMINI: { label: "Gemini", icon: GeminiIcon, badgeColor: "text-blue-600", accentColor: "#3b82f6" },
      CLAUDE: { label: "Anthropic", icon: AnthropicIcon, badgeColor: "text-amber-600", accentColor: "#d97706" },
      OPENAI: { label: "OpenAI", icon: OpenAiIcon, badgeColor: "text-emerald-600", accentColor: "#10a37f" },
      OPENROUTER: { label: "OpenRouter", icon: OpenRouterIcon, badgeColor: "text-slate-700", accentColor: "#142847" },
    };
    const modeLevels = PRIMARY_MODES.slice(0, 4).map((m) => ({
      id: m.id,
      label: m.label,
      desc: m.hint,
      multiplier: 2.0,
    }));

    const out: AIModel[] = [];
    const seen = new Set<string>();
    const order: AiProviderId[] = ["GEMINI", "CLAUDE", "OPENAI", "OPENROUTER"];
    const sortedOrder = [
      ...order.filter((p) => overview?.providers[p]?.configured && overview?.providers[p]?.enabled),
      ...order.filter((p) => !(overview?.providers[p]?.configured && overview?.providers[p]?.enabled)),
    ];

    for (const pid of sortedOrder) {
      const cfg = overview?.providers[pid];
      const isAvail = Boolean(cfg?.configured && cfg?.enabled);
      const meta = providerMeta[pid];
      const catalog = liveCatalog[pid] || overview?.modelCatalog?.[pid] || [];
      const sliceCount = isAvail ? 8 : 2;
      const list = catalog.length
        ? catalog.slice(0, sliceCount)
        : cfg?.model
          ? [{ id: cfg.model, label: cfg.model, tier: "DEFAULT", supportsVision: true }]
          : [];

      // Ensure currently saved model on provider is always first for available providers
      if (isAvail && cfg?.model && !list.some((x) => x.id === cfg.model)) {
        list.unshift({ id: cfg.model, label: cfg.model, tier: "DEFAULT", supportsVision: true });
      }

      for (const m of list) {
        const key = `${pid}:${m.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          id: m.id,
          name: m.label || m.id,
          provider: meta.label,
          providerKey: pid,
          available: isAvail,
          statusLabel: isAvail ? (cfg?.status === "FAILED" ? "Check Key" : "Available") : "Add Key",
          supportsVision: m.supportsVision,
          tag: m.supportsVision ? `${m.tier || "AI"} • Vision` : m.tier || undefined,
          icon: meta.icon,
          badgeColor: meta.badgeColor,
          accentColor: meta.accentColor,
          reasoningTitle: "Agent Mode",
          defaultLevel: mode === "DIAGNOSE" || mode === "FIX" || mode === "VERIFY" || mode === "EXPLAIN" ? mode : "DIAGNOSE",
          levels: modeLevels,
        });
      }
    }
    return out;
  }, [liveCatalog, overview?.modelCatalog, overview?.providers, mode]);

  const latestAssistantResult = useMemo(() => {
    for (let i = conversation.length - 1; i >= 0; i--) {
      if (conversation[i].role === "assistant" && conversation[i].result) {
        return conversation[i].result!;
      }
    }
    return null;
  }, [conversation]);

  const turnById = useMemo(() => {
    const map = new Map<string, ChatTurn>();
    for (const t of conversation) map.set(t.id, t);
    return map;
  }, [conversation]);

  const convertChatTurn = useMemo(
    () =>
      (turn: ChatTurn): ThreadMessageLike => ({
        id: turn.id,
        role: turn.role === "user" ? "user" : "assistant",
        content: [
          {
            type: "text",
            text:
              turn.role === "user"
                ? turn.text || ""
                : turn.role === "error"
                  ? turn.text || ""
                  : toFriendlyText(turn.result?.simpleExplanation || turn.result?.summary || ""),
          },
        ],
        status:
          turn.role === "error"
            ? { type: "incomplete", reason: "error", error: turn.text || "Error" }
            : turn.role === "assistant"
              ? { type: "complete", reason: "stop" }
              : undefined,
      }),
    [],
  );

  const auiRuntime = useExternalStoreRuntime<ChatTurn>({
    messages: conversation,
    isRunning: Boolean(runningId),
    convertMessage: convertChatTurn,
    onNew: async (msg) => {
      const textPrompt = msg.content
        .filter((p): p is { type: "text"; text: string } => p.type === "text")
        .map((p) => p.text)
        .join("\n")
        .trim();
      if (textPrompt) {
        await handleRunQuery(textPrompt);
      }
    },
    onCancel: handleStopAgent,
  });

  const pendingApprovals = (overview?.approvals || []).filter((a) => a.status === "PENDING");
  const openErrorsCount = overview?.errorCenter.openCount ?? 0;

  const aiTabs: Array<{ id: AiSubTab; label: string; icon: JSX.Element }> = [
    { id: "AGENT", label: "Agent", icon: <Bot size={14} /> },
    { id: "ERRORS", label: `Errors (${openErrorsCount})`, icon: <AlertTriangle size={14} /> },
    { id: "REPAIRS", label: `Repairs (${pendingApprovals.length})`, icon: <Wrench size={14} /> },
    { id: "PROVIDERS", label: "Providers", icon: <KeyRound size={14} /> },
    { id: "PERMISSIONS", label: "Permissions", icon: <Lock size={14} /> },
    { id: "USAGE", label: "Usage", icon: <BarChart3 size={14} /> },
    { id: "ACTIVITY", label: "Activity & Health", icon: <Activity size={14} /> },
    { id: "MEMORY", label: "Memory", icon: <BookOpen size={14} /> },
  ];

  const todayStr = new Date().toISOString().slice(0, 10);
  const monthStr = todayStr.slice(0, 7);
  const todayUsd = (overview?.usage || [])
    .filter((u) => u.date === todayStr)
    .reduce((s, u) => s + u.estimatedUsd, 0);
  const monthUsd = (overview?.usage || [])
    .filter((u) => u.month === monthStr)
    .reduce((s, u) => s + u.estimatedUsd, 0);

  const activeModeObj = PRIMARY_MODES.find((m) => m.id === mode);

  return (
    <div className="space-y-4">
      {/* Header & Calm AI Navigation */}
      <div className="card mb-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#142847] text-white">
                <Shield size={18} />
              </div>
              <div>
                <h3 className="m-0 text-base font-extrabold text-[#142847] sm:text-lg">
                  SnapNPay AI Operations
                </h3>
                <p className="m-0 text-xs text-slate-500">{TAB_DESCRIPTIONS[subTab]}</p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {runningId ? (
              <button type="button" className="btn btn-danger min-h-[40px] px-3 py-1.5 text-xs" onClick={() => void handleStopAgent()}>
                <OctagonX size={15} /> Stop Agent
              </button>
            ) : null}
            {subTab === "AGENT" ? (
              <button
                type="button"
                className="btn btn-secondary hidden min-h-[40px] px-3 py-1.5 text-xs lg:inline-flex"
                onClick={() => setContextOpen((v) => !v)}
              >
                {contextOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
                {contextOpen ? "Hide Live Panel" : "Live Panel"}
              </button>
            ) : null}
            <button type="button" className="btn btn-secondary min-h-[40px] px-3 py-1.5 text-xs" onClick={() => void reloadOverview()}>
              <RefreshCw size={14} className={loading ? "snp-spin" : ""} /> Refresh
            </button>
          </div>
        </div>

        <div className="nav-pills mt-3" role="tablist" aria-label="AI Operations sections">
          {aiTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={subTab === t.id}
              className={`nav-btn ${subTab === t.id ? "active" : ""}`}
              onClick={() => setSubTab(t.id)}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        {notice ? (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
            <span className="flex items-center gap-2"><CheckCircle2 size={14} className="text-emerald-600" /> {notice}</span>
            <button type="button" className="border-0 bg-transparent text-xs font-bold text-emerald-800 cursor-pointer" onClick={() => setNotice("")}>Dismiss</button>
          </div>
        ) : null}
        {err && overview ? (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-900">
            <div className="flex items-center justify-between gap-2">
              <strong className="font-bold">Action could not finish cleanly</strong>
              <button type="button" className="border-0 bg-transparent text-xs font-bold text-rose-800 cursor-pointer" onClick={() => setErr("")}>
                Dismiss
              </button>
            </div>
            <details className="mt-1">
              <summary className="cursor-pointer font-semibold text-rose-700">Technical details</summary>
              <div className="mt-1 whitespace-pre-wrap text-[11.5px] text-rose-800">{err}</div>
            </details>
          </div>
        ) : null}
      </div>

      {/* Loading Skeleton or Honest Error Banner */}
      {loading && !overview ? (
        <div className="grid gap-3">
          <div className="card h-36 animate-pulse motion-reduce:animate-none bg-white/80" />
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="card h-28 animate-pulse motion-reduce:animate-none bg-white/80" />
            <div className="card h-28 animate-pulse motion-reduce:animate-none bg-white/80" />
          </div>
        </div>
      ) : null}

      {err && !overview ? <AiErrorFallbackCard message={err} onRetry={() => void reloadOverview()} /> : null}

      {/* ====================================================================
          PRIMARY EXPERIENCE: CONVERSATIONAL AI AGENT WORKSPACE
         ==================================================================== */}
      {subTab === "AGENT" ? (
        <div className={`grid grid-cols-1 gap-4 ${contextOpen ? "lg:grid-cols-12" : ""}`}>
          <div className={`${contextOpen ? "lg:col-span-8" : "col-span-full"} flex flex-col gap-3`}>
            {/* Conversation Canvas powered by @assistant-ui/react ExternalStoreRuntime */}
            <AssistantRuntimeProvider runtime={auiRuntime}>
              <ThreadPrimitive.Root className="card mb-0 flex min-h-[380px] flex-col justify-between gap-4 overflow-visible bg-[#FAFCFF]">
                <ThreadPrimitive.Viewport
                  autoScroll
                  className="relative flex max-h-[560px] flex-1 flex-col gap-4 overflow-y-auto pr-1"
                >
                  <ThreadPrimitive.Empty>
                    {!runningId ? (
                      <div className="my-auto flex flex-col items-center px-2 py-5 text-center">
                        <h2 className="m-0 text-xl font-extrabold text-[#142847] sm:text-2xl">How can I help?</h2>
                        <p className="mt-1.5 max-w-lg text-sm text-slate-500">
                          Ask about expenses, Sheets, Drive, users, errors, code or system health.
                        </p>

                        {/* Beginner-friendly Quick Actions that fill composer */}
                        <div className="mt-4 grid w-full max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2">
                          {QUICK_SHORTCUTS.map((qs) => (
                            <button
                              key={qs.label}
                              type="button"
                              onClick={() => {
                                if (qs.mode) setMode(qs.mode);
                                setDraftPrompt(qs.prompt);
                              }}
                              className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left text-[13px] font-semibold text-[#142847] transition-colors hover:border-[#142847]/40 hover:bg-slate-50"
                            >
                              <span className="line-clamp-2">{qs.label}</span>
                              <span className="shrink-0 text-[11px] font-bold text-slate-400">Use</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </ThreadPrimitive.Empty>

                  <ThreadPrimitive.Messages>
                    {({ message }) => {
                      const turn = turnById.get(message.id);
                      if (!turn) return null;
                      if (turn.role === "user") {
                        return (
                          <MessagePrimitive.Root className="flex justify-end">
                            <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#142847] px-4 py-2.5 text-sm font-medium text-white shadow-xs">
                              <div className="mb-1 flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-wide text-slate-300">
                                <span>{turn.mode || "DIAGNOSE"}</span>
                                <span>•</span>
                                <span>{turn.timestamp}</span>
                              </div>
                              <div className="whitespace-pre-wrap">{turn.text}</div>
                            </div>
                          </MessagePrimitive.Root>
                        );
                      }
                      if (turn.role === "error") {
                        return (
                          <MessagePrimitive.Root className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                            <div className="font-bold">The AI check could not complete cleanly.</div>
                            <details className="mt-1">
                              <summary className="cursor-pointer font-semibold text-rose-700">Technical details</summary>
                              <div className="mt-1 whitespace-pre-wrap text-rose-800">{turn.text}</div>
                            </details>
                          </MessagePrimitive.Root>
                        );
                      }
                      return (
                        <MessagePrimitive.Root>
                          <AssistantMessageCard
                            turn={turn}
                            busyKey={busyKey}
                            onFollowUp={(p, m) => void handleRunQuery(p, m)}
                            onDecideApproval={handleApprovalDecision}
                            onCopySuccess={(msg) => setNotice(msg)}
                          />
                        </MessagePrimitive.Root>
                      );
                    }}
                  </ThreadPrimitive.Messages>

                  {runningId ? (
                    <div className="rounded-2xl border border-slate-200 bg-white p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#142847]/10 text-[#142847]">
                            <Bot size={15} className="snp-spin" />
                          </div>
                          <div>
                            <div className="text-sm font-extrabold text-[#142847]">Analyzing request…</div>
                            <div className="text-xs text-slate-500">
                              Running {mode.toLowerCase()} checks across SnapNPay &amp; Google Workspace ({elapsedSec}s)
                            </div>
                          </div>
                        </div>
                        <button type="button" className="btn btn-danger min-h-[36px] px-3 py-1 text-xs" onClick={() => void handleStopAgent()}>
                          <OctagonX size={13} /> Stop
                        </button>
                      </div>
                    </div>
                  ) : null}

                  <ThreadPrimitive.ScrollToBottom
                    aria-label="Scroll to latest message"
                    className="sticky bottom-2 ml-auto flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-white/95 text-[#142847] shadow-md backdrop-blur-sm hover:bg-slate-50 disabled:hidden"
                  >
                    <ChevronDown size={16} />
                  </ThreadPrimitive.ScrollToBottom>

                  <div ref={chatBottomRef} />
                </ThreadPrimitive.Viewport>

              {/* Bottom AI Composer Section with Mascot + Available AI Droplist */}
              <div className="space-y-2.5 border-t border-slate-200/70 pt-3">
                {/* Secondary compact Mode strip (uncluttered) */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Agent mode">
                    {PRIMARY_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        aria-pressed={mode === m.id}
                        title={m.hint}
                        onClick={() => setMode(m.id)}
                        className={`min-h-[40px] sm:min-h-[34px] cursor-pointer rounded-full border px-3 py-1 text-xs font-bold transition-colors ${
                          mode === m.id
                            ? "border-[#142847] bg-[#142847] text-white"
                            : "border-slate-200 bg-white text-[#142847] hover:bg-slate-50"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                    <select
                      aria-label="Additional agent modes"
                      value={EXTRA_MODES.some((e) => e.id === mode) ? mode : ""}
                      onChange={(e) => e.target.value && setMode(e.target.value as AiMode)}
                      className="min-h-[40px] sm:min-h-[34px] rounded-full border border-slate-200 bg-white px-2.5 text-xs font-bold text-[#142847]"
                    >
                      <option value="">More…</option>
                      {EXTRA_MODES.map((em) => (
                        <option key={em.id} value={em.id}>
                          {em.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="text-[11.5px] font-medium text-slate-500">
                    {activeModeObj ? activeModeObj.hint : `Mode: ${mode}`}
                  </div>
                </div>

                <AiMascotInput
                  showWelcome={false}
                  value={draftPrompt}
                  onChange={setDraftPrompt}
                  isProcessing={Boolean(runningId)}
                  onCancel={() => void handleStopAgent()}
                  onOpenProviders={() => setSubTab("PROVIDERS")}
                  models={mascotModels}
                  selectedModelId={selectedModel || overview?.providers[activeProvider]?.model || mascotModels[0]?.id}
                  defaultModelId={overview?.providers[activeProvider]?.model || "gemini-2.5-flash"}
                  onModelSelect={(chosen) => {
                    if (chosen.providerKey && chosen.providerKey !== "SYSTEM") {
                      setSelectedProvider(chosen.providerKey as AiProviderId);
                      setSelectedModel(chosen.id);
                    }
                  }}
                  onEffortChange={(nextEffort) => {
                    if (nextEffort) setMode(nextEffort as AiMode);
                  }}
                  enableVoice
                  enableWebSearch={false}
                  enableAttachments
                  placeholder="Ask SnapNPay AI anything… (e.g. Check today's failed expenses, Trace RNP-...)"
                  onSubmit={async ({ prompt: textPrompt, model: chosenModel, attachedFile: picked }) => {
                    const chosenProv =
                      chosenModel.providerKey && chosenModel.providerKey !== "SYSTEM"
                        ? (chosenModel.providerKey as AiProviderId)
                        : activeProvider;
                    if (chosenProv) setSelectedProvider(chosenProv);
                    if (chosenModel.id) setSelectedModel(chosenModel.id);
                    const filePayload =
                      picked && picked.textContent !== undefined
                        ? { filename: picked.name, content: picked.textContent }
                        : null;
                    setDraftPrompt("");
                    await handleRunQuery(textPrompt, mode, filePayload);
                  }}
                />
              </div>
              </ThreadPrimitive.Root>
            </AssistantRuntimeProvider>
          </div>

          {/* Right Panel: Collapsible Live Operation Sidebar (Desktop) */}
          {contextOpen ? (
            <aside className="space-y-3 lg:col-span-4">
              <div className="card mb-0">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="card-title m-0 text-sm">Live Operation</h4>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      runningId
                        ? "bg-sky-50 text-sky-700"
                        : pendingApprovals.length > 0
                          ? "bg-amber-100 text-amber-900"
                          : "bg-emerald-100 text-emerald-800"
                    }`}
                  >
                    {runningId
                      ? "Analyzing..."
                      : pendingApprovals.length > 0
                        ? `${pendingApprovals.length} Approval Pending`
                        : "Ready"}
                  </span>
                </div>

                <div className="mt-3 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                    <span className="text-slate-500">AI Connection</span>
                    <span className="flex items-center gap-1.5 font-bold text-[#142847]">
                      <AiProviderBrandSvg provider={activeProvider} size={16} />
                      {activeProvider}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                    <span className="text-slate-500">Active Model</span>
                    <span className="max-w-[160px] truncate font-mono font-bold text-[#142847]">
                      {selectedModel || overview?.providers[activeProvider]?.model || "Default"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                    <span className="text-slate-500">Open Errors</span>
                    <button
                      type="button"
                      onClick={() => setSubTab("ERRORS")}
                      className="cursor-pointer border-0 bg-transparent p-0 font-bold text-[#142847] underline"
                    >
                      {openErrorsCount} open
                    </button>
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                    <span className="text-slate-500">Waiting Approvals</span>
                    <button
                      type="button"
                      onClick={() => setSubTab("REPAIRS")}
                      className="cursor-pointer border-0 bg-transparent p-0 font-bold text-[#142847] underline"
                    >
                      {pendingApprovals.length} pending
                    </button>
                  </div>
                </div>

                {latestAssistantResult?.links && latestAssistantResult.links.length > 0 ? (
                  <div className="mt-3 border-t border-slate-100 pt-3">
                    <div className="mb-1.5 text-[11px] font-bold uppercase text-slate-500">Recent Workspace Links</div>
                    <div className="flex flex-wrap gap-1.5">
                      {latestAssistantResult.links.map((l, idx) => (
                        <a
                          key={idx}
                          href={l.url}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary min-h-[34px] px-2.5 py-1 text-[11.5px]"
                        >
                          <ExternalLink size={12} /> {l.label}
                        </a>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>

              {pendingApprovals.length > 0 ? (
                <div className="card mb-0 border border-amber-200 bg-[#FFFDF7]">
                  <div className="text-xs font-extrabold uppercase tracking-wide text-amber-900">
                    Needs Your Approval
                  </div>
                  <div className="mt-1 text-sm font-bold text-[#142847]">{pendingApprovals[0].title}</div>
                  <div className="mt-1 text-xs text-slate-600">
                    Risk: {pendingApprovals[0].risk} • {pendingApprovals[0].affectedRecords.length || 1} item(s)
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary mt-3 min-h-[40px] w-full text-xs"
                    onClick={() => setSubTab("REPAIRS")}
                  >
                    Review in Repairs
                  </button>
                </div>
              ) : null}
            </aside>
          ) : null}
        </div>
      ) : null}

      {/* ====================================================================
          SECONDARY TABS (DELEGATED TO CLEAN MODULAR PANELS)
         ==================================================================== */}
      {subTab === "ERRORS" && overview ? (
        <ErrorsPanel
          errors={overview.errorCenter.errors}
          onSendToAgent={(p, m) => {
            setSubTab("AGENT");
            setMode(m);
            setDraftPrompt(p);
          }}
          onIgnore={async (code) => {
            setErr("");
            try {
              await aiOpsWebApi.ignoreErrorCode(code);
              setNotice(`Ignored ${code}.`);
              await reloadOverview();
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Could not ignore error code.");
            }
          }}
        />
      ) : null}

      {subTab === "REPAIRS" && overview ? (
        <RepairsPanel
          approvals={overview.approvals}
          busyKey={busyKey}
          onPreviewSheetRepair={async () => {
            setErr("");
            try {
              const res = await aiOpsWebApi.runTool("workspace.repair_sheets_safe", { dryRun: true });
              setNotice(res.approvalRequired ? `Approval queued: ${res.approval?.title}` : "Dry-run sheet preview complete.");
              await reloadOverview();
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Sheet preview check failed.");
            }
          }}
          onFixDuplicates={async () => {
            setErr("");
            try {
              const res = await aiOpsWebApi.runTool("workspace.fix_duplicates", {});
              setNotice(res.approvalRequired ? `Approval queued: ${res.approval?.title}` : "Duplicate verification complete.");
              await reloadOverview();
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Duplicate check failed.");
            }
          }}
          onDecideApproval={handleApprovalDecision}
          onRollbackApproval={async (id) => {
            setBusyKey(id);
            setErr("");
            try {
              await aiOpsWebApi.rollbackApproval(id);
              setNotice("Rolled back change cleanly.");
              await reloadOverview();
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Rollback failed.");
            } finally {
              setBusyKey("");
            }
          }}
        />
      ) : null}

      {subTab === "PROVIDERS" && overview ? (
        <ProvidersPanel
          overview={overview}
          liveCatalog={liveCatalog}
          modelSource={modelSource}
          keyInputs={keyInputs}
          modelInputs={modelInputs}
          busyKey={busyKey}
          onChangeKey={(pid, val) => setKeyInputs((prev) => ({ ...prev, [pid]: val }))}
          onChangeModel={(pid, val) => setModelInputs((prev) => ({ ...prev, [pid]: val }))}
          onRefreshCatalog={refreshProviderCatalog}
          onSaveProvider={async (pid) => {
            setBusyKey(`save_${pid}`);
            setErr("");
            try {
              await aiOpsWebApi.saveProvider(pid, {
                apiKey: keyInputs[pid] || undefined,
                model: modelInputs[pid] ?? overview.providers[pid].model,
                enabled: true,
              });
              setKeyInputs((prev) => ({ ...prev, [pid]: "" }));
              setNotice(`${pid} settings encrypted & saved across Web + App.`);
              await reloadOverview();
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Save failed");
            } finally {
              setBusyKey("");
            }
          }}
          onTestProvider={async (pid) => {
            setBusyKey(`test_${pid}`);
            setErr("");
            try {
              const r = await aiOpsWebApi.testProvider(pid);
              if (r.ok) setNotice(`${pid}: ${r.detail}`);
              else setErr(`${pid}: ${r.detail}`);
              await reloadOverview();
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Connection test failed");
            } finally {
              setBusyKey("");
            }
          }}
          onSetDefault={async (pid) => {
            setBusyKey(`def_${pid}`);
            setErr("");
            try {
              await aiOpsWebApi.updateBudget({ preferredProvider: pid });
              setNotice(`${pid} is now the default AI provider across Web & Mobile.`);
              await reloadOverview();
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Failed to set default provider.");
            } finally {
              setBusyKey("");
            }
          }}
          onToggleEnable={async (pid, nextEnabled) => {
            setBusyKey(`tog_${pid}`);
            setErr("");
            try {
              await aiOpsWebApi.saveProvider(pid, { enabled: nextEnabled });
              await reloadOverview();
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Failed to update provider state.");
            } finally {
              setBusyKey("");
            }
          }}
          onDeleteProvider={async (pid) => {
            setBusyKey(`del_${pid}`);
            setErr("");
            try {
              await aiOpsWebApi.deleteProvider(pid);
              setNotice(`${pid} key removed from vault.`);
              await reloadOverview();
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Failed to remove provider key.");
            } finally {
              setBusyKey("");
            }
          }}
        />
      ) : null}

      {subTab === "PERMISSIONS" && overview ? (
        <PermissionsPanel
          permissions={overview.permissions}
          onTogglePermission={async (key, nextVal) => {
            setErr("");
            try {
              await aiOpsWebApi.updatePermissions({ [key]: nextVal });
              await reloadOverview();
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Failed to update permission.");
            }
          }}
        />
      ) : null}

      {subTab === "USAGE" && overview ? (
        <UsagePanel
          overview={overview}
          todayUsd={todayUsd}
          monthUsd={monthUsd}
          onToggleFallback={async (nextVal) => {
            setErr("");
            try {
              await aiOpsWebApi.updateBudget({ autoFallback: nextVal });
              await reloadOverview();
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Failed to update fallback setting.");
            }
          }}
        />
      ) : null}

      {subTab === "ACTIVITY" && overview ? <ActivityAndSystemPanel overview={overview} /> : null}

      {subTab === "MEMORY" && overview ? <MemoryPanel memory={overview.memory} /> : null}
    </div>
  );
}
