import type { ReactNode } from "react";
import { useMemo, useState } from "react";

import {
  ArrowDown01Icon,
  CheckStatusIcon,
  FailedStatusIcon,
  HugeiconsIcon,
  ToolsIcon,
  WaitingStatusIcon,
  WarningStatusIcon,
} from "@/components/ui/tool-calls-section-utils/icons";
import { cn } from "@/lib/utils";
import { formatToolName, getToolCategoryIcon } from "@/components/ui/tool-calls-section-utils/tool-icons";
import { CompactMarkdown, redactSensitiveText } from "@/components/ui/tool-calls-section-utils/compact-markdown";

// ============================================================================
// Types
// ============================================================================

export type ToolOperationalStatus =
  | "CHECKING"
  | "COMPLETE"
  | "WARNING"
  | "FAILED"
  | "WAITING"
  | "REQUIRES_APPROVAL";

export interface ToolCallEntry {
  /** Name of the tool that was called */
  tool_name: string;
  /** Category/integration the tool belongs to (e.g., "gmail", "sheets", "drive") */
  tool_category: string;
  /** Human-readable message describing what the tool did */
  message?: string;
  /** Friendly status for operations UI */
  status?: ToolOperationalStatus;
  /** Whether to show the category label (default: true) */
  show_category?: boolean;
  /** Unique ID for this tool call */
  tool_call_id?: string;
  /** Input parameters passed to the tool */
  inputs?: Record<string, unknown>;
  /** Output/result from the tool */
  output?: string;
  /** URL to custom icon for integrations */
  icon_url?: string;
  /** Friendly name for the integration (e.g., "Google Sheets", "Gmail") */
  integration_name?: string;
}

export interface IntegrationInfo {
  iconUrl?: string;
  name?: string;
}

export interface ToolCallsSectionProps {
  /** Array of tool call entries to display */
  toolCalls: ToolCallEntry[];
  /** Optional map of integration IDs to their info for icon/name lookup */
  integrations?: Map<string, IntegrationInfo>;
  /** Maximum number of icons to show in the stacked display (default: 10) */
  maxIconsToShow?: number;
  /** Whether to start with the accordion expanded (default: false) */
  defaultExpanded?: boolean;
  /** Custom class name for the container */
  className?: string;
  /** Custom icon size (default: 18) */
  iconSize?: number;
  /** Custom icon renderer override */
  renderIcon?: (call: ToolCallEntry, size: number) => ReactNode;
  /** Custom content renderer override for inputs/outputs */
  renderContent?: (content: unknown) => ReactNode;
}

function StatusLabel({ status }: { status?: ToolOperationalStatus }) {
  if (!status) return null;
  if (status === "COMPLETE") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#f0f7f2] px-2 py-0.5 text-[10.5px] font-bold text-[#2D7F4A]">
        <HugeiconsIcon icon={CheckStatusIcon} size={11} />
        Complete
      </span>
    );
  }
  if (status === "WARNING") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold text-amber-800">
        <HugeiconsIcon icon={WarningStatusIcon} size={11} />
        Warning
      </span>
    );
  }
  if (status === "REQUIRES_APPROVAL") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#f0f5ff] px-2 py-0.5 text-[10.5px] font-bold text-[#0052CC]">
        <HugeiconsIcon icon={WaitingStatusIcon} size={11} />
        Requires approval
      </span>
    );
  }
  if (status === "FAILED") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-bold text-rose-700">
        <HugeiconsIcon icon={FailedStatusIcon} size={11} />
        Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-bold text-slate-700">
      <HugeiconsIcon icon={WaitingStatusIcon} size={11} />
      {status === "CHECKING" ? "Checking..." : "Waiting"}
    </span>
  );
}

interface ChevronIconProps {
  isExpanded: boolean;
  size?: number;
  className?: string;
}

function ChevronIcon({ isExpanded, size = 16, className = "" }: ChevronIconProps) {
  return (
    <HugeiconsIcon
      icon={ArrowDown01Icon}
      size={size}
      className={cn("transition-transform duration-200 motion-reduce:transition-none", isExpanded && "rotate-180", className)}
    />
  );
}

