import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Pause,
  Play,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SkylineRushEngine } from './game/engine';
import { GAME_CONSTANTS, getFallReasonLabel, type HudSnapshot } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  phase: 'menu',
  score: 0,
  height: 0,
  coins: 0,
  combo: 0,
  speedKmh: Math.round(GAME_CONSTANTS.BASE_SPEED * 2.4),
  platformWidth: GAME_CONSTANTS.START_WIDTH,
  startWidth: GAME_CONSTANTS.START_WIDTH,
  minWidth: GAME_CONSTANTS.MIN_WIDTH,
  tierName: 'Docking Bay',
  tierColor: '#38bdf8',
  edgeDanger: 0,
  bestScore: 0,
  bestHeight: 0,
  beatRecord: false,
  recordFlash: 0,
  fallReason: null,
  isNewBest: false,
  soundEnabled: true,
  recentRuns: [],
  totalRuns: 0,
  webglError: false,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SkylineRushEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [showRecordBanner, setShowRecordBanner] = useState(false);

  // Touch / mouse drag, tap-hold side steering, and swipe tracking
  const dragRef = useRef<{
    active: boolean;
    id: number;
    startX: number;
    startY: number;
    lastX: number;
    hasDragged: boolean;
    swipedVertical: boolean;
  }>({
    active: false,
    id: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    hasDragged: false,
    swipedVertical: false,
  });

  // Track active pointer on Left/Right buttons so multi-touch & slight slide stay locked
  const activeMoveBtnRef = useRef<{ id: number; dir: -1 | 1 } | null>(null);
  const lastTapTimeRef = useRef<number>(0);
  const singleTapTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    const engine = new SkylineRushEngine(container, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;
    return () => {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!hud.recordFlash) return;
    setShowRecordBanner(true);
    const timer = window.setTimeout(() => setShowRecordBanner(false), 1800);
    return () => window.clearTimeout(timer);
  }, [hud.recordFlash]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (hud.phase !== 'playing') return;
    if ((e.target as HTMLElement).closest('button')) return;

    const now = performance.now();
    // Fire double-tap jump immediately on second finger-down for instant reaction
    if (singleTapTimerRef.current !== null && now - lastTapTimeRef.current <= 280) {
      window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
      lastTapTimeRef.current = 0;
      dragRef.current.active = false;
      dragRef.current.id = -1;
      engineRef.current?.requestJump();
      return;
    }

    dragRef.current = {
      active: true,
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      hasDragged: false,
      swipedVertical: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.id !== e.pointerId || hud.phase !== 'playing') return;

    const totalDx = e.clientX - d.startX;
    if (!d.hasDragged && Math.abs(totalDx) > 24) {
      d.hasDragged = true;
      engineRef.current?.shiftLane(totalDx < 0 ? -1 : 1);
    }

    if (!d.swipedVertical) {
      const totalDy = e.clientY - d.startY;
      if (totalDy < -16) {
        d.swipedVertical = true;
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastTapTimeRef.current = 0;
        engineRef.current?.requestJump();
      } else if (totalDy > 34) {
        d.swipedVertical = true;
        engineRef.current?.requestFastFall();
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (d.id === e.pointerId) {
      if (!d.hasDragged && !d.swipedVertical && hud.phase === 'playing') {
        lastTapTimeRef.current = performance.now();
        const dir: -1 | 1 = e.clientX < window.innerWidth * 0.5 ? -1 : 1;
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
        }
        singleTapTimerRef.current = window.setTimeout(() => {
          singleTapTimerRef.current = null;
          lastTapTimeRef.current = 0;
          engineRef.current?.shiftLane(dir);
        }, 210);
      }
      d.active = false;
      d.id = -1;
      d.hasDragged = false;
    }
  };

  const beginMoveBtn = (dir: -1 | 1) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    activeMoveBtnRef.current = { id: e.pointerId, dir };
    engineRef.current?.shiftLane(dir);
  };

  const endMoveBtn = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (activeMoveBtnRef.current?.id === e.pointerId) {
      activeMoveBtnRef.current = null;
    }
  };

  const widthPct = Math.max(
    12,
    Math.min(100, ((hud.platformWidth - hud.minWidth) / (hud.startWidth - hud.minWidth)) * 100),
  );

  const leftDangerOpacity = hud.phase === 'playing' && hud.edgeDanger < -0.25 ? Math.min(0.6, (-hud.edgeDanger - 0.25) * 0.85) : 0;
  const rightDangerOpacity = hud.phase === 'playing' && hud.edgeDanger > 0.25 ? Math.min(0.6, (hud.edgeDanger - 0.25) * 0.85) : 0;

  return (
    <div
      className="relative h-[100dvh] w-screen overflow-hidden select-none touch-none bg-[#091633]"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* Subtle WebGL unavailable fallback */}
      {hud.webglError && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#1e2d44] p-6 text-center">
          <div className="max-w-sm rounded-2xl bg-slate-900/95 p-6 text-white shadow-2xl border border-white/10">
            <h1 className="font-display text-2xl font-extrabold tracking-tight">Skyline Rush</h1>
            <p className="mt-2 text-sm text-slate-300">
              3D graphics are unavailable in this browser view. Try enabling hardware acceleration or opening on a newer device.
            </p>
          </div>
        </div>
      )}

      {/* Edge slip directional warning glow */}
      {leftDangerOpacity > 0 && (
        <div
          className="pointer-events-none absolute inset-y-0 left-0 z-10 w-24 transition-opacity duration-75"
          style={{
            opacity: leftDangerOpacity,
            background: 'linear-gradient(to right, rgba(239,68,68,0.75), rgba(239,68,68,0))',
          }}
        />
      )}
      {rightDangerOpacity > 0 && (
        <div
          className="pointer-events-none absolute inset-y-0 right-0 z-10 w-24 transition-opacity duration-75"
          style={{
            opacity: rightDangerOpacity,
            background: 'linear-gradient(to left, rgba(239,68,68,0.75), rgba(239,68,68,0))',
          }}
        />
      )}

      {/* Persistent quiet utility buttons (top-right) */}
      <div className="pointer-events-none absolute right-4 top-4 z-30 flex items-center gap-2 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)]">
        <button
          type="button"
          onClick={() => engineRef.current?.toggleSound()}
          aria-label={hud.soundEnabled ? 'Mute sound' : 'Unmute sound'}
          className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-xl bg-slate-950/65 text-white border border-white/15 transition-transform active:scale-95 hover:bg-slate-900/85 focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          {hud.soundEnabled ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5 text-slate-300" />}
        </button>
        {(hud.phase === 'playing' || hud.phase === 'paused') && (
          <button
            type="button"
            onClick={() => engineRef.current?.togglePause()}
            aria-label={hud.phase === 'paused' ? 'Resume game' : 'Pause game'}
            className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-xl bg-slate-950/65 text-white border border-white/15 transition-transform active:scale-95 hover:bg-slate-900/85 focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            {hud.phase === 'paused' ? <Play className="h-5 w-5 fill-current" /> : <Pause className="h-5 w-5" />}
          </button>
        )}
      </div>

      {/* Live Gameplay HUD */}
      {(hud.phase === 'playing' || hud.phase === 'falling' || hud.phase === 'paused') && (
        <>
          <div className="pointer-events-none absolute left-4 top-4 z-20 pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)]">
            <div className="hud-text-shadow font-display text-4xl font-extrabold leading-none tracking-tight text-white tabular-nums sm:text-5xl">
              {hud.score.toLocaleString()}
            </div>
            <div className="hud-text-shadow mt-1.5 flex flex-wrap items-center gap-x-2 text-xs font-semibold text-amber-50/95 tabular-nums sm:text-sm">
              <span>{hud.height}m</span>
              <span aria-hidden="true" className="opacity-60">·</span>
              <span>{hud.speedKmh} km/h</span>
              <span aria-hidden="true" className="opacity-60">·</span>
              <span className="text-amber-300">{hud.coins} coins</span>
              {hud.combo >= 2 && (
                <>
                  <span aria-hidden="true" className="opacity-60">·</span>
                  <span className="text-yellow-300 font-bold">x{Math.min(hud.combo, 10)}</span>
                </>
              )}
            </div>
            {hud.bestScore > 0 && (
              <div className="hud-text-shadow mt-1 text-xs font-medium text-white/80 tabular-nums">
                Best {hud.bestScore.toLocaleString()}
              </div>
            )}
          </div>

          {/* Center-top Deck Width shrink gauge */}
          <div className="pointer-events-none absolute left-1/2 top-4 z-20 hidden -translate-x-1/2 flex-col items-center pt-[env(safe-area-inset-top)] sm:flex">
            <div className="hud-text-shadow flex items-center gap-2 text-xs font-semibold text-white/95">
              <span>{hud.tierName}</span>
              <span aria-hidden="true" className="opacity-60">·</span>
              <span className="tabular-nums">{hud.platformWidth.toFixed(1)}m wide</span>
            </div>
            <div className="mt-1.5 h-2 w-40 overflow-hidden rounded-full bg-slate-950/55 border border-white/15">
              <div
                className="h-full rounded-full transition-all duration-150"
                style={{
                  width: `${widthPct}%`,
                  marginLeft: `${(100 - widthPct) * 0.5}%`,
                  backgroundColor: hud.tierColor,
                }}
              />
            </div>
          </div>

          {/* Personal Best breakthrough callout */}
          {showRecordBanner && (
            <div className="pointer-events-none absolute left-1/2 top-24 z-30 -translate-x-1/2">
              <div className="flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2 font-display text-lg font-extrabold tracking-tight text-slate-950 shadow-xl">
                <Trophy className="h-5 w-5" />
                <span>New Height Record</span>
              </div>
            </div>
          )}

          {/* Subtle mobile width meter along bottom center */}
          <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center pb-[env(safe-area-inset-bottom)] sm:hidden">
            <div className="hud-text-shadow text-[11px] font-semibold text-white/90 tabular-nums">
              {hud.tierName} · {hud.platformWidth.toFixed(1)}m wide
            </div>
            <div className="mt-1 h-1.5 w-28 overflow-hidden rounded-full bg-slate-950/55">
              <div
                className="h-full rounded-full transition-all duration-150"
                style={{
                  width: `${widthPct}%`,
                  marginLeft: `${(100 - widthPct) * 0.5}%`,
                  backgroundColor: hud.tierColor,
                }}
              />
            </div>
          </div>

          {/* Ergonomic corner steering & jump controls (works with touch AND mouse) */}
          {hud.phase === 'playing' && (
            <div className="pointer-events-none absolute inset-x-0 bottom-5 z-20 flex items-end justify-between px-4 pb-[env(safe-area-inset-bottom)]">
              <div className="pointer-events-auto flex items-center gap-3">
                <button
                  type="button"
                  aria-label="Move left"
                  onPointerDown={beginMoveBtn(-1)}
                  onPointerUp={endMoveBtn}
                  onPointerCancel={endMoveBtn}
                  className="flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-950/60 text-white border border-white/25 transition-transform active:scale-95 active:bg-amber-400 active:text-slate-950 sm:h-14 sm:w-14 hover:bg-slate-900/80"
                >
                  <ArrowLeft className="h-7 w-7 sm:h-6 sm:w-6" />
                </button>
                <button
                  type="button"
                  aria-label="Move right"
                  onPointerDown={beginMoveBtn(1)}
                  onPointerUp={endMoveBtn}
                  onPointerCancel={endMoveBtn}
                  className="flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-950/60 text-white border border-white/25 transition-transform active:scale-95 active:bg-amber-400 active:text-slate-950 sm:h-14 sm:w-14 hover:bg-slate-900/80"
                >
                  <ArrowRight className="h-7 w-7 sm:h-6 sm:w-6" />
                </button>
              </div>

              <button
                type="button"
                aria-label="Jump"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  engineRef.current?.requestJump();
                }}
                className="pointer-events-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-400/95 text-slate-950 border border-amber-200/70 shadow-lg transition-transform active:scale-95 active:bg-amber-300 sm:h-14 sm:w-20"
              >
                <ArrowUp className="h-8 w-8 stroke-[2.5] sm:h-7 sm:w-7" />
              </button>
            </div>
          )}
        </>
      )}

      {/* Title Screen Overlay (center 3D girder ramp stays alive & visible behind!) */}
      {hud.phase === 'menu' && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-between px-6 py-12 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
          <div className="flex flex-col items-center text-center mt-4 sm:mt-8">
            <h1 className="title-text-shadow font-display text-6xl font-extrabold italic leading-[0.95] tracking-tight text-white sm:text-7xl md:text-8xl">
              Skyline Rush
            </h1>
            <p className="hud-text-shadow mt-3 max-w-md text-sm font-semibold text-sky-100 sm:text-base">
              Sprint up the spiraling orbital ramp, leap rolling fuel drums, and stay out of deep space.
            </p>
          </div>

          <div className="pointer-events-auto flex flex-col items-center gap-4">
            <button
              type="button"
              onClick={() => engineRef.current?.startRun()}
              className="flex min-h-[56px] items-center justify-center gap-2.5 rounded-2xl bg-amber-400 px-10 py-3.5 font-display text-2xl font-extrabold tracking-tight text-slate-950 shadow-[0_8px_0_rgba(146,64,14,0.9),0_20px_35px_rgba(15,23,42,0.45)] transition-transform hover:-translate-y-0.5 active:translate-y-1 focus-visible:outline-2 focus-visible:outline-white"
            >
              <Play className="h-6 w-6 fill-current" />
              <span>Play</span>
            </button>

            {hud.bestScore > 0 && (
              <div className="hud-text-shadow flex items-center gap-2 text-sm font-semibold text-white tabular-nums">
                <span>Best {hud.bestScore.toLocaleString()}</span>
                <span aria-hidden="true" className="opacity-60">·</span>
                <span>{hud.bestHeight}m</span>
                <span aria-hidden="true" className="opacity-60">·</span>
                <span>{hud.totalRuns} {hud.totalRuns === 1 ? 'run' : 'runs'}</span>
              </div>
            )}

            <p className="hud-text-shadow text-center text-xs font-medium text-white/85">
              ←/→ or swipe to switch lanes · Swipe up or double-tap to jump · ↓ to fast-fall
            </p>
          </div>
        </div>
      )}

      {/* Pause Modal */}
      {hud.phase === 'paused' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/60 p-6">
          <div className="w-full max-w-xs rounded-2xl bg-slate-900 p-6 text-center text-white shadow-2xl border border-white/10">
            <h2 className="font-display text-3xl font-extrabold tracking-tight">Paused</h2>
            <p className="mt-1 text-sm text-slate-300 tabular-nums">
              {hud.score.toLocaleString()} pts · {hud.height}m
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => engineRef.current?.togglePause()}
                className="flex h-12 items-center justify-center gap-2 rounded-xl bg-amber-400 font-display text-lg font-extrabold text-slate-950 transition-colors hover:bg-amber-300"
              >
                <Play className="h-5 w-5 fill-current" />
                <span>Resume</span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.startRun()}
                className="flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-800 text-sm font-semibold text-white transition-colors hover:bg-slate-700"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Restart</span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.returnToMenu()}
                className="h-10 rounded-xl text-sm font-medium text-slate-300 transition-colors hover:text-white"
              >
                Back to Title
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Game Over / High Score Summary */}
      {hud.phase === 'gameover' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/65 p-5">
          <div className="w-full max-w-sm rounded-2xl bg-slate-900 p-6 text-white shadow-2xl border border-white/10">
            <div className="text-center">
              <div className="text-xs font-semibold text-amber-400">
                {hud.isNewBest ? 'New High Score' : getFallReasonLabel(hud.fallReason)}
              </div>
              <div className="font-display mt-1 text-6xl font-extrabold leading-none tracking-tight text-white tabular-nums">
                {hud.score.toLocaleString()}
              </div>
              {hud.isNewBest && (
                <p className="mt-1.5 text-xs font-medium text-slate-300">
                  {getFallReasonLabel(hud.fallReason)}
                </p>
              )}
            </div>

            <div className="mt-5 grid grid-cols-3 divide-x divide-white/10 border-y border-white/10 py-3 text-center">
              <div>
                <div className="font-display text-xl font-bold text-white tabular-nums">{hud.height}m</div>
                <div className="text-xs text-slate-400">Height</div>
              </div>
              <div>
                <div className="font-display text-xl font-bold text-amber-300 tabular-nums">{hud.coins}</div>
                <div className="text-xs text-slate-400">Coins</div>
              </div>
              <div>
                <div className="font-display text-xl font-bold text-white tabular-nums">{hud.speedKmh}</div>
                <div className="text-xs text-slate-400">km/h</div>
              </div>
            </div>

            {hud.recentRuns.length > 0 && (
              <div className="mt-4">
                <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-400">
                  <span>Top Runs</span>
                  <span className="tabular-nums">Best {hud.bestScore.toLocaleString()}</span>
                </div>
                <div className="divide-y divide-white/10">
                  {hud.recentRuns.slice(0, 3).map((run, idx) => (
                    <div key={run.id} className="flex items-center justify-between py-1.5 text-sm tabular-nums">
                      <span className="text-slate-300">
                        {idx + 1}. {run.height}m
                      </span>
                      <span className="font-display font-bold text-white">
                        {run.score.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => engineRef.current?.startRun()}
                className="flex h-12 items-center justify-center gap-2 rounded-xl bg-amber-400 font-display text-lg font-extrabold text-slate-950 shadow-lg transition-transform hover:bg-amber-300 active:scale-[0.98]"
              >
                <RotateCcw className="h-5 w-5" />
                <span>Play Again</span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.returnToMenu()}
                className="h-10 rounded-xl text-sm font-medium text-slate-300 transition-colors hover:text-white"
              >
                Back to Title
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
