export type GamePhase = 'menu' | 'playing' | 'paused' | 'falling' | 'gameover';

export type FallReason =
  | 'edge_left'
  | 'edge_right'
  | 'gap'
  | 'barrel'
  | 'barricade'
  | 'sweeper';

export interface RunRecord {
  id: string;
  score: number;
  height: number;
  coins: number;
  maxSpeed: number;
  reason: FallReason;
  date: number;
}

export interface StoredProgress {
  bestScore: number;
  bestHeight: number;
  bestCoins: number;
  bestSpeed: number;
  totalRuns: number;
  soundEnabled: boolean;
  recentRuns: RunRecord[];
}

export interface HudSnapshot {
  phase: GamePhase;
  score: number;
  height: number;
  coins: number;
  combo: number;
  speedKmh: number;
  platformWidth: number;
  startWidth: number;
  minWidth: number;
  tierName: string;
  tierColor: string;
  edgeDanger: number; // -1..1 (magnitude near 1 = teetering)
  bestScore: number;
  bestHeight: number;
  beatRecord: boolean;
  recordFlash: number; // timestamp trigger
  fallReason: FallReason | null;
  isNewBest: boolean;
  soundEnabled: boolean;
  recentRuns: RunRecord[];
  totalRuns: number;
  webglError: boolean;
}

export interface AltitudeTier {
  name: string;
  minHeight: number;
  color: string;
}

export const GAME_CONSTANTS = {
  HELIX_RADIUS: 28.0, // continuous ascending spiral radius around orbital core
  SLOPE: 0.115, // vertical rise per arc unit traveled along spiral
  SLOPE_ANGLE: Math.atan(0.115),
  HEIGHT_SCALE: 0.5, // arc distance -> displayed altitude (m)
  START_WIDTH: 9.2,
  MIN_WIDTH: 2.65,
  SEGMENT_LENGTH: 6.0, // shorter segments for silky smooth continuous curve
  VISIBLE_SEGMENTS_AHEAD: 34,
  VISIBLE_SEGMENTS_BEHIND: 5,
  BASE_SPEED: 11.0,
  MAX_SPEED: 38.0,
  MIN_TURN_SPEED: 6.5,
  MAX_TURN_SPEED: 16.5,
  STEER_SPEED: 7.8, // calm, smooth, easy sideways control
  GRAVITY: 54.0,
  JUMP_VELOCITY: 14.6,
  DOUBLE_TAP_JUMP_VELOCITY: 16.3,
  SPRING_VELOCITY: 22.8,
  FAST_FALL_SPEED: 34.0,
  COYOTE_TIME: 0.14,
  JUMP_BUFFER: 0.16,
  PLAYER_HALF_WIDTH: 0.34,
  EDGE_GRACE: 0.26,
} as const;

export const ALTITUDE_TIERS: AltitudeTier[] = [
  { name: 'Docking Bay', minHeight: 0, color: '#38bdf8' },
  { name: 'Solar Spine', minHeight: 80, color: '#22d3ee' },
  { name: 'Ring Array', minHeight: 200, color: '#fbbf24' },
  { name: 'Upper Spire', minHeight: 380, color: '#fb7185' },
  { name: 'Deep Orbit', minHeight: 620, color: '#a78bfa' },
];

export function getTierForHeight(height: number): AltitudeTier {
  let current = ALTITUDE_TIERS[0];
  for (const tier of ALTITUDE_TIERS) {
    if (height >= tier.minHeight) {
      current = tier;
    }
  }
  return current;
}

/**
 * Smoothly shrinks the spiral walkway width as you climb higher around the station.
 */
export function getPlatformWidthForHeight(height: number): number {
  const h = Math.max(0, height);
  const { START_WIDTH, MIN_WIDTH } = GAME_CONSTANTS;
  const span = START_WIDTH - MIN_WIDTH;
  const factor = Math.exp(-h / 340);
  return MIN_WIDTH + span * factor;
}

export function getTargetSpeedForHeight(height: number): number {
  const h = Math.max(0, height);
  const { BASE_SPEED, MAX_SPEED } = GAME_CONSTANTS;
  const t = 1 - Math.exp(-h / 380);
  return BASE_SPEED + (MAX_SPEED - BASE_SPEED) * t;
}

/**
 * Starts calm and gentle at low altitude, then increases lateral turning speed
 * smoothly as you climb higher up the narrowing spiral.
 */
export function getTurnSpeedForHeight(height: number): number {
  const h = Math.max(0, height);
  const { MIN_TURN_SPEED, MAX_TURN_SPEED } = GAME_CONSTANTS;
  const t = 1 - Math.exp(-h / 360);
  return MIN_TURN_SPEED + (MAX_TURN_SPEED - MIN_TURN_SPEED) * t;
}

export function getFallReasonLabel(reason: FallReason | null): string {
  switch (reason) {
    case 'edge_left':
      return 'Drifted off the inner edge';
    case 'edge_right':
      return 'Drifted off the outer edge into orbit';
    case 'gap':
      return 'Missed an open airlock gap';
    case 'barrel':
      return 'Knocked off by a rolling fuel drum';
    case 'barricade':
      return 'Clipped an orbital barricade';
    case 'sweeper':
      return 'Swept off by a defense drone';
    default:
      return 'Drifted off the spiral deck';
  }
}