export function ToolCallsSection({
  toolCalls,
  integrations,
  maxIconsToShow = 10,
  defaultExpanded = false,
  className,
  iconSize = 17,
  renderIcon,
  renderContent,
}: ToolCallsSectionProps) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const [expandedCalls, setExpandedCalls] = useState<Set<number>>(new Set());

  const integrationLookup = useMemo(() => {
    if (integrations) return integrations;
    return new Map<string, IntegrationInfo>();
  }, [integrations]);

  const getIconUrl = (call: ToolCallEntry): string | undefined => {
    if (call.icon_url) return call.icon_url;
    return integrationLookup.get(call.tool_category)?.iconUrl;
  };

  const getIntegrationName = (call: ToolCallEntry): string | undefined => {
    if (call.integration_name) return call.integration_name;
    return integrationLookup.get(call.tool_category)?.name;
  };

  const toggleCallExpansion = (index: number) => {
    setExpandedCalls((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  if (toolCalls.length === 0) return null;

  const defaultRenderIcon = (call: ToolCallEntry, size: number) => {
    const icon = getToolCategoryIcon(call.tool_category || "general", { width: size, height: size }, getIconUrl(call));
    return (
      icon || (
        <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-600">
          <HugeiconsIcon icon={ToolsIcon} size={size} />
        </div>
      )
    );
  };

  const iconRenderer = renderIcon || defaultRenderIcon;
  const contentRenderer = renderContent || ((content: unknown) => <CompactMarkdown content={content} />);

  const renderStackedIcons = () => {
    const seenCategories = new Set<string>();
    const uniqueIcons = toolCalls.filter((call) => {
      const category = call.tool_category || "general";
      if (seenCategories.has(category)) return false;
      seenCategories.add(category);
      return true;
    });
    const displayIcons = uniqueIcons.slice(0, maxIconsToShow);

    return (
      <div className="flex min-h-8 items-center -space-x-2">
        {displayIcons.map((call, index) => (
          <div
            key={`${call.tool_name}-${index}`}
            className="relative flex min-w-8 items-center justify-center transition-transform duration-150 group-hover:-translate-y-0.5 motion-reduce:transition-none"
            style={{
              zIndex: Math.max(10, 40 - index * 10),
              transitionDelay: `${index * 45}ms`,
            }}
          >
            {iconRenderer(call, iconSize)}
          </div>
        ))}
        {uniqueIcons.length > maxIconsToShow && (
          <div className="z-0 flex size-7 min-h-7 min-w-7 items-center justify-center rounded-lg border border-[#e2e8f0] bg-[#f8fafc] text-xs font-semibold text-[#64748b]">
            +{uniqueIcons.length - maxIconsToShow}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={cn("w-full max-w-full border-t border-[#E8E6E3] pt-3", className)}>
      <button
        type="button"
        onClick={() => setIsExpanded(!isExpanded)}
        aria-expanded={isExpanded}
        className="group flex min-h-[44px] w-full sm:w-auto cursor-pointer items-center justify-between sm:justify-start gap-3 rounded-lg border-0 bg-transparent px-2 -ml-2 text-left text-[13px] font-medium text-[#64748b] transition-colors hover:bg-black/5 hover:text-[#1A1F2E]"
      >
        <div className="flex items-center gap-3 min-w-0">
          {renderStackedIcons()}
          <span className="truncate">
            Used {toolCalls.length} {toolCalls.length === 1 ? "tool" : "tools"}
          </span>
        </div>
        <ChevronIcon isExpanded={isExpanded} className="shrink-0" />
      </button>

      {isExpanded ? (
        <div className="mt-2 space-y-1.5 rounded-2xl border border-[#E8E6E3] bg-white p-3.5 shadow-xs">
          {toolCalls.map((call, index) => {
            const hasCategoryText =
              call.show_category !== false && call.tool_category && call.tool_category !== "unknown";
            const hasDetails = Boolean(
              (call.inputs && Object.keys(call.inputs).length > 0) || call.output,
            );
            const isCallExpanded = expandedCalls.has(index);

            return (
              <div key={`${call.tool_name}-step-${index}`} className="flex items-stretch gap-2.5">
                <div className="flex flex-col items-center self-stretch">
                  <div className="flex min-h-8 min-w-8 shrink-0 items-center justify-center">
                    {iconRenderer(call, iconSize)}
                  </div>
                  {index < toolCalls.length - 1 && <div className="my-0.5 min-h-3 w-px flex-1 bg-slate-200" />}
                </div>

                <div className="min-w-0 flex-1 pb-2">
                  <button
                    type="button"
                    disabled={!hasDetails}
                    aria-expanded={hasDetails ? isCallExpanded : undefined}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 border-0 bg-transparent p-0 text-left",
                      hasDetails ? "cursor-pointer" : "cursor-default",
                      !hasCategoryText && "pt-1.5",
                    )}
                    onClick={() => hasDetails && toggleCallExpansion(index)}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="m-0 text-[12.5px] font-semibold text-slate-800">
                        {redactSensitiveText(call.message || formatToolName(call.tool_name))}
                      </p>
                      {hasCategoryText && (
                        <p className="m-0 text-[11px] font-medium text-slate-500">
                          {getIntegrationName(call) ||
                            call.tool_category
                              .replace(/_/g, " ")
                              .replace(/\b\w/g, (w) => w.toUpperCase())}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <StatusLabel status={call.status} />
                      {hasDetails && <ChevronIcon isExpanded={isCallExpanded} size={14} className="text-slate-400" />}
                    </div>
                  </button>

                  {isCallExpanded && hasDetails && (
                    <div className="mt-2 space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/90 p-2.5 text-[11.5px]">
                      {call.inputs && Object.keys(call.inputs).length > 0 && (
                        <div className="flex flex-col">
                          <span className="mb-1 text-[10.5px] font-bold uppercase tracking-wide text-slate-500">
                            Checked
                          </span>
                          {contentRenderer(call.inputs)}
                        </div>
                      )}
                      {call.output && (
                        <div className="flex flex-col">
                          <span className="mb-1 text-[10.5px] font-bold uppercase tracking-wide text-slate-500">
                            Result
                          </span>
                          {contentRenderer(call.output)}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export default ToolCallsSection;
