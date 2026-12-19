import React, { useState, useRef } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Loader2,
  Check,
  BrainCircuit,
} from 'lucide-react';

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
  steps?: PlanStep[];
}

export const AgentPlanning: React.FC<AgentPlanningProps> = ({
  title = 'Agent is planning',
  steps = [],
}) => {
  const [isMainExpanded, setIsMainExpanded] = useState(true);

  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>(
    steps.reduce((acc, step) => {
      acc[step.id] = step.defaultExpanded || false;
      return acc;
    }, {} as Record<string, boolean>)
  );

  const mainContentRef = useRef<HTMLDivElement>(null);

  const toggleStep = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedSteps((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const hasActive = steps.some((s) => s.status === 'active');
  const allSuccess = steps.length > 0 && steps.every((s) => s.status === 'success');

  const getStatusColor = (status: PlanStepStatus) => {
    switch (status) {
      case 'success':
        return 'bg-emerald-100 text-emerald-600 ring-emerald-500/20';
      case 'active':
        return 'bg-blue-100 text-blue-600 ring-blue-500/30';
      case 'error':
        return 'bg-rose-100 text-rose-600 ring-rose-500/20';
      case 'pending':
        return 'bg-[#F3F1EF] text-[#64748b] ring-[#E8E6E3]';
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto my-2 font-sans text-[#1A1F2E]">
      <div className="bg-white/95 border border-[#E8E6E3] shadow-sm rounded-xl overflow-hidden transition-all duration-300">
        <div
          onClick={() => setIsMainExpanded(!isMainExpanded)}
          className={`flex items-center justify-between px-4 py-3 cursor-pointer transition-colors select-none ${
            isMainExpanded ? 'bg-[#faf9f7] border-b border-[#E8E6E3]' : 'hover:bg-[#faf9f7]'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-5 h-5">
              {hasActive ? (
                <Loader2 className="w-4 h-4 text-[#0052CC] animate-spin" />
              ) : allSuccess ? (
                <Check className="w-4 h-4 text-emerald-600" />
              ) : (
                <BrainCircuit className="w-4 h-4 text-[#64748b]" />
              )}
            </div>

            <span className="text-[14px] font-semibold text-[#1A1F2E] tracking-tight">
              {title}
            </span>
          </div>

          <div className="flex items-center justify-center w-6 h-6 rounded-md hover:bg-[#F3F1EF] text-[#64748b] transition-colors">
            {isMainExpanded ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </div>
        </div>

        <div
          className={`grid transition-all duration-500 ease-in-out bg-white ${
            isMainExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
          }`}
        >
          <div className="overflow-hidden">
            <div ref={mainContentRef} className="p-4 flex flex-col">
              {steps.map((step, index) => {
                const isStepExpanded = expandedSteps[step.id];
                const isLast = index === steps.length - 1;

                return (
                  <div
                    key={step.id}
                    className={`relative flex gap-3.5 transition-opacity duration-300 ${
                      step.status === 'pending' ? 'opacity-60' : 'opacity-100'
                    }`}
                  >
                    {!isLast && (
                      <div className="absolute left-[11px] top-7 bottom-[-8px] w-[2px] bg-[#E8E6E3] z-0" />
                    )}

                    <div className="relative z-10 flex-none w-6 h-6 mt-0.5">
                      <div
                        className={`flex items-center justify-center w-full h-full rounded-full ring-4 ring-white transition-colors duration-300 ${getStatusColor(
                          step.status
                        )}`}
                      >
                        {step.status === 'success' ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : step.status === 'active' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          step.icon || <div className="w-1.5 h-1.5 rounded-full bg-current" />
                        )}
                      </div>
                    </div>

                    <div className="flex-1 pb-4">
                      <div
                        className={`flex items-center justify-between group rounded-md -mx-2 px-2 py-1 transition-colors ${
                          step.content ? 'cursor-pointer hover:bg-[#faf9f7]' : ''
                        }`}
                        onClick={(e) => step.content && toggleStep(step.id, e)}
                      >
                        <span
                          className={`text-[13.5px] tracking-tight transition-colors duration-200 ${
                            step.status === 'active'
                              ? 'text-[#0052CC] font-semibold'
                              : step.status === 'error'
                                ? 'text-rose-600 font-semibold'
                                : 'text-[#1A1F2E] font-medium'
                          }`}
                        >
                          {step.title}
                        </span>

                        <div className="flex items-center gap-3">
                          {step.duration ? (
                            <span className="text-[11px] font-mono text-[#64748b] tabular-nums">
                              {step.duration}
                            </span>
                          ) : null}
                          {step.content ? (
                            <div className="text-[#94a3b8] group-hover:text-[#64748b] transition-colors">
                              {isStepExpanded ? (
                                <ChevronDown className="w-4 h-4" />
                              ) : (
                                <ChevronRight className="w-4 h-4" />
                              )}
                            </div>
                          ) : null}
                        </div>
                      </div>

                      {step.content ? (
                        <div
                          className={`grid transition-all duration-300 ease-in-out ${
                            isStepExpanded ? 'grid-rows-[1fr] mt-1.5 opacity-100' : 'grid-rows-[0fr] mt-0 opacity-0'
                          }`}
                        >
                          <div className="overflow-hidden">
                            <div className="pt-1 pb-1">{step.content}</div>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AgentPlanning;
