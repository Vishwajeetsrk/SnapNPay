import {
  classifyLoadingError,
  clampLoadingProgress,
  LOADING_STAGE_ORDER,
  STAGE_PROGRESS_MAP,
  STAGE_SUBTITLES,
  type LoadingErrorCategory,
  type LoadingStage,
  type LoadingStageState,
} from '../utils/loadingProgress';

export interface LoadingSnapshot {
  stage: LoadingStage;
  progress: number;
  subtitle: string;
  stages: Record<LoadingStage, LoadingStageState>;
  startupMode: 'cold' | 'cached';
  startedAt: number;
  completedAt?: number;
  totalDurationMs?: number;
  errorCategory?: LoadingErrorCategory;
  errorCode?: string;
  errorMessage?: string;
}

type Listener = (snapshot: LoadingSnapshot) => void;

function buildInitialStages(): Record<LoadingStage, LoadingStageState> {
  const map = {} as Record<LoadingStage, LoadingStageState>;
  for (const id of [...LOADING_STAGE_ORDER, 'ERROR' as LoadingStage]) {
    map[id] = {
      id,
      label: STAGE_SUBTITLES[id],
      started: false,
      completed: false,
      progress: STAGE_PROGRESS_MAP[id],
    };
  }
  return map;
}

export class LoadingManager {
  private snapshot: LoadingSnapshot;
  private listeners = new Set<Listener>();

  constructor(startupMode: 'cold' | 'cached' = 'cold') {
    this.snapshot = this.createInitialSnapshot(startupMode);
  }

  private createInitialSnapshot(startupMode: 'cold' | 'cached'): LoadingSnapshot {
    const now = Date.now();
    const stages = buildInitialStages();
    stages.INITIALIZING.started = true;
    stages.INITIALIZING.startedAt = now;
    return {
      stage: 'INITIALIZING',
      progress: 1,
      subtitle: STAGE_SUBTITLES.INITIALIZING,
      stages,
      startupMode,
      startedAt: now,
    };
  }

  getState(): LoadingSnapshot {
    return this.snapshot;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }

  reset(startupMode: 'cold' | 'cached' = 'cold') {
    this.snapshot = this.createInitialSnapshot(startupMode);
    this.emit();
  }

  startStage(stage: LoadingStage, customSubtitle?: string) {
    if (this.snapshot.stage === 'ERROR') return;
    const now = Date.now();
    const prevStage = this.snapshot.stages[stage];
    const nextProgress = Math.max(this.snapshot.progress, clampLoadingProgress(STAGE_PROGRESS_MAP[stage] - 2));
    this.snapshot = {
      ...this.snapshot,
      stage,
      progress: stage === 'READY' ? 100 : nextProgress,
      subtitle: customSubtitle || STAGE_SUBTITLES[stage],
      stages: {
        ...this.snapshot.stages,
        [stage]: {
          ...prevStage,
          started: true,
          startedAt: prevStage.startedAt ?? now,
        },
      },
    };
    this.emit();
  }

  completeStage(stage: LoadingStage, customSubtitle?: string) {
    if (this.snapshot.stage === 'ERROR' && stage !== 'READY') return;
    const now = Date.now();
    const prevStage = this.snapshot.stages[stage];
    const stageTarget = clampLoadingProgress(STAGE_PROGRESS_MAP[stage]);
    const nextProgress = stage === 'READY' ? 100 : Math.max(this.snapshot.progress, stageTarget);
    const completedAt = stage === 'READY' ? now : this.snapshot.completedAt;
    const totalDurationMs = stage === 'READY' ? now - this.snapshot.startedAt : this.snapshot.totalDurationMs;

    this.snapshot = {
      ...this.snapshot,
      stage,
      progress: nextProgress,
      subtitle: customSubtitle || STAGE_SUBTITLES[stage],
      completedAt,
      totalDurationMs,
      stages: {
        ...this.snapshot.stages,
        [stage]: {
          ...prevStage,
          started: true,
          completed: true,
          startedAt: prevStage.startedAt ?? now,
          completedAt: now,
        },
      },
    };
    this.emit();
  }

  failStage(stage: LoadingStage, err: unknown, isOffline = false) {
    const info = classifyLoadingError(err, isOffline);
    const now = Date.now();
    const prevStage = this.snapshot.stages[stage];
    this.snapshot = {
      ...this.snapshot,
      stage: 'ERROR',
      subtitle: info.message,
      errorCategory: info.category,
      errorCode: info.code,
      errorMessage: info.message,
      stages: {
        ...this.snapshot.stages,
        [stage]: {
          ...prevStage,
          started: true,
          completed: false,
          completedAt: now,
          error: info.message,
        },
      },
    };
    this.emit();
  }
}

/** Runs async upload tasks with a strict concurrency cap (default 2). */
export async function runWithConcurrency<T>(
  tasks: Array<() => Promise<T>>,
  concurrency = 2
): Promise<T[]> {
  if (!tasks.length) return [];
  const cap = Math.max(1, Math.min(tasks.length, Math.floor(concurrency)));
  const results = new Array<T>(tasks.length);
  let nextIdx = 0;

  async function worker() {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= tasks.length) return;
      results[idx] = await tasks[idx]();
    }
  }

  await Promise.all(Array.from({ length: cap }, () => worker()));
  return results;
}
