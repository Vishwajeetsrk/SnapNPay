import { useEffect, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';

export interface SuccessPopupPayload {
  title: string;
  message?: string;
  linkUrl?: string;
  linkLabel?: string;
  durationMs?: number;
}

const EVENT_NAME = 'snapnpay:success-popup';

export function showSuccessPopup(payload: SuccessPopupPayload) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<SuccessPopupPayload>(EVENT_NAME, { detail: payload }));
}

export function SuccessPopupHost() {
  const [item, setItem] = useState<(SuccessPopupPayload & { id: number }) | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    const onEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<SuccessPopupPayload>).detail;
      if (!detail || !detail.title) return;
      const id = Date.now();
      setItem({ ...detail, id });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setItem((cur) => (cur?.id === id ? null : cur));
      }, detail.durationMs ?? 3800);
    };
    window.addEventListener(EVENT_NAME, onEvent);
    return () => {
      window.removeEventListener(EVENT_NAME, onEvent);
      window.clearTimeout(timer);
    };
  }, []);

  if (!item) return null;

  const duration = item.durationMs ?? 3800;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-4 right-4 left-4 sm:left-auto z-[9999] flex justify-center sm:justify-end pointer-events-none"
    >
      <style>{`
        @keyframes snpPopIn {
          0% { opacity: 0; transform: translateY(-14px) scale(0.94); }
          65% { opacity: 1; transform: translateY(2px) scale(1.015); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes snpCheckDraw {
          0% { stroke-dashoffset: 28; }
          100% { stroke-dashoffset: 0; }
        }
        @keyframes snpRingPulse {
          0% { transform: scale(0.8); opacity: 0.7; }
          100% { transform: scale(1.35); opacity: 0; }
        }
        @keyframes snpProgressShrink {
          0% { transform: scaleX(1); }
          100% { transform: scaleX(0); }
        }
        .snp-success-card {
          animation: snpPopIn 320ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        .snp-success-check {
          stroke-dasharray: 28;
          stroke-dashoffset: 28;
          animation: snpCheckDraw 420ms cubic-bezier(0.22, 1, 0.36, 1) 90ms forwards;
        }
        .snp-success-ring {
          animation: snpRingPulse 750ms ease-out 60ms forwards;
        }
        .snp-success-bar {
          transform-origin: left center;
          animation: snpProgressShrink ${duration}ms linear forwards;
        }
        @media (prefers-reduced-motion: reduce) {
          .snp-success-card, .snp-success-check, .snp-success-ring, .snp-success-bar {
            animation: none !important;
            stroke-dashoffset: 0 !important;
          }
        }
      `}</style>
      <div
        key={item.id}
        className="snp-success-card pointer-events-auto relative w-full max-w-[380px] overflow-hidden rounded-2xl border border-[#86EFAC] bg-white shadow-[0_14px_38px_-10px_rgba(22,101,52,0.22)]"
      >
        <div className="flex items-start gap-3 p-4">
          <div className="relative mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#DCFCE7] text-[#16A34A]">
            <span className="snp-success-ring absolute inset-0 rounded-full border-2 border-[#4ADE80]" />
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                className="snp-success-check"
                d="M5 13l4 4L19 7"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-[#142847]">{item.title}</div>
            {item.message ? (
              <div className="mt-0.5 text-xs leading-relaxed text-[#475569]">{item.message}</div>
            ) : null}
            {item.linkUrl ? (
              <a
                href={item.linkUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#166534] underline underline-offset-2 hover:text-[#14532D]"
              >
                <ExternalLink size={12} />
                {item.linkLabel || 'View in Workspace'}
              </a>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setItem(null)}
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#142847]"
          >
            <X size={15} />
          </button>
        </div>
        <div className="snp-success-bar h-1 w-full bg-[#16A34A]" />
      </div>
    </div>
  );
}
