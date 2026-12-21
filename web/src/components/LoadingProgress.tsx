import { clampLoadingProgress } from '../utils/loadingProgress';

interface LoadingProgressProps {
  progress: number;
  label?: string;
  subtitle?: string;
  isSlow?: boolean;
}

export function LoadingProgress({
  progress,
  label = 'LOADING...',
  subtitle,
  isSlow = false,
}: LoadingProgressProps) {
  const safeProgress = clampLoadingProgress(progress);

  return (
    <div className="snp-loader-progress-wrap">
      <div className="snp-loader-status-label">{label}</div>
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
        <span className="snp-loader-subtitle">{isSlow && subtitle ? subtitle : ''}</span>
        <span className="snp-loader-pct">{safeProgress}%</span>
      </div>
    </div>
  );
}
