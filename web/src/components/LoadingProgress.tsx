import { clampLoadingProgress } from '../utils/loadingProgress';

interface LoadingProgressProps {
  progress: number;
  label?: string;
  subtitle?: string;
  isSlow?: boolean;
  compact?: boolean;
}

export function LoadingProgress({
  progress,
  label = 'LOADING...',
  subtitle,
  isSlow = false,
  compact = false,
}: LoadingProgressProps) {
  const safeProgress = clampLoadingProgress(progress);

  return (
    <div className="snp-loader-progress-wrap" style={compact ? { width: '100%' } : undefined}>
      {label ? (
        <div
          className="snp-loader-status-label"
          style={compact ? { fontSize: 11.5, letterSpacing: '0.12em', marginBottom: 8, textAlign: 'left' } : undefined}
        >
          {label}
        </div>
      ) : null}
      <div
        className="snp-loader-track"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={100}
        aria-valuenow={safeProgress}
        aria-label={subtitle || label}
      >
        <div
          className={`snp-loader-fill ${safeProgress < 100 ? 'snp-loader-fill-active' : ''}`}
          style={{ width: `${safeProgress}%` }}
        />
      </div>
      <div className="snp-loader-meta-row">
        <span className="snp-loader-subtitle">{(isSlow || compact) && subtitle ? subtitle : ''}</span>
        <span className="snp-loader-pct">{safeProgress}%</span>
      </div>
    </div>
  );
}
