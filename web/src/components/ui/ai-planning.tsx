import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Loader2,
  Search,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type PlanStepStatus = 'pending' | 'active' | 'success' | 'error';

export interface PlanStep {
  id: string;
  title: string;
  content?: React.ReactNode;
  status: PlanStepStatus;
  icon?: React.ReactNode;
  duration?: string;
  defaultExpanded?: boolean;
}

export interface AgentPlanningProps {
  title?: string;
  steps: PlanStep[];
  className?: string;
}

export function AgentPlanning({
  title = 'Execution Plan',
  steps,
  className,
}: AgentPlanningProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    steps.forEach((step) => {
      if (step.defaultExpanded) {
        initial[step.id] = true;
      }
    });
    return initial;
  });

  const toggleStep = (id: string) => {
    setExpandedSteps((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const completedCount = steps.filter((s) => s.status === 'success').length;
  const activeStep = steps.find((s) => s.status === 'active');

  return (
    <div
      ref={containerRef}
      className={cn(
        'w-full rounded-xl border border-[#E8E6E3] bg-white/95 shadow-xs overflow-hidden text-sm',
        className
      )}
    >
      <div className="px-4 py-3 border-b border-[#E8E6E3] bg-[#faf9f7] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1.5 rounded-lg bg-[#f0f5ff] text-[#0052CC] border border-[#d6e4ff]">
            <BrainCircuit className="w-4 h-4" />
          </div>
          <span className="font-semibold text-[13px] tracking-tight text-[#1A1F2E] truncate">
            {title}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeStep ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#f0f5ff] text-[#0052CC] border border-[#d6e4ff]">
              <Loader2 className="w-3 h-3 animate-spin" />
              Running
            </span>
          ) : completedCount === steps.length && steps.length > 0 ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#f0f7f2] text-[#2D7F4A] border border-[#cce5d4]">
              <Check className="w-3 h-3" />
              Complete
            </span>
          ) : null}
          <span className="text-[11px] font-mono text-[#64748b] tabular-nums">
            {completedCount}/{steps.length}
          </span>
        </div>
      </div>

      <div className="p-3 divide-y divide-[#F3F1EF]">
        {steps.map((step, index) => {
          const isExpanded = !!expandedSteps[step.id];
          const isActive = step.status === 'active';
          const isSuccess = step.status === 'success';
          const isError = step.status === 'error';

          return (
            <div key={step.id} className="relative py-2 first:pt-0 last:pb-0">
              {index < steps.length - 1 && (
                <div
                  className={cn(
                    'absolute left-[13px] top-[28px] bottom-0 w-px',
                    isSuccess ? 'bg-[#2D7F4A]/35' : 'bg-[#E8E6E3]'
                  )}
                />
              )}

              <div className="group relative flex items-start gap-2.5">
                <div
                  className={cn(
                    'relative z-10 w-7 h-7 rounded-full flex items-center justify-center shrink-0 border transition-colors mt-0.5',
                    isActive && 'bg-[#f0f5ff] border-[#0052CC] text-[#0052CC]',
                    isSuccess && 'bg-[#f0f7f2] border-[#2D7F4A]/40 text-[#2D7F4A]',
                    isError && 'bg-rose-50 border-rose-300 text-rose-600',
                    step.status === 'pending' && 'bg-[#faf9f7] border-[#E8E6E3] text-[#94a3b8]'
                  )}
                >
                  {isActive ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : isSuccess ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : isError ? (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  ) : (
                    step.icon || <Search className="w-3.5 h-3.5" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => step.content && toggleStep(step.id)}
                    disabled={!step.content}
                    className={cn(
                      'w-full flex items-center justify-between gap-2 text-left py-1 rounded-md border-0 bg-transparent',
                      step.content ? 'cursor-pointer hover:bg-[#faf9f7] px-1 -mx-1' : 'cursor-default'
                    )}
                  >
                    <span
                      className={cn(
                        'font-medium text-[13px] truncate',
                        isActive ? 'text-[#0052CC] font-semibold' : isError ? 'text-rose-700' : 'text-[#1A1F2E]'
                      )}
                    >
                      {step.title}
                    </span>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {step.duration ? (
                        <span className="text-[11px] font-mono text-[#64748b] tabular-nums">
                          {step.duration}
                        </span>
                      ) : null}
                      {step.content ? (
                        isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5 text-[#64748b]" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 text-[#64748b]" />
                        )
                      ) : null}
                    </div>
                  </button>

                  {isExpanded && step.content ? (
                    <div className="mt-1.5 pl-2 border-l-2 border-[#E8E6E3] text-xs text-[#64748b]">
                      {step.content}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {steps.length > 0 && (
        <div className="px-4 py-2 border-t border-[#E8E6E3] bg-[#faf9f7]/80 flex items-center justify-between text-[11px] text-[#64748b]">
          <span className="inline-flex items-center gap-1.5">
            <FileText className="w-3 h-3" /> Live workspace execution trace
          </span>
          <span>SnapNPay AI Ops</span>
        </div>
      )}
    </div>
  );
}
