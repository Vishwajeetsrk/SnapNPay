import { useMemo, useState } from 'react';
import {
  Check,
  ChevronsUpDown,
  Eye,
  Lock,
  Search,
  Sparkles,
} from 'lucide-react';
import { Popover, Tooltip } from 'radix-ui';
import { cn } from '@/lib/utils';

export type ModelPickerProvider = 'CLAUDE' | 'GEMINI' | 'OPENAI' | 'OPENROUTER';

export interface ModelPickerModel {
  id: string;
  label: string;
  provider: ModelPickerProvider;
  providerLabel: string;
  connected: boolean;
  supportsVision?: boolean;
  recommended?: boolean;
  tier?: string;
}

export interface ModelPickerProps {
  models: ModelPickerModel[];
  selectedModelId: string;
  onSelect: (model: ModelPickerModel) => void;
  onManageProviders?: () => void;
  className?: string;
}

export function ModelPicker({
  models,
  selectedModelId,
  onSelect,
  onManageProviders,
  className,
}: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const selected = useMemo(
    () => models.find((m) => m.id === selectedModelId) || models.find((m) => m.connected) || models[0],
    [models, selectedModelId]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) =>
        m.label.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.providerLabel.toLowerCase().includes(q)
    );
  }, [models, search]);

  const connectedModels = useMemo(() => filtered.filter((m) => m.connected), [filtered]);
  const disconnectedModels = useMemo(() => filtered.filter((m) => !m.connected), [filtered]);

  return (
    <Tooltip.Provider delayDuration={180}>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            className={cn(
              'inline-flex items-center justify-between gap-2 rounded-xl border border-[#E8E6E3] bg-white px-3 py-1.5 text-xs font-semibold text-[#1A1F2E] shadow-xs hover:bg-[#faf9f7] cursor-pointer max-w-full min-w-0',
              className
            )}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <span
                className={cn(
                  'h-2 w-2 rounded-full shrink-0',
                  selected?.connected ? 'bg-[#2D7F4A]' : 'bg-amber-400'
                )}
              />
              <span className="truncate">{selected ? selected.label : 'Select AI Model'}</span>
            </span>
            <span className="inline-flex items-center gap-1 shrink-0 text-[10.5px] font-semibold text-[#64748b]">
              {selected?.connected ? 'Connected' : 'Not connected'}
              <ChevronsUpDown className="w-3.5 h-3.5 opacity-70" />
            </span>
          </button>
        </Popover.Trigger>

        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={6}
            className="z-50 w-[min(340px,calc(100vw-2rem))] rounded-2xl border border-[#E8E6E3] bg-white p-2.5 shadow-[0_18px_45px_rgba(26,31,46,0.16)]"
          >
            <div className="flex items-center justify-between gap-2 px-1 pb-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#1A1F2E]">
                <Sparkles className="w-3.5 h-3.5 text-[#0052CC]" />
                Models ({connectedModels.length} connected)
              </span>
              {onManageProviders ? (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onManageProviders();
                  }}
                  className="text-[11px] font-semibold text-[#0052CC] hover:underline bg-transparent border-0 cursor-pointer"
                >
                  Configure Keys
                </button>
              ) : null}
            </div>

            <div className="relative mb-2">
              <Search className="w-3.5 h-3.5 text-[#94a3b8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by model or provider…"
                className="w-full rounded-xl border border-[#E8E6E3] bg-[#faf9f7] py-1.5 pl-8 pr-3 text-xs text-[#1A1F2E] placeholder:text-[#94a3b8] focus:border-[#0052CC]/50 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="max-h-[250px] overflow-y-auto space-y-1 pr-0.5">
              {connectedModels.map((model) => {
                const isSelected = selected?.id === model.id;
                return (
                  <button
                    key={`${model.provider}-${model.id}`}
                    type="button"
                    onClick={() => {
                      onSelect(model);
                      setOpen(false);
                    }}
                    className={cn(
                      'w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs border-0 cursor-pointer transition-colors',
                      isSelected
                        ? 'bg-[#f0f5ff] text-[#0052CC] font-semibold'
                        : 'bg-transparent hover:bg-[#F3F1EF] text-[#1A1F2E]'
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-semibold">{model.label}</span>
                        {model.supportsVision ? (
                          <Tooltip.Root>
                            <Tooltip.Trigger asChild>
                              <Eye className="w-3 h-3 text-[#0052CC] shrink-0" />
                            </Tooltip.Trigger>
                            <Tooltip.Content className="rounded-md bg-[#1A1F2E] px-2 py-1 text-[10px] text-white">
                              Supports receipt image inspection
                            </Tooltip.Content>
                          </Tooltip.Root>
                        ) : null}
                      </div>
                      <div className="text-[10.5px] text-[#2D7F4A] font-medium">
                        {model.providerLabel} • Connected
                      </div>
                    </div>
                    {isSelected ? <Check className="w-3.5 h-3.5 text-[#0052CC] shrink-0" /> : null}
                  </button>
                );
              })}

              {disconnectedModels.length > 0 ? (
                <div className="pt-1.5 mt-1 border-t border-[#E8E6E3] space-y-0.5">
                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[#94a3b8]">
                    Not Connected (Add Key in Providers)
                  </div>
                  {disconnectedModels.map((model) => (
                    <div
                      key={`${model.provider}-${model.id}`}
                      className="w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs text-[#94a3b8]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{model.label}</div>
                        <div className="text-[10px]">
                          {model.providerLabel} • Not connected
                        </div>
                      </div>
                      <Lock className="w-3 h-3 shrink-0 opacity-70" />
                    </div>
                  ))}
                </div>
              ) : null}

              {filtered.length === 0 ? (
                <div className="py-4 text-center text-xs text-[#64748b]">No matching models</div>
              ) : null}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </Tooltip.Provider>
  );
}
