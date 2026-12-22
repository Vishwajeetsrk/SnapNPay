import { useEffect, useRef, useState } from 'react';
import { GuardiansUmbrellaSvg } from './BrandMark';
import { LoadingProgress } from './LoadingProgress';
import {
  clampLoadingProgress,
  STAGE_LABELS,
  STAGE_SUBTITLES,
  type LoadingStage,
} from '../utils/loadingProgress';

interface LoadingScreenProps {
  stage: LoadingStage;
  targetProgress: number;
  subtitle?: string;
  errorMessage?: string;
  errorCode?: string;
  onRetry?: () => void;
  onSignOut?: () => void;
}

export function LoadingScreen({
  stage,
  targetProgress,
  subtitle,
  errorMessage,
  errorCode,
  onRetry,
  onSignOut,
}: LoadingScreenProps) {
  const [displayProgress, setDisplayProgress] = useState(() => clampLoadingProgress(targetProgress));
  const [elapsedSec, setElapsedSec] = useState(0);
  const currentRef = useRef(displayProgress);

  useEffect(() => {
    if (stage === 'ERROR') return;
    const target = clampLoadingProgress(targetProgress);
    let rafId = 0;

    const step = () => {
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const cur = currentRef.current;
      if (reduced || target < cur) {
        currentRef.current = target;
        setDisplayProgress(target);
        return;
      }
      if (cur < target) {
        const delta = Math.max(0.35, (target - cur) * 0.14);
        const next = Math.min(target, cur + delta);
        currentRef.current = next;
        setDisplayProgress(Math.round(next));
        if (next < target) {
          rafId = requestAnimationFrame(step);
        }
      } else if (target === 100 && cur !== 100) {
        currentRef.current = 100;
        setDisplayProgress(100);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [targetProgress, stage]);

  useEffect(() => {
    if (stage === 'READY' || stage === 'ERROR') {
      setElapsedSec(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [stage]);

  const isError = stage === 'ERROR';
  const label = STAGE_LABELS[stage] || 'LOADING...';
  const resolvedSubtitle = subtitle || STAGE_SUBTITLES[stage];

  return (
    <div className={`snp-loader-viewport ${stage === 'READY' ? 'snp-loader-ready' : ''}`}>
      <div className="snp-loader-center">
        <div className={`snp-loader-logo ${!isError ? 'snp-loader-logo-float' : ''}`}>
          <GuardiansUmbrellaSvg size={86} />
        </div>

        {isError ? (
          <div className="snp-loader-error-box">
            <div className="snp-loader-status-label" style={{ color: '#142847', marginBottom: 8 }}>
              Unable to load
            </div>
            <p className="snp-loader-error-msg">
              {errorMessage || 'SnapNPay could not finish connecting to the workspace.'}
            </p>
            {errorCode ? <div className="snp-loader-error-ref">Ref: {errorCode}</div> : null}
            <div className="snp-loader-error-actions">
              {onRetry ? (
                <button type="button" className="btn btn-primary" onClick={onRetry}>
                  Try Again
                </button>
              ) : null}
              {onSignOut ? (
                <button type="button" className="btn btn-secondary" onClick={onSignOut}>
                  Sign Out
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <LoadingProgress
            progress={displayProgress}
            label={label}
            subtitle={resolvedSubtitle}
            isSlow={elapsedSec >= 6}
          />
        )}
      </div>
    </div>
  );
}
