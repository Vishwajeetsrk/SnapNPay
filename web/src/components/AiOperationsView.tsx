import { useEffect, useMemo, useRef, useState } from "react";
import { showSuccessPopup } from "./ui/SuccessPopup";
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
  AlertTriangle,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  OctagonX,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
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
import { AiProviderBrandSvg, GuardiansUmbrellaSvg } from "./BrandMark";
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
import { AgentPlanning } from "@/components/ui/ai-planning";
import {
  PromptTray,
  ANTHROPIC as PT_ANTHROPIC,
  OPENAI as PT_OPENAI,
  GOOGLE as PT_GOOGLE,
  type TrayModel,
  type TrayMode,
} from "@/components/ui/prompt-tray";
import { RunCard, type RunCardStep } from "@/components/ui/run-card";
import { ModelPicker, type ModelPickerProvider } from "@/components/ui/model-picker";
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
  { label: "Audit Sheet formulas & duplicates", prompt: "Audit Google Sheet formulas, tabs, and duplicate expenses", mode: "AUDIT" },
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
    className="text-[15px] leading-[1.68] text-[#1A1F2E] [&_h1]:mt-3 [&_h1]:text-lg [&_h1]:font-bold [&_h2]:mt-3 [&_h2]:text-base [&_h2]:font-bold [&_h3]:mt-2.5 [&_h3]:text-sm [&_h3]:font-bold [&_p]:m-0 [&_p+p]:mt-2.5 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul>li+li]:mt-1 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol>li+li]:mt-1 [&_a]:font-medium [&_a]:text-[#0052CC] [&_a]:underline [&_a]:underline-offset-2 hover:[&_a]:text-[#003d99] [&_blockquote]:my-2.5 [&_blockquote]:border-l-3 [&_blockquote]:border-[#0052CC]/40 [&_blockquote]:pl-3.5 [&_blockquote]:text-[#475569] [&_pre]:my-2.5 [&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:bg-[#1A1F2E] [&_pre]:p-3.5 [&_pre]:text-xs [&_pre]:text-[#F8FAFC] [&_code]:rounded [&_code]:bg-[#F3F1EF] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-[13px] [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-inherit"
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
  const [copiedAnswer, setCopiedAnswer] = useState(false);
  const res = turn.result;
  if (!res) return null;

  const toolCalls = useMemo(() => mapStepsToToolCalls(res.steps), [res.steps]);
  const hasDiagnosticSummary = Boolean(res.whatHappened || res.why || res.result);
  const isChatTurn =
    res.responseKind === "CHAT" ||
    (!res.whatHappened &&
      !res.why &&
      toolCalls.length === 0 &&
      !res.previewTable?.rows?.length &&
      !(res.proposedApprovals?.length));
  const hasStepFailures = toolCalls.some((tc) => tc.status === "FAILED" || tc.status === "WARNING");
  const isDiagnosticTurn =
    !isChatTurn &&
    (res.responseKind === "DIAGNOSTIC" ||
      res.responseKind === "REPAIR" ||
      hasStepFailures ||
      Boolean(res.proposedApprovals?.length));
  const summaryImpactText = toFriendlyText(res.result || res.nextStep || "");

  const handleCopyFullAnswer = async () => {
    const parts = [
      res.summary ? toFriendlyText(res.summary) : "",
      res.whatHappened ? `Problem: ${toFriendlyText(res.whatHappened)}` : "",
      res.why ? `Cause: ${toFriendlyText(res.why)}${res.where ? ` (${toFriendlyText(res.where)})` : ""}` : "",
      summaryImpactText ? `Result: ${summaryImpactText}` : "",
      res.links?.length ? `Links:\n${res.links.map((l) => `- ${l.label}: ${l.url}`).join("\n")}` : "",
    ].filter(Boolean);
    try {
      await navigator.clipboard?.writeText(parts.join("\n\n"));
      setCopiedAnswer(true);
      onCopySuccess("Answer copied to clipboard.");
      window.setTimeout(() => setCopiedAnswer(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div className="flex gap-3 md:gap-4 max-w-full sm:max-w-3xl">
      <div className="flex-shrink-0 mt-1">
        <div
          className={`w-8 h-8 md:w-9 md:h-9 rounded-full flex items-center justify-center shadow-xs ${
            isDiagnosticTurn ? "bg-[#1A1F2E] text-white" : "bg-white border border-[#E8E6E3] text-[#1A1F2E]"
          }`}
        >
          <AiProviderBrandSvg provider={res.providerUsed as AiProviderId} size={18} />
        </div>
      </div>

      <div className="min-w-0 flex-1 rounded-2xl border border-[#E8E6E3] bg-white p-4 sm:p-5 shadow-xs space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F3F1EF] pb-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-[#1A1F2E]">SnapNPay AI</span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#E8E6E3] bg-[#faf9f7] px-2 py-0.5 text-[11px] font-medium text-[#64748b]">
              {res.providerUsed}
            </span>
            {res.skillsUsed?.length ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#d6e4ff] bg-[#f0f5ff] px-2 py-0.5 text-[11px] font-semibold text-[#0052CC]">
                {res.skillsUsed[0]}
              </span>
            ) : null}
            {isDiagnosticTurn ? (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  /HIGH|CRITICAL/i.test(res.risk)
                    ? "bg-amber-100 text-amber-900"
                    : "bg-[#dcfce7] text-[#166534]"
                }`}
              >
                <CheckCircle2 size={11} />
                {res.risk === "LOW" || res.risk === "LEVEL_1_READ" ? "Read-only check" : `${res.risk} risk`}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => void handleCopyFullAnswer()}
            className="inline-flex min-h-[30px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#E8E6E3] bg-[#faf9f7] px-2.5 py-1 text-[11.5px] font-semibold text-[#475569] transition-colors hover:border-[#0052CC]/40 hover:bg-[#f0f5ff] hover:text-[#0052CC]"
            title="Copy formatted answer"
          >
            {copiedAnswer ? <Check size={12} className="text-[#16a34a]" /> : <Copy size={12} />}
            {copiedAnswer ? "Copied" : "Copy"}
          </button>
        </div>

        <div>
          <MessagePrimitive.Parts
            components={{
              Text: AssistantSummaryMarkdown,
            }}
          />
        </div>

        {isDiagnosticTurn && hasDiagnosticSummary && !res.previewTable?.rows?.length ? (
          <div className="bg-[#f0f5ff] border border-[#d6e4ff] rounded-2xl p-4 md:p-5 shadow-xs">
            <div className="space-y-3 md:space-y-3.5">
              {res.whatHappened ? (
                <div className="flex flex-col sm:flex-row gap-1 sm:gap-4">
                  <div className="w-full sm:w-20 flex-shrink-0 text-sm font-semibold text-[#0052CC]">Problem</div>
                  <div className="text-[15px] text-[#1A1F2E] leading-relaxed">{toFriendlyText(res.whatHappened)}</div>
                </div>
              ) : null}
              {res.why ? (
                <div className="flex flex-col sm:flex-row gap-1 sm:gap-4">
                  <div className="w-full sm:w-20 flex-shrink-0 text-sm font-semibold text-[#0052CC]">Cause</div>
                  <div className="text-[15px] text-[#1A1F2E] leading-relaxed">
                    {toFriendlyText(res.why)}
                    {res.where ? ` (${toFriendlyText(res.where)})` : ""}
                  </div>
                </div>
              ) : null}
              {summaryImpactText ? (
                <div className="flex flex-col sm:flex-row gap-1 sm:gap-4">
                  <div className="w-full sm:w-20 flex-shrink-0 text-sm font-semibold text-[#0052CC]">
                    {res.result ? "Result" : "Next Step"}
                  </div>
                  <div className="text-[15px] text-[#1A1F2E] leading-relaxed">{summaryImpactText}</div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {res.previewTable && res.previewTable.rows.length > 0 ? (
          <div className="table-scroll rounded-2xl border border-[#E8E6E3] bg-white p-3.5 shadow-xs">
            <div className="mb-2 text-xs font-bold text-[#1A1F2E]">{res.previewTable.title}</div>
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
              <div className="mt-2 text-xs font-bold text-[#1A1F2E]">{res.previewTable.footer}</div>
            ) : null}
          </div>
        ) : null}

        {res.links && res.links.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {res.links.map((lnk, idx) => (
              <a
                key={`${lnk.url}_${idx}`}
                href={lnk.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E8E6E3] bg-white px-3.5 py-2 text-xs font-semibold text-[#1A1F2E] no-underline transition-colors hover:border-[#0052CC]/50 hover:text-[#0052CC]"
              >
                <ExternalLink size={13} /> {lnk.label}
              </a>
            ))}
          </div>
        ) : null}

        {isDiagnosticTurn && (res.nextStep || hasStepFailures) ? (
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {res.nextStep ? (
              <button
                type="button"
                className="min-h-[42px] px-4 py-2 bg-[#0052CC] border border-transparent rounded-xl text-[13.5px] font-medium text-white hover:bg-[#003d99] shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer"
                onClick={() => onFollowUp(`Prepare a safe fix for: ${res.nextStep}`, "FIX")}
              >
                <Wrench size={14} />
                Fix Safely
              </button>
            ) : null}
            <button
              type="button"
              className="min-h-[42px] px-4 py-2 bg-white border border-[#cbd5e1] rounded-xl text-[13.5px] font-medium text-[#334155] hover:bg-[#f8fafc] hover:border-[#94a3b8] hover:text-[#0052CC] transition-all flex items-center justify-center cursor-pointer"
              onClick={() => onFollowUp(`Diagnose deeper root cause for: ${res.summary}`, "DIAGNOSE")}
            >
              Diagnose
            </button>
            <button
              type="button"
              className="min-h-[42px] px-4 py-2 bg-white border border-[#cbd5e1] rounded-xl text-[13.5px] font-medium text-[#334155] hover:bg-[#f8fafc] hover:border-[#94a3b8] hover:text-[#0052CC] transition-all flex items-center justify-center cursor-pointer"
              onClick={() => onFollowUp(`Explain clearly what this means for our team: ${res.summary}`, "EXPLAIN")}
            >
              Explain
            </button>
          </div>
        ) : null}

        {res.proposedApprovals.map((apr) => {
          const isHighRisk = /HIGH|CRITICAL|FINANCIAL|LEVEL_3|LEVEL_4|DESTRUCTIVE/i.test(String(apr.risk || ""));
          const confirming = confirmAprId === apr.approvalId;
          const isExecuted = apr.status === "EXECUTED";
          const isCancelled = apr.status === "CANCELLED" || apr.status === "ROLLED_BACK";
          return (
            <div
              key={apr.approvalId}
              className={`rounded-2xl border p-4 ${
                isExecuted
                  ? "border-[#86EFAC] bg-[#DCFCE7]"
                  : isCancelled
                    ? "border-[#E8E6E3] bg-[#faf9f7]"
                    : "border-amber-300 bg-amber-50"
              }`}
            >
              <div
                className={`text-xs font-bold uppercase tracking-wide ${
                  isExecuted ? "text-[#166534]" : isCancelled ? "text-[#64748b]" : "text-amber-900"
                }`}
              >
                {isExecuted
                  ? "Executed & Verified"
                  : isCancelled
                    ? apr.status
                    : `Review Change • ${apr.risk} Risk`}
              </div>
              <div className="mt-1 text-sm font-bold text-[#1A1F2E]">{apr.title}</div>
              <div className="mt-2 space-y-1 text-xs text-slate-800">
                <div><strong>Where:</strong> {toFriendlyText(apr.where)}</div>
                <div><strong>Before:</strong> {apr.oldValue} → <strong>After:</strong> {apr.newValue}</div>
                <div><strong>Rollback:</strong> {apr.rollbackMethod}</div>
                {apr.executionResult ? (
                  <div><strong>Outcome:</strong> {apr.executionResult}</div>
                ) : null}
              </div>
              {apr.status === "PENDING" ? (
                confirming ? (
                  <div className="mt-3 rounded-xl border border-amber-400 bg-white p-3 text-xs text-amber-950">
                    <div className="font-bold">Confirm {apr.risk} execution?</div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="min-h-[44px] rounded-xl border-0 bg-[#0052CC] px-4 text-xs font-semibold text-white hover:bg-[#003d99] cursor-pointer"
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
                        className="min-h-[44px] rounded-xl border border-[#cbd5e1] bg-white px-4 text-xs font-semibold text-[#334155] cursor-pointer"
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
                      className="min-h-[44px] rounded-xl border border-[#cbd5e1] bg-white px-4 text-xs font-semibold text-[#334155] cursor-pointer"
                      disabled={busyKey === apr.approvalId}
                      onClick={() => void onDecideApproval(apr, "CANCEL")}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border-0 bg-[#0052CC] px-4 text-xs font-semibold text-white hover:bg-[#003d99] cursor-pointer"
                      disabled={busyKey === apr.approvalId}
                      onClick={() => (isHighRisk ? setConfirmAprId(apr.approvalId) : void onDecideApproval(apr, "APPROVE"))}
                    >
                      <CheckCircle2 size={14} /> Approve &amp; Execute
                    </button>
                  </div>
                )
              ) : null}
            </div>
          );
        })}

        {toolCalls.length > 0 ? <ToolCallsSection toolCalls={toolCalls} /> : null}

        {!isChatTurn && (res.technicalExplanation || res.readyPrompt) ? (
          <div className="pt-1">
            <button
              type="button"
              aria-expanded={techOpen}
              className="inline-flex min-h-[38px] cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs font-semibold text-[#64748b] hover:text-[#1A1F2E]"
              onClick={() => setTechOpen((v) => !v)}
            >
              {techOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              Technical details
            </button>

            {techOpen ? (
              <div className="mt-2 space-y-2 rounded-2xl border border-[#E8E6E3] bg-white p-3.5 text-xs text-[#64748b]">
                <div className="text-[#1A1F2E]"><strong>Request ID:</strong> {res.agentRequestId}</div>
                <div className="text-[#1A1F2E]"><strong>Model:</strong> {res.providerUsed} • {res.modelUsed}</div>
                {res.technicalExplanation ? (
                  <div className="whitespace-pre-wrap leading-relaxed text-[#64748b]">{res.technicalExplanation}</div>
                ) : null}
                {res.readyPrompt ? (
                  <div className="mt-2 rounded-xl border border-[#E8E6E3] bg-[#faf9f7] p-2.5">
                    <div className="mb-1 flex items-center justify-between gap-2 text-[#1A1F2E]">
                      <strong>Prompt for {res.readyPrompt.targetTool}</strong>
                      <button
                        type="button"
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-[#cbd5e1] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1A1F2E] cursor-pointer"
                        onClick={() => {
                          void navigator.clipboard.writeText(res.readyPrompt!.promptText);
                          onCopySuccess("Copied prompt.");
                        }}
                      >
                        <Copy size={12} /> Copy
                      </button>
                    </div>
                    <pre className="m-0 whitespace-pre-wrap text-[11.5px] text-[#64748b]">{res.readyPrompt.promptText}</pre>
                  </div>
                ) : null}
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
  const [logoImgErr, setLogoImgErr] = useState(false);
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

  useEffect(() => {
    if (!notice) return;
    showSuccessPopup({ title: "Done", message: notice });
  }, [notice]);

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
      setConversation((prev) =>
        prev.map((turn) => {
          if (!turn.result?.proposedApprovals?.length) return turn;
          return {
            ...turn,
            result: {
              ...turn.result,
              proposedApprovals: turn.result.proposedApprovals.map((a) =>
                a.approvalId === approval.approvalId ? res.approval : a
              ),
            },
          };
        })
      );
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

  const trayModels = useMemo<TrayModel[]>(() => {
    const iconFor = (pk?: string) =>
      pk === "CLAUDE" ? PT_ANTHROPIC : pk === "OPENAI" ? PT_OPENAI : pk === "GEMINI" ? PT_GOOGLE : <OpenRouterIcon size={16} />;
    return mascotModels.map((m) => ({
      id: m.id,
      name: `${m.name}${m.available ? "" : " (Key Needed)"}`,
      short: m.name,
      icon: iconFor(m.providerKey),
      group: m.provider,
    }));
  }, [mascotModels]);

  const trayModes = useMemo<TrayMode[]>(
    () => [
      { id: "DIAGNOSE", label: "Diagnose", note: "Find out what is wrong", color: "#0052CC", placeholder: "Describe the issue or paste an RNP-... ID", icon: <Bot size={15} /> },
      { id: "FIX", label: "Fix", note: "Prepare a safe repair plan", color: "#16a34a", placeholder: "Describe what you want safely repaired", icon: <Wrench size={15} /> },
      { id: "VERIFY", label: "Verify", note: "Check Sheets, Drive & Sync", color: "#7c3aed", placeholder: "Verify a claim, user mapping, or sheet", icon: <CheckCircle2 size={15} /> },
      { id: "EXPLAIN", label: "Explain", note: "Plain-language explanation", color: "#0f766e", placeholder: "Ask for a clear explanation", icon: <Bell size={15} /> },
      { id: "AUDIT", label: "Audit", note: "Security & RBAC audit", color: "#b45309", placeholder: "Audit permissions, logs, or rules", icon: <Clock size={15} /> },
    ],
    [],
  );

  const activeRunSteps = useMemo<RunCardStep[]>(() => {
    if (!runningId) return [];
    return [
      { id: "validate", title: "Checking admin permissions", icon: "lock", state: "done", duration: 0.3 },
      { id: "bridge", title: "Inspecting Sheet & Drive", icon: "cloud", state: elapsedSec >= 2 ? "done" : "running", duration: elapsedSec >= 2 ? 1.7 : undefined },
      { id: "synth", title: `Synthesizing via ${activeProvider}`, icon: "spark", state: elapsedSec >= 2 ? "running" : "pending" },
    ];
  }, [runningId, elapsedSec, activeProvider]);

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

  const aiTabs: Array<{ id: AiSubTab; label: string }> = [
    { id: "AGENT", label: "Agent" },
    { id: "ERRORS", label: openErrorsCount > 0 ? `Errors (${openErrorsCount})` : "Errors" },
    { id: "REPAIRS", label: pendingApprovals.length > 0 ? `Repairs (${pendingApprovals.length})` : "Repairs" },
    { id: "PROVIDERS", label: "Providers" },
    { id: "PERMISSIONS", label: "Permissions" },
    { id: "USAGE", label: "Usage" },
    { id: "ACTIVITY", label: "Activity" },
    { id: "MEMORY", label: "Memory" },
  ];

  const todayStr = new Date().toISOString().slice(0, 10);
  const monthStr = todayStr.slice(0, 7);
  const todayUsd = (overview?.usage || [])
    .filter((u) => u.date === todayStr)
    .reduce((s, u) => s + u.estimatedUsd, 0);
  const monthUsd = (overview?.usage || [])
    .filter((u) => u.month === monthStr)
    .reduce((s, u) => s + u.estimatedUsd, 0);

  const activeProviderCfg = overview?.providers?.[activeProvider];
  const activeModelDisplay = selectedModel || activeProviderCfg?.model || "Gemini 2.5 Flash";
  const isProviderOnline = Boolean(
    activeProviderCfg?.configured && activeProviderCfg?.enabled && activeProviderCfg?.status !== "FAILED",
  );
  const activeModeObj = PRIMARY_MODES.find((m) => m.id === mode);

  return (
    <div className="rounded-3xl border border-[#E8E6E3] bg-[#faf9f7] overflow-hidden shadow-xs">
      <header className="sticky top-0 z-30 bg-white border-b border-[#E8E6E3]">
        <div className="min-h-16 px-4 md:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <h3 className="m-0 font-semibold text-[#1A1F2E] text-base sm:text-lg tracking-tight truncate">
              SnapNPay Admin
            </h3>
            <span className="text-[#E8E6E3] hidden sm:inline">|</span>
            <span className="font-medium text-[#64748b] text-sm hidden sm:inline truncate">
              AI Operations
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {runningId ? (
              <button
                type="button"
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold border-0 cursor-pointer flex items-center gap-1.5 hover:bg-rose-700"
                onClick={() => void handleStopAgent()}
              >
                <OctagonX size={15} /> Stop Agent
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setSubTab("ERRORS")}
              aria-label={`View errors (${openErrorsCount} open)`}
              title={`Open Errors (${openErrorsCount})`}
              className="relative min-h-[44px] min-w-[44px] flex items-center justify-center text-[#64748b] hover:bg-[#F3F1EF] hover:text-[#1A1F2E] rounded-xl border-0 bg-transparent cursor-pointer transition-colors"
            >
              <Bell size={19} />
              {openErrorsCount > 0 ? (
                <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-[#0052CC]" />
              ) : null}
            </button>

            {subTab === "AGENT" ? (
              <button
                type="button"
                className="hidden lg:inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E8E6E3] bg-white px-3 py-1.5 text-xs font-medium text-[#64748b] hover:text-[#1A1F2E] hover:bg-[#F3F1EF] cursor-pointer transition-colors"
                onClick={() => setContextOpen((v) => !v)}
              >
                {contextOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
                {contextOpen ? "Hide Panel" : "Live Panel"}
              </button>
            ) : null}

            <button
              type="button"
              aria-label="Refresh AI Operations"
              title={TAB_DESCRIPTIONS[subTab]}
              onClick={() => void reloadOverview()}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#E8E6E3] bg-white text-[#64748b] hover:bg-[#F3F1EF] hover:text-[#1A1F2E] cursor-pointer transition-colors"
            >
              <RefreshCw size={17} className={loading ? "snp-spin" : ""} />
            </button>
          </div>
        </div>

        <div className="px-4 md:px-6 overflow-x-auto no-scrollbar border-t border-[#F3F1EF]">
          <nav className="flex gap-5 sm:gap-6 min-w-max" role="tablist" aria-label="AI Operations sections">
            {aiTabs.map((t) => {
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSubTab(t.id)}
                  className={`h-12 flex items-center text-sm px-1 border-0 border-b-2 bg-transparent cursor-pointer transition-colors whitespace-nowrap ${
                    active
                      ? "font-semibold text-[#0052CC] border-b-[#0052CC]"
                      : "font-medium text-[#64748b] border-b-transparent hover:text-[#1A1F2E]"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </nav>
        </div>

        {notice ? (
          <div className="mx-4 md:mx-6 my-2.5 flex items-center justify-between gap-2 rounded-xl border border-[#2D7F4A]/25 bg-[#f0f7f2] px-3.5 py-2 text-xs font-semibold text-[#2D7F4A]">
            <span className="flex items-center gap-2"><CheckCircle2 size={14} /> {notice}</span>
            <button type="button" className="border-0 bg-transparent text-xs font-bold text-[#2D7F4A] cursor-pointer" onClick={() => setNotice("")}>
              Dismiss
            </button>
          </div>
        ) : null}

        {err && overview ? (
          <div className="mx-4 md:mx-6 my-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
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
      </header>

      <div className="p-4 md:p-6">
        {loading && !overview ? (
          <div className="grid gap-3">
            <div className="rounded-2xl border border-[#E8E6E3] h-36 animate-pulse motion-reduce:animate-none bg-white/80" />
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-2xl border border-[#E8E6E3] h-28 animate-pulse motion-reduce:animate-none bg-white/80" />
              <div className="rounded-2xl border border-[#E8E6E3] h-28 animate-pulse motion-reduce:animate-none bg-white/80" />
            </div>
          </div>
        ) : null}

        {err && !overview ? <AiErrorFallbackCard message={err} onRetry={() => void reloadOverview()} /> : null}

        {subTab === "AGENT" ? (
          <div className={`grid grid-cols-1 gap-5 ${contextOpen ? "lg:grid-cols-12" : ""}`}>
            <div className={`${contextOpen ? "lg:col-span-8" : "max-w-4xl w-full mx-auto"} flex flex-col`}>
              <AssistantRuntimeProvider runtime={auiRuntime}>
                <ThreadPrimitive.Root className="flex min-h-[520px] flex-col justify-between">
                  <ThreadPrimitive.Viewport
                    autoScroll
                    className="relative flex max-h-[600px] flex-1 flex-col gap-6 overflow-y-auto px-1 pb-6"
                  >
                    <div className="pt-2 pb-2 text-center">
                      <h2 className="m-0 text-2xl md:text-3xl font-semibold text-[#1A1F2E]">How can I help?</h2>
                      <p className="mt-2 mb-0 text-[15px] text-[#64748b]">
                        Ask about expenses, sheets, users, or system health.
                      </p>

                      <button
                        type="button"
                        onClick={() => setSubTab("PROVIDERS")}
                        className="inline-flex items-center gap-3 mt-5 bg-white border border-[#E8E6E3] rounded-full px-4 py-1.5 shadow-xs hover:border-[#0052CC]/40 cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-1.5">
                          <AiProviderBrandSvg provider={activeProvider} size={15} />
                          <span className="text-xs font-semibold text-[#1A1F2E]">{activeModelDisplay}</span>
                        </div>
                        <div className="w-px h-3 bg-[#E8E6E3]" />
                        <span className="text-[11px] text-[#64748b] font-medium">
                          {activeProviderCfg?.configured ? "Admin Vault" : "Setup"}
                        </span>
                        <div className="w-px h-3 bg-[#E8E6E3]" />
                        {isProviderOnline ? (
                          <span className="text-[11px] font-semibold text-[#2D7F4A] flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#2D7F4A]" />
                            Online
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold text-amber-700 flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                            Key Needed
                          </span>
                        )}
                      </button>
                    </div>

                    <ThreadPrimitive.Empty>
                      {!runningId ? (
                        <div className="grid w-full max-w-2xl mx-auto grid-cols-1 gap-2 sm:grid-cols-2 pb-2">
                          {QUICK_SHORTCUTS.map((qs) => (
                            <button
                              key={qs.label}
                              type="button"
                              onClick={() => {
                                if (qs.mode) setMode(qs.mode);
                                setDraftPrompt(qs.prompt);
                              }}
                              className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-2xl border border-[#E8E6E3] bg-white px-4 py-2.5 text-left text-[13px] font-medium text-[#1A1F2E] transition-colors hover:border-[#0052CC]/40 hover:bg-[#f0f5ff]/60 hover:text-[#0052CC]"
                            >
                              <span className="line-clamp-2">{qs.label}</span>
                              <span className="shrink-0 text-[11px] font-semibold text-[#0052CC]">Ask</span>
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </ThreadPrimitive.Empty>

                    <ThreadPrimitive.Messages>
                      {({ message }) => {
                        const turn = turnById.get(message.id);
                        if (!turn) return null;
                        if (turn.role === "user") {
                          return (
                            <MessagePrimitive.Root className="flex flex-col items-end gap-1">
                              <div className="bg-[#F3F1EF] px-5 py-3.5 rounded-2xl rounded-tr-sm shadow-xs max-w-[90%] sm:max-w-xl text-[#1A1F2E]">
                                <div className="mb-1 flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-wide text-[#64748b]">
                                  <span>{turn.mode || "DIAGNOSE"}</span>
                                  <span>•</span>
                                  <span>{turn.timestamp}</span>
                                </div>
                                <div className="text-[15px] leading-relaxed whitespace-pre-wrap">{turn.text}</div>
                              </div>
                            </MessagePrimitive.Root>
                          );
                        }
                        if (turn.role === "error") {
                          return (
                            <MessagePrimitive.Root className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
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
                      <div className="flex flex-col items-start gap-2 max-w-full sm:max-w-3xl">
                        <div className="w-full max-w-[340px]">
                          <RunCard
                            status="running"
                            steps={activeRunSteps}
                            current={elapsedSec >= 2 ? "synth" : "bridge"}
                            elapsed={elapsedSec}
                            size={1.15}
                            title="SnapNPay AI Background Run"
                            accent="#0052CC"
                            success="#16a34a"
                            onStop={() => void handleStopAgent()}
                          />
                        </div>
                        <div className="w-full">
                          <AgentPlanning
                            title={`Analyzing SnapNPay workspace (${elapsedSec}s)`}
                            steps={[
                              {
                                id: "validate",
                                title: "Verify admin request & workspace session",
                                status: "success",
                              },
                              {
                                id: "bridge",
                                title: "Query backend, Apps Script & Google Sheets",
                                status: elapsedSec >= 2 ? "success" : "active",
                              },
                              {
                                id: "synth",
                                title: "Synthesize verified findings & safe next steps",
                                status: elapsedSec >= 2 ? "active" : "pending",
                                duration: `${elapsedSec}s`,
                              },
                            ]}
                          />
                        </div>
                      </div>
                    ) : null}

                    <ThreadPrimitive.ScrollToBottom
                      aria-label="Scroll to latest message"
                      className="sticky bottom-2 ml-auto flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#E8E6E3] bg-white/95 text-[#0052CC] shadow-md backdrop-blur-sm hover:bg-[#f0f5ff] disabled:hidden"
                    >
                      <ChevronDown size={16} />
                    </ThreadPrimitive.ScrollToBottom>

                    <div ref={chatBottomRef} />
                  </ThreadPrimitive.Viewport>

                  <div className="sticky bottom-0 z-20 pt-2 bg-gradient-to-t from-[#faf9f7] via-[#faf9f7]/95 to-transparent space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Agent mode">
                        {PRIMARY_MODES.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            aria-pressed={mode === m.id}
                            title={m.hint}
                            onClick={() => setMode(m.id)}
                            className={`min-h-[34px] cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                              mode === m.id
                                ? "border-[#0052CC] bg-[#0052CC] text-white shadow-xs"
                                : "border-[#E8E6E3] bg-white text-[#64748b] hover:text-[#1A1F2E] hover:bg-[#F3F1EF]"
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                        <select
                          aria-label="Additional agent modes"
                          value={EXTRA_MODES.some((e) => e.id === mode) ? mode : ""}
                          onChange={(e) => e.target.value && setMode(e.target.value as AiMode)}
                          className="min-h-[34px] rounded-full border border-[#E8E6E3] bg-white px-2.5 text-xs font-semibold text-[#64748b]"
                        >
                          <option value="">More…</option>
                          {EXTRA_MODES.map((em) => (
                            <option key={em.id} value={em.id}>
                              {em.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="text-[11.5px] font-medium text-[#64748b]">
                        {activeModeObj ? activeModeObj.hint : `Mode: ${mode}`}
                      </div>
                    </div>

                    <PromptTray
                      models={trayModels}
                      selectedModelId={selectedModel || overview?.providers[activeProvider]?.model || trayModels[0]?.id}
                      onModelChange={(chosenId) => {
                        const found = mascotModels.find((m) => m.id === chosenId);
                        if (found?.providerKey && found.providerKey !== "SYSTEM") {
                          setSelectedProvider(found.providerKey as AiProviderId);
                        }
                        setSelectedModel(chosenId);
                      }}
                      modes={trayModes}
                      selectedModeId={mode}
                      onModeChange={(nextMode) => {
                        if (nextMode) setMode(nextMode as AiMode);
                      }}
                      value={draftPrompt}
                      onValueChange={setDraftPrompt}
                      busy={Boolean(runningId)}
                      onStop={() => void handleStopAgent()}
                      placeholder="Ask SnapNPay AI anything… (e.g. Check today's failed expenses, Trace RNP-...)"
                      onSend={async (msg) => {
                        const found = mascotModels.find((m) => m.id === msg.model);
                        const chosenProv =
                          found?.providerKey && found.providerKey !== "SYSTEM"
                            ? (found.providerKey as AiProviderId)
                            : activeProvider;
                        if (chosenProv) setSelectedProvider(chosenProv);
                        if (msg.model) setSelectedModel(msg.model);
                        let filePayload: { filename: string; content: string } | null = null;
                        const firstFile = msg.files[0];
                        if (firstFile) {
                          if (firstFile.text !== undefined) {
                            filePayload = { filename: firstFile.name, content: firstFile.text };
                          } else if (firstFile.file) {
                            try {
                              const content = await firstFile.file.text();
                              filePayload = { filename: firstFile.name, content };
                            } catch {
                              filePayload = null;
                            }
                          }
                        }
                        const runMode = (msg.mode as AiMode) || mode;
                        setDraftPrompt("");
                        await handleRunQuery(msg.text, runMode, filePayload);
                      }}
                    />
                  </div>
                </ThreadPrimitive.Root>
              </AssistantRuntimeProvider>
            </div>

            {contextOpen ? (
              <aside className="space-y-3 lg:col-span-4">
                <div className="rounded-2xl border border-[#E8E6E3] bg-white p-4 shadow-xs">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="m-0 text-sm font-semibold text-[#1A1F2E]">Live Operation</h4>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        runningId
                          ? "bg-[#f0f5ff] text-[#0052CC]"
                          : pendingApprovals.length > 0
                            ? "bg-amber-100 text-amber-900"
                            : "bg-[#f0f7f2] text-[#2D7F4A]"
                      }`}
                    >
                      {runningId
                        ? "Analyzing..."
                        : pendingApprovals.length > 0
                          ? `${pendingApprovals.length} Approval Pending`
                          : "Online"}
                    </span>
                  </div>

                  <div className="mt-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between rounded-xl border border-[#E8E6E3] bg-[#faf9f7] px-3 py-2">
                      <span className="text-[#64748b]">AI Connection</span>
                      <span className="flex items-center gap-1.5 font-semibold text-[#1A1F2E]">
                        <AiProviderBrandSvg provider={activeProvider} size={16} />
                        {activeProvider}
                      </span>
                    </div>
                    <div className="rounded-xl border border-[#E8E6E3] bg-[#faf9f7] px-3 py-2 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[#64748b]">Active Model</span>
                        <button
                          type="button"
                          onClick={() => setSubTab("PROVIDERS")}
                          className="text-[11px] font-semibold text-[#0052CC] hover:underline bg-transparent border-0 cursor-pointer p-0"
                        >
                          Configure Keys
                        </button>
                      </div>
                      {(() => {
                        const providerMeta: Array<{ id: string; key: AiProviderId; name: string }> = [
                          { id: "google", key: "GEMINI", name: "Gemini" },
                          { id: "anthropic", key: "CLAUDE", name: "Claude" },
                          { id: "openai", key: "OPENAI", name: "OpenAI" },
                          { id: "openrouter", key: "OPENROUTER", name: "OpenRouter" },
                        ];
                        const pickerProviders: ModelPickerProvider[] = providerMeta.map((pm) => {
                          const prov = overview?.providers[pm.key];
                          const isConn = Boolean(prov?.configured && prov?.enabled);
                          const cat = overview?.modelCatalog?.[pm.key] || [];
                          return {
                            id: pm.id,
                            name: isConn ? pm.name : `${pm.name} (Not connected)`,
                            models: cat.map((m) => ({
                              id: m.id,
                              name: m.label,
                              description: isConn ? m.tier : "Add API key in Providers",
                              available: isConn,
                              capabilities: m.supportsVision ? (["reasoning", "image"] as const) : (["reasoning"] as const),
                              thinking: ["low", "medium", "high"] as const,
                              defaultThinking: "medium" as const,
                            })),
                          };
                        });
                        return (
                          <ModelPicker
                            className="w-full justify-between"
                            side="left"
                            align="start"
                            providers={pickerProviders}
                            value={selectedModel || overview?.providers[activeProvider]?.model || ""}
                            onValueChange={(modelId, providerId) => {
                              const match = providerMeta.find((p) => p.id === providerId);
                              if (match) setSelectedProvider(match.key);
                              setSelectedModel(modelId);
                            }}
                          />
                        );
                      })()}
                    </div>
                    <div className="flex items-center justify-between rounded-xl border border-[#E8E6E3] bg-[#faf9f7] px-3 py-2">
                      <span className="text-[#64748b]">Open Errors</span>
                      <button
                        type="button"
                        onClick={() => setSubTab("ERRORS")}
                        className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-[#0052CC] hover:underline"
                      >
                        {openErrorsCount} open
                      </button>
                    </div>
                    <div className="flex items-center justify-between rounded-xl border border-[#E8E6E3] bg-[#faf9f7] px-3 py-2">
                      <span className="text-[#64748b]">Waiting Approvals</span>
                      <button
                        type="button"
                        onClick={() => setSubTab("REPAIRS")}
                        className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-[#0052CC] hover:underline"
                      >
                        {pendingApprovals.length} pending
                      </button>
                    </div>
                  </div>

                  {latestAssistantResult?.links && latestAssistantResult.links.length > 0 ? (
                    <div className="mt-3 border-t border-[#E8E6E3] pt-3">
                      <div className="mb-1.5 text-[11px] font-bold uppercase text-[#64748b]">Recent Workspace Links</div>
                      <div className="flex flex-wrap gap-1.5">
                        {latestAssistantResult.links.map((l, idx) => (
                          <a
                            key={idx}
                            href={l.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[#E8E6E3] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[#0052CC] no-underline hover:bg-[#f0f5ff]"
                          >
                            <ExternalLink size={12} /> {l.label}
                          </a>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>

                {pendingApprovals.length > 0 ? (
                  <div className="rounded-2xl border border-[#d6e4ff] bg-[#f0f5ff] p-4 shadow-xs">
                    <div className="text-xs font-bold uppercase tracking-wide text-[#0052CC]">
                      Needs Your Approval
                    </div>
                    <div className="mt-1 text-sm font-semibold text-[#1A1F2E]">{pendingApprovals[0].title}</div>
                    <div className="mt-1 text-xs text-[#64748b]">
                      Risk: {pendingApprovals[0].risk} • {pendingApprovals[0].affectedRecords.length || 1} item(s)
                    </div>
                    <button
                      type="button"
                      className="mt-3 min-h-[42px] w-full rounded-xl border-0 bg-[#0052CC] text-xs font-semibold text-white hover:bg-[#003d99] cursor-pointer"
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
    </div>
  );
}
