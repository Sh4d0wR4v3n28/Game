import type { FallReason, RunRecord, StoredProgress } from './types';

const STORAGE_KEY = 'skyline_rush_progress_v1';

const DEFAULT_PROGRESS: StoredProgress = {
  bestScore: 0,
  bestHeight: 0,
  bestCoins: 0,
  bestSpeed: 0,
  totalRuns: 0,
  soundEnabled: true,
  recentRuns: [],
};

export function loadProgress(): StoredProgress {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROGRESS, recentRuns: [] };
    const parsed = JSON.parse(raw) as Partial<StoredProgress>;
    return {
      bestScore: typeof parsed.bestScore === 'number' ? parsed.bestScore : 0,
      bestHeight: typeof parsed.bestHeight === 'number' ? parsed.bestHeight : 0,
      bestCoins: typeof parsed.bestCoins === 'number' ? parsed.bestCoins : 0,
      bestSpeed: typeof parsed.bestSpeed === 'number' ? parsed.bestSpeed : 0,
      totalRuns: typeof parsed.totalRuns === 'number' ? parsed.totalRuns : 0,
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
      recentRuns: Array.isArray(parsed.recentRuns) ? parsed.recentRuns.slice(0, 5) : [],
    };
  } catch {
    return { ...DEFAULT_PROGRESS, recentRuns: [] };
  }
}

export function saveProgress(progress: StoredProgress): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function recordFinishedRun(
  current: StoredProgress,
  stats: {
    score: number;
    height: number;
    coins: number;
    maxSpeed: number;
    reason: FallReason;
  },
): { updated: StoredProgress; isNewBest: boolean } {
  const isNewBest = stats.score > current.bestScore && stats.score > 0;
  const run: RunRecord = {
    id: `${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    score: Math.round(stats.score),
    height: Math.round(stats.height),
    coins: Math.round(stats.coins),
    maxSpeed: Math.round(stats.maxSpeed),
    reason: stats.reason,
    date: Date.now(),
  };

  const recentRuns = [run, ...current.recentRuns]
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  const updated: StoredProgress = {
    bestScore: Math.max(current.bestScore, run.score),
    bestHeight: Math.max(current.bestHeight, run.height),
    bestCoins: Math.max(current.bestCoins, run.coins),
    bestSpeed: Math.max(current.bestSpeed, run.maxSpeed),
    totalRuns: current.totalRuns + 1,
    soundEnabled: current.soundEnabled,
    recentRuns,
  };

  saveProgress(updated);
  return { updated, isNewBest };
}
