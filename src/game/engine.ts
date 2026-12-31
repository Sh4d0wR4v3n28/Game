import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SoundEngine } from './audio';
import {
  createBarrelModel,
  createBarricadeModel,
  createCoinMesh,
  createDeckSegment,
  createEarthPlanet,
  createOrbitalCoreSpire,
  createPersonalBestArch,
  createRunner,
  createSkyDome,
  createSpringPadModel,
  createStarfield,
  createSweeperModel,
  layoutDeckSegment,
  type DeckSegmentVisual,
  type RunnerRig,
  type SkyDomeBundle,
  type StationCoreBundle,
} from './models';
import { loadProgress, recordFinishedRun, saveProgress } from './storage';
import { createTexturePack, type ProceduralTexturePack } from './textures';
import {
  GAME_CONSTANTS,
  getPlatformWidthForHeight,
  getTargetSpeedForHeight,
  getTierForHeight,
  getTurnSpeedForHeight,
  type FallReason,
  type GamePhase,
  type HudSnapshot,
  type StoredProgress,
} from './types';

interface TrackSegment {
  index: number;
  sStart: number;
  sCenter: number;
  width: number;
  isGap: boolean;
  visual: DeckSegmentVisual;
}

type ObstacleKind = 'barrel' | 'barricade_low' | 'barricade_tall' | 'sweeper' | 'spring';

interface ObstacleEntity {
  kind: ObstacleKind;
  mesh: THREE.Group;
  shadow: THREE.Mesh;
  lane: number;
  laneSpan: number;
  baseWidth: number;
  x: number;
  s: number;
  h: number;
  speedDown: number;
  halfW: number;
  height: number;
  halfS: number;
  bouncer: boolean;
  bouncePhase: number;
  sweepCenter: number;
  sweepAmp: number;
  sweepFreq: number;
  sweepPhase: number;
  triggered: boolean;
  passed: boolean;
}

interface CoinEntity {
  mesh: THREE.Group;
  lane: number;
  x: number;
  s: number;
  h: number;
  collected: boolean;
  phase: number;
}

interface ParticleEntity {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale0: number;
  gravity: number;
}

// Reusable scratch helpers (zero GC inside render loop)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _cTopA = new THREE.Color('#040817');
const _cTopB = new THREE.Color('#02040d');
const _cMidA = new THREE.Color('#0d224a');
const _cMidB = new THREE.Color('#181340');
const _cHorA = new THREE.Color('#2563a8');
const _cHorB = new THREE.Color('#3b377a');

function helixTheta(s: number): number {
  return s / GAME_CONSTANTS.HELIX_RADIUS;
}

function groundY(s: number): number {
  return s * GAME_CONSTANTS.SLOPE;
}

/**
 * Converts helix track coordinates (arc distance s, radial offset x, deck height h)
 * into world-space (X, Y, Z).
 * x < 0 = inward (left, toward station core)
 * x > 0 = outward (right, toward open orbit)
 */
function helixToWorld(s: number, x: number, h: number, out: THREE.Vector3): THREE.Vector3 {
  const th = helixTheta(s);
  const r = GAME_CONSTANTS.HELIX_RADIUS + x;
  return out.set(Math.cos(th) * r, groundY(s) + h, -Math.sin(th) * r);
}

// Matches painted outer hazard curbs (28px left/right on 512px deck texture)
const USABLE_DECK_RATIO = 456 / 512;

function laneSpacing(deckWidth: number): number {
  return (deckWidth * USABLE_DECK_RATIO) / 3;
}

function laneOffsetX(lane: number, deckWidth: number): number {
  return lane * laneSpacing(deckWidth);
}

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class SkylineRushEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private keyLight!: THREE.DirectionalLight;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private textures!: ProceduralTexturePack;
  private sky!: SkyDomeBundle;
  private starfield!: THREE.Points;
  private earth!: THREE.Group;
  private stationCore!: StationCoreBundle;
  private runner!: RunnerRig;
  private sound: SoundEngine;
  private progress: StoredProgress;

  private sharedDeckMat!: THREE.MeshStandardMaterial;
  private sharedGirderMat!: THREE.MeshStandardMaterial;
  private sharedSteelDarkMat!: THREE.MeshStandardMaterial;
  private sharedRailGlowMat!: THREE.MeshStandardMaterial;
  private sharedLaneGlowMat!: THREE.MeshStandardMaterial;
  private sharedCoinMat!: THREE.MeshStandardMaterial;
  private sharedCoinRimMat!: THREE.MeshStandardMaterial;
  private shadowMatShared!: THREE.MeshBasicMaterial;
  private particleGeo!: THREE.BufferGeometry;

  private segments: TrackSegment[] = [];
  private segmentPool: DeckSegmentVisual[] = [];
  private nextSegmentIndex = 0;
  private lastGapIndex = -10;
  private nextObstacleS = 36;
  private nextPatternCount = 0;

  private obstacles: ObstacleEntity[] = [];
  private coins: CoinEntity[] = [];
  private particles: ParticleEntity[] = [];
  private pbArch: THREE.Group | null = null;
  private pbArchS = -1;
  private pbPassed = false;

  private isSoftwareGl = false;
  private disposed = false;
  private frameId = 0;
  private lastFrameTime = 0;
  private hudEmitAccum = 0;

  // Input state
  private keys = {
    left: false,
    right: false,
  };
  private touchMoveDir = 0;
  private dragVelocity = 0;
  private jumpBufferTimer = 0;
  private highJumpBufferTimer = 0;
  private airBoostUsed = false;
  private fastFallRequested = false;

  // Game simulation state
  private phase: GamePhase = 'menu';
  private currentLane: -1 | 0 | 1 = 0;
  private laneEdgeTeeter = 0;
  private playerX = 0;
  private playerS = 0;
  private playerH = 0;
  private playerVx = 0;
  private playerVy = 0;
  private playerVz = 0;
  private forwardSpeed: number = GAME_CONSTANTS.BASE_SPEED;
  private maxSpeedReached: number = GAME_CONSTANTS.BASE_SPEED;
  private grounded = true;
  private coyoteTimer = 0;
  private runCycle = 0;
  private lastFootstepSide = 0;
  private score = 0;
  private coinCount = 0;
  private combo = 0;
  private comboTimer = 0;
  private edgeDanger = 0;
  private fallReason: FallReason | null = null;
  private fallTimer = 0;
  private fallWorldVel = new THREE.Vector3();
  private fallWorldPos = new THREE.Vector3();
  private tumbleSpinX = 0;
  private tumbleSpinZ = 0;
  private isNewBest = false;
  private recordFlash = 0;
  private shakeIntensity = 0;
  private menuTime = 0;
  private webglError = false;
  private thrusterIntensity = 0;

  // Smoothed camera state in track-local coordinates (prevents snapping on curves!)
  private camS = -8;
  private camX = 0;
  private camH = 4.6;
  private camLookX = 0;
  private camRoll = 0;
  private camFov = 60;
  private fallCamAnchor = new THREE.Vector3();

  // Listeners
  private onResizeBound: () => void;
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onBlurBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;

  constructor(container: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.progress = loadProgress();
    this.sound = new SoundEngine(this.progress.soundEnabled);

    this.onResizeBound = () => this.handleResize();
    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onBlurBound = () => {
      this.keys.left = false;
      this.keys.right = false;
      this.touchMoveDir = 0;
    };
    this.onContextLostBound = (e) => {
      e.preventDefault();
      this.webglError = true;
      this.emitHud(true);
    };
    this.onContextRestoredBound = () => {
      this.webglError = false;
      this.emitHud(true);
    };

    try {
      this.initThree();
      this.initWorld();
      this.resetRun('menu');
      this.attachListeners();
      this.lastFrameTime = performance.now();
      this.tick();
    } catch {
      this.webglError = true;
      this.emitHud(true);
    }
  }

  private initThree(): void {
    this.isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#091633');
    this.scene.fog = new THREE.FogExp2('#0d224a', 0.0028);

    this.camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 520);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.addEventListener('webglcontextlost', this.onContextLostBound);
    canvas.addEventListener('webglcontextrestored', this.onContextRestoredBound);
    this.container.appendChild(canvas);

    // Mandatory studio reflection environment so gold astronaut visor & titanium gleam!
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    // Crisp orbital sunlight + cool Earth-bounce fill light
    const hemi = new THREE.HemisphereLight('#c4e6ff', '#0284c7', 0.85);
    this.scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight('#fff5db', 2.25);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    const d = 24;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 96;
    this.keyLight.shadow.bias = -0.0006;
    this.keyLight.shadow.normalBias = 0.03;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    const earthBounce = new THREE.DirectionalLight('#38bdf8', 0.9);
    earthBounce.position.set(0, -30, 12);
    this.scene.add(earthBounce);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createTexturePack(maxAniso);

    // Shared PBR orbital materials
    this.sharedDeckMat = new THREE.MeshStandardMaterial({
      map: this.textures.deckMap,
      bumpMap: this.textures.deckBump,
      bumpScale: 0.04,
      roughness: 0.62,
      metalness: 0.36,
    });
    this.sharedGirderMat = new THREE.MeshStandardMaterial({
      map: this.textures.girderMap,
      roughness: 0.34,
      metalness: 0.72,
    });
    this.sharedSteelDarkMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.34,
      metalness: 0.84,
    });
    this.sharedRailGlowMat = new THREE.MeshStandardMaterial({
      color: '#fbbf24',
      emissive: '#f59e0b',
      emissiveIntensity: 0.48,
      roughness: 0.25,
      metalness: 0.45,
    });
    this.sharedLaneGlowMat = new THREE.MeshStandardMaterial({
      color: '#7dd3fc',
      emissive: '#0ea5e9',
      emissiveIntensity: 0.9,
      roughness: 0.22,
      metalness: 0.12,
    });
    this.sharedCoinMat = new THREE.MeshStandardMaterial({
      color: '#fbbf24',
      roughness: 0.18,
      metalness: 0.92,
      emissive: '#b45309',
      emissiveIntensity: 0.42,
    });
    this.sharedCoinRimMat = new THREE.MeshStandardMaterial({
      color: '#fef08a',
      roughness: 0.16,
      metalness: 0.95,
    });
    this.shadowMatShared = new THREE.MeshBasicMaterial({
      map: this.textures.shadowBlob,
      transparent: true,
      depthWrite: false,
      opacity: 0.68,
    });
    this.particleGeo = new THREE.SphereGeometry(0.11, 8, 6);
  }

  private initWorld(): void {
    this.sky = createSkyDome();
    this.scene.add(this.sky.mesh);

    this.starfield = createStarfield(1500);
    this.scene.add(this.starfield);

    this.earth = createEarthPlanet(this.textures);
    this.scene.add(this.earth);

    this.stationCore = createOrbitalCoreSpire(this.textures);
    this.scene.add(this.stationCore.group);

    this.runner = createRunner(this.textures);
    this.scene.add(this.runner.root);
    this.scene.add(this.runner.shadow);

    const totalPool = GAME_CONSTANTS.VISIBLE_SEGMENTS_AHEAD + GAME_CONSTANTS.VISIBLE_SEGMENTS_BEHIND + 4;
    for (let i = 0; i < totalPool; i++) {
      const vis = createDeckSegment(GAME_CONSTANTS.SEGMENT_LENGTH, {
        deck: this.sharedDeckMat,
        girder: this.sharedGirderMat,
        steelDark: this.sharedSteelDarkMat,
        railGlow: this.sharedRailGlowMat,
        laneGlow: this.sharedLaneGlowMat,
      });
      vis.group.rotation.order = 'YXZ';
      vis.group.visible = false;
      this.scene.add(vis.group);
      this.segmentPool.push(vis);
    }

    this.updateAtmosphere(0);
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  private attachListeners(): void {
    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound, { passive: false });
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
  }

  private handleResize(): void {
    if (this.disposed || !this.renderer) return;
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    if (
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    this.sound.unlock();

    if ((code === 'ArrowLeft' || code === 'KeyA') && !e.repeat) {
      this.keys.left = true;
      if (this.phase === 'playing') this.shiftLane(-1);
    }
    if ((code === 'ArrowRight' || code === 'KeyD') && !e.repeat) {
      this.keys.right = true;
      if (this.phase === 'playing') this.shiftLane(1);
    }

    if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW') {
      if (this.phase === 'playing') {
        this.requestJump();
      } else if (this.phase === 'menu' || this.phase === 'gameover') {
        this.startRun();
      } else if (this.phase === 'paused') {
        this.togglePause();
      }
    }

    if (code === 'ArrowDown' || code === 'KeyS') {
      if (this.phase === 'playing') {
        this.requestFastFall();
      }
    }

    if (code === 'KeyP' || code === 'Escape') {
      if (this.phase === 'playing' || this.phase === 'paused') {
        this.togglePause();
      }
    }

    if (code === 'KeyR' && (this.phase === 'gameover' || this.phase === 'paused')) {
      this.startRun();
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.keys.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') this.keys.right = false;
  }

  // ===== Public controls =====

  startRun(): void {
    this.sound.unlock();
    this.resetRun('playing');
    this.emitHud(true);
  }

  returnToMenu(): void {
    this.resetRun('menu');
    this.emitHud(true);
  }

  togglePause(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.emitHud(true);
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.lastFrameTime = performance.now();
      this.emitHud(true);
    }
  }

  toggleSound(): void {
    const next = !this.progress.soundEnabled;
    this.progress = { ...this.progress, soundEnabled: next };
    this.sound.setEnabled(next);
    if (next) this.sound.unlock();
    saveProgress(this.progress);
    this.emitHud(true);
  }

  shiftLane(dir: -1 | 1): void {
    this.sound.unlock();
    if (this.phase !== 'playing') return;

    const next = this.currentLane + dir;
    if (next >= -1 && next <= 1) {
      this.currentLane = next as -1 | 0 | 1;
      this.laneEdgeTeeter = 0;
      return;
    }

    // Pressing outward again while already on an outer lane teeters, then drops off on a second press
    if (this.grounded) {
      if (this.laneEdgeTeeter > 0) {
        this.grounded = false;
        this.triggerFall(
          dir < 0 ? 'edge_left' : 'edge_right',
          dir * 5.2,
          2.2,
          this.forwardSpeed * 0.22,
        );
      } else {
        this.laneEdgeTeeter = 0.75;
        this.sound.playEdgeScrape();
        helixToWorld(this.playerS, this.playerX, 0.12, _vA);
        this.spawnBurst(_vA.x, _vA.y, _vA.z, '#fbbf24', 5, 2.8);
      }
    }
  }

  setTouchMove(dir: -1 | 0 | 1): void {
    this.sound.unlock();
    this.touchMoveDir = dir;
  }

  applyDragDelta(_dxPx: number): void {
    // Lane switching is handled discretely via shiftLane()
  }

  /**
   * Determines the exact jump apex for both swipe-up and double-tap jumps:
   * - Higher obstacles ahead (tall barricades / bouncing barrels): vault cleanly just above them.
   * - Lower obstacles with coins ahead (low barriers / standard barrels / sweepers): peak right through the coins.
   */
  private computeSmartJumpTargetH(): { peakH: number; isHigh: boolean } {
    const baseCoinPeakH = (GAME_CONSTANTS.JUMP_VELOCITY * GAME_CONSTANTS.JUMP_VELOCITY) / (2 * GAME_CONSTANTS.GRAVITY);
    let peakH = baseCoinPeakH;
    let isHigh = false;
    let highestCoinAhead = 0;

    const wNow = this.getDeckWidthAt(this.playerS);
    const laneW = laneSpacing(wNow);
    const lookAheadStatic = Math.max(11.0, this.forwardSpeed * 0.72);
    const lookAheadBarrel = lookAheadStatic + 7.5;

    for (const obs of this.obstacles) {
      if (obs.kind === 'spring') continue;
      const ds = obs.s - this.playerS;
      const maxDs = obs.kind === 'barrel' ? lookAheadBarrel : lookAheadStatic;
      if (ds < -0.9 || ds > maxDs) continue;

      const dx = Math.abs(obs.x - this.playerX);
      const laneClose =
        obs.kind === 'sweeper' ||
        dx < (obs.kind === 'barricade_low' || obs.kind === 'barricade_tall' ? obs.halfW + laneW * 0.35 : laneW * 0.75);
      if (!laneClose) continue;

      if (obs.kind === 'barricade_tall') {
        const target = obs.height + 0.32;
        if (target > peakH) {
          peakH = target;
          isHigh = true;
        }
      } else if (obs.kind === 'barrel' && obs.bouncer) {
        const barrelScale = Math.max(0.68, Math.min(1.0, laneSpacing(this.getDeckWidthAt(obs.s)) / 1.8));
        const maxBouncerTop = obs.halfW * barrelScale + 1.25 + obs.halfW * 0.84;
        const target = Math.max(2.45, Math.min(2.85, maxBouncerTop + 0.2));
        if (target > peakH) {
          peakH = target;
          isHigh = true;
        }
      }
    }

    if (!isHigh) {
      for (const c of this.coins) {
        if (c.collected) continue;
        const ds = c.s - this.playerS;
        if (ds < -0.5 || ds > lookAheadStatic) continue;
        if (c.lane === this.currentLane && c.h > 1.25 && c.h > highestCoinAhead) {
          highestCoinAhead = c.h;
        }
      }
      if (highestCoinAhead > 0) {
        // Astronaut chest sits at playerH + 0.85, so peak right inside the floating coin arc
        peakH = THREE.MathUtils.clamp(highestCoinAhead - 0.85, 1.55, 2.08);
      }
    }

    return { peakH, isHigh };
  }

  private executeGroundJump(): void {
    const { peakH, isHigh } = this.computeSmartJumpTargetH();
    this.playerVy = Math.sqrt(2 * GAME_CONSTANTS.GRAVITY * peakH);
    this.grounded = false;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.highJumpBufferTimer = 0;
    this.airBoostUsed = isHigh;
    this.fastFallRequested = false;
    this.thrusterIntensity = isHigh ? 1.05 : 0.95;
    this.sound.playJump();
    helixToWorld(this.playerS, this.playerX, 0.2, _vA);
    this.spawnBurst(_vA.x, _vA.y, _vA.z, isHigh ? '#38bdf8' : '#7dd3fc', isHigh ? 8 : 6, isHigh ? 3.4 : 3.0);
  }

  requestJump(): void {
    this.sound.unlock();
    if (this.phase !== 'playing') return;

    if (this.grounded || this.coyoteTimer > 0) {
      this.executeGroundJump();
      return;
    }

    // Buffer briefly if tapped right before landing
    this.jumpBufferTimer = GAME_CONSTANTS.JUMP_BUFFER;

    // If airborne and facing a higher obstacle ahead, boost immediately to clear it cleanly
    if (!this.airBoostUsed && this.playerH < 2.2) {
      const { peakH, isHigh } = this.computeSmartJumpTargetH();
      if (isHigh) {
        const neededVy = Math.sqrt(Math.max(0, 2 * GAME_CONSTANTS.GRAVITY * Math.max(0.2, peakH - this.playerH)));
        if (neededVy > this.playerVy) {
          this.playerVy = neededVy;
          this.airBoostUsed = true;
          this.jumpBufferTimer = 0;
          this.fastFallRequested = false;
          this.thrusterIntensity = 1.05;
          this.sound.playJump();
          helixToWorld(this.playerS, this.playerX, this.playerH + 0.15, _vA);
          this.spawnBurst(_vA.x, _vA.y, _vA.z, '#38bdf8', 7, 3.6);
        }
      }
    }
  }

  requestHighJump(): void {
    this.requestJump();
  }

  requestFastFall(): void {
    if (this.phase === 'playing' && !this.grounded) {
      this.fastFallRequested = true;
    }
  }

  // ===== Lifecycle =====

  private clearEntities(): void {
    for (const seg of this.segments) {
      seg.visual.group.visible = false;
      this.segmentPool.push(seg.visual);
    }
    this.segments = [];

    for (const obs of this.obstacles) {
      this.scene.remove(obs.mesh);
      this.scene.remove(obs.shadow);
    }
    this.obstacles = [];

    for (const c of this.coins) {
      this.scene.remove(c.mesh);
    }
    this.coins = [];

    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
    }
    this.particles = [];

    if (this.pbArch) {
      this.scene.remove(this.pbArch);
      this.pbArch = null;
    }
  }

  private resetRun(nextPhase: GamePhase): void {
    this.clearEntities();

    this.phase = nextPhase;
    this.currentLane = 0;
    this.laneEdgeTeeter = 0;
    this.playerX = 0;
    this.playerS = 0;
    this.playerH = 0;
    this.playerVx = 0;
    this.playerVy = 0;
    this.playerVz = 0;
    this.forwardSpeed = GAME_CONSTANTS.BASE_SPEED;
    this.maxSpeedReached = GAME_CONSTANTS.BASE_SPEED;
    this.grounded = true;
    this.coyoteTimer = GAME_CONSTANTS.COYOTE_TIME;
    this.runCycle = 0;
    this.lastFootstepSide = 0;
    this.score = 0;
    this.coinCount = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.edgeDanger = 0;
    this.fallReason = null;
    this.fallTimer = 0;
    this.tumbleSpinX = 0;
    this.tumbleSpinZ = 0;
    this.isNewBest = false;
    this.recordFlash = 0;
    this.shakeIntensity = 0;
    this.jumpBufferTimer = 0;
    this.highJumpBufferTimer = 0;
    this.airBoostUsed = false;
    this.fastFallRequested = false;
    this.dragVelocity = 0;
    this.thrusterIntensity = 0;

    this.runner.root.rotation.order = 'YXZ';
    this.runner.root.rotation.set(0, 0, 0);
    this.runner.bodyTilt.rotation.set(0, 0, 0);
    this.runner.shadow.visible = true;

    this.nextSegmentIndex = -GAME_CONSTANTS.VISIBLE_SEGMENTS_BEHIND;
    this.lastGapIndex = -10;
    this.nextObstacleS = 36;
    this.nextPatternCount = 0;

    for (let i = 0; i < GAME_CONSTANTS.VISIBLE_SEGMENTS_AHEAD + GAME_CONSTANTS.VISIBLE_SEGMENTS_BEHIND; i++) {
      this.spawnNextSegment();
    }

    // Physical Personal Best orbital gate positioned at exact record height on the spiral
    this.pbPassed = false;
    if (this.progress.bestHeight >= 20) {
      this.pbArchS = this.progress.bestHeight / GAME_CONSTANTS.HEIGHT_SCALE;
      const archWidth = getPlatformWidthForHeight(this.progress.bestHeight);
      this.pbArch = createPersonalBestArch(this.textures, archWidth);
      this.pbArch.rotation.order = 'YXZ';
      helixToWorld(this.pbArchS, 0, 0, this.pbArch.position);
      this.pbArch.rotation.set(GAME_CONSTANTS.SLOPE_ANGLE, helixTheta(this.pbArchS), 0);
      this.scene.add(this.pbArch);
    } else {
      this.pbArchS = -1;
    }

    if (nextPhase === 'menu') {
      this.spawnBarrel(24, -1, false);
      this.spawnBarrel(40, 1, true);
      this.spawnCoinLine(14, 0, 5, 1.8);
    }

    const aspect = this.camera.aspect || 1;
    const initFov = 62 + (aspect < 1 ? THREE.MathUtils.clamp((1 - aspect) * 28, 0, 20) : 0);
    this.camS = this.playerS - 11.8;
    this.camX = 1.25;
    this.camH = 9.2;
    this.camLookX = 0.2;
    this.camRoll = 0;
    this.camFov = initFov;
    this.camera.fov = initFov;
    this.camera.updateProjectionMatrix();

    this.updateRunnerVisuals(0);
    this.updateAtmosphere(0);
    this.updateBackdrop(0);
    this.updateCamera(0.016);
  }

  private getSegmentAt(s: number): TrackSegment | null {
    for (const seg of this.segments) {
      if (s >= seg.sStart && s < seg.sStart + GAME_CONSTANTS.SEGMENT_LENGTH) {
        return seg;
      }
    }
    return null;
  }

  private getDeckWidthAt(s: number): number {
    const h = Math.max(0, s * GAME_CONSTANTS.HEIGHT_SCALE);
    return getPlatformWidthForHeight(h);
  }

  private spawnNextSegment(): void {
    const visual = this.segmentPool.pop();
    if (!visual) return;

    const index = this.nextSegmentIndex++;
    const sStart = index * GAME_CONSTANTS.SEGMENT_LENGTH;
    const sCenter = sStart + GAME_CONSTANTS.SEGMENT_LENGTH * 0.5;
    const heightAt = Math.max(0, sCenter * GAME_CONSTANTS.HEIGHT_SCALE);
    const width = getPlatformWidthForHeight(heightAt);

    let isGap = false;
    if (
      this.phase === 'playing' &&
      index > 28 &&
      index - this.lastGapIndex >= 14 &&
      heightAt >= 90 &&
      Math.random() < Math.min(0.2, 0.06 + (heightAt - 90) / 2600)
    ) {
      const nearPb = this.pbArchS > 0 && Math.abs(sCenter - this.pbArchS) < 16;
      if (!nearPb) {
        isGap = true;
        this.lastGapIndex = index;
      }
    }

    const hasStrut = !isGap && index % 2 === 0;
    layoutDeckSegment(visual, width, isGap, hasStrut);
    helixToWorld(sCenter, 0, 0, visual.group.position);
    visual.group.rotation.set(GAME_CONSTANTS.SLOPE_ANGLE, helixTheta(sCenter), 0);
    visual.group.visible = true;

    this.segments.push({ index, sStart, sCenter, width, isGap, visual });

    if (isGap) {
      this.spawnCoinArc(sCenter, 0, 5, 1.85, 1.4);
    }
  }

  private spawnBarrel(s: number, lane: -1 | 0 | 1, bouncer: boolean): void {
    const mesh = createBarrelModel(this.textures, bouncer);
    mesh.rotation.order = 'YXZ';
    this.scene.add(mesh);

    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), this.shadowMatShared);
    shadow.rotation.order = 'YXZ';
    this.scene.add(shadow);

    const widthAt = this.getDeckWidthAt(s);
    const x = laneOffsetX(lane, widthAt);
    const height = Math.max(0, s * GAME_CONSTANTS.HEIGHT_SCALE);
    const speedDown = (bouncer ? 7.2 : 6.0) + Math.min(9.0, height * 0.011);

    this.obstacles.push({
      kind: 'barrel',
      mesh,
      shadow,
      lane,
      laneSpan: 1,
      baseWidth: 1,
      x,
      s,
      h: bouncer ? 0.62 : 0.56,
      speedDown,
      halfW: bouncer ? 0.58 : 0.52,
      height: bouncer ? 1.24 : 1.12,
      halfS: bouncer ? 0.58 : 0.52,
      bouncer,
      bouncePhase: Math.random() * Math.PI * 2,
      sweepCenter: x,
      sweepAmp: 0,
      sweepFreq: 0,
      sweepPhase: 0,
      triggered: false,
      passed: false,
    });
  }

  private spawnBarricade(s: number, laneCenter: number, laneSpan: number, tall: boolean): void {
    const widthAt = this.getDeckWidthAt(s);
    const baseWidth = laneSpan * laneSpacing(widthAt) * 0.9;
    const mesh = createBarricadeModel(this.textures, baseWidth, tall);
    mesh.rotation.order = 'YXZ';
    this.scene.add(mesh);

    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(baseWidth + 0.5, 1.2), this.shadowMatShared);
    shadow.rotation.order = 'YXZ';
    this.scene.add(shadow);

    const x = laneOffsetX(laneCenter, widthAt);
    this.obstacles.push({
      kind: tall ? 'barricade_tall' : 'barricade_low',
      mesh,
      shadow,
      lane: laneCenter,
      laneSpan,
      baseWidth,
      x,
      s,
      h: 0,
      speedDown: 0,
      halfW: baseWidth * 0.48,
      height: tall ? 2.15 : 0.98,
      halfS: 0.34,
      bouncer: false,
      bouncePhase: 0,
      sweepCenter: x,
      sweepAmp: 0,
      sweepFreq: 0,
      sweepPhase: 0,
      triggered: false,
      passed: false,
    });
  }

  private spawnSweeper(s: number, deckWidth: number): void {
    const mesh = createSweeperModel(this.textures);
    mesh.rotation.order = 'YXZ';
    this.scene.add(mesh);

    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), this.shadowMatShared);
    shadow.rotation.order = 'YXZ';
    this.scene.add(shadow);

    const amp = laneSpacing(deckWidth);
    const height = Math.max(0, s * GAME_CONSTANTS.HEIGHT_SCALE);
    this.obstacles.push({
      kind: 'sweeper',
      mesh,
      shadow,
      lane: 0,
      laneSpan: 1,
      baseWidth: 1,
      x: 0,
      s,
      h: 0,
      speedDown: 0,
      halfW: 0.48,
      height: 1.18,
      halfS: 0.48,
      bouncer: false,
      bouncePhase: 0,
      sweepCenter: 0,
      sweepAmp: amp,
      sweepFreq: 1.45 + Math.min(1.4, height * 0.002),
      sweepPhase: Math.random() * Math.PI * 2,
      triggered: false,
      passed: false,
    });
  }

  private spawnSpringPad(s: number, lane: -1 | 0 | 1): void {
    const mesh = createSpringPadModel(this.textures);
    mesh.rotation.order = 'YXZ';
    this.scene.add(mesh);

    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), this.shadowMatShared);
    shadow.visible = false;
    this.scene.add(shadow);

    const x = laneOffsetX(lane, this.getDeckWidthAt(s));
    this.obstacles.push({
      kind: 'spring',
      mesh,
      shadow,
      lane,
      laneSpan: 1,
      baseWidth: 1,
      x,
      s,
      h: 0,
      speedDown: 0,
      halfW: 0.78,
      height: 0.35,
      halfS: 0.85,
      bouncer: false,
      bouncePhase: 0,
      sweepCenter: x,
      sweepAmp: 0,
      sweepFreq: 0,
      sweepPhase: 0,
      triggered: false,
      passed: false,
    });
  }

  private spawnCoinLine(sStart: number, lane: -1 | 0 | 1, count: number, spacing: number, h = 0.9): void {
    for (let i = 0; i < count; i++) {
      const s = sStart + i * spacing;
      const seg = this.getSegmentAt(s);
      if (seg && seg.isGap) continue;
      const x = laneOffsetX(lane, this.getDeckWidthAt(s));
      const mesh = createCoinMesh(this.sharedCoinMat, this.sharedCoinRimMat);
      helixToWorld(s, x, h, mesh.position);
      this.scene.add(mesh);
      this.coins.push({ mesh, lane, x, s, h, collected: false, phase: i * 0.45 });
    }
  }

  private spawnCoinArc(sCenter: number, lane: -1 | 0 | 1, count: number, peakH: number, spacing: number): void {
    const half = (count - 1) * 0.5;
    for (let i = 0; i < count; i++) {
      const t = (i - half) / Math.max(1, half);
      const h = 0.9 + (1 - t * t) * peakH;
      const s = sCenter + (i - half) * spacing;
      const x = laneOffsetX(lane, this.getDeckWidthAt(s));
      const mesh = createCoinMesh(this.sharedCoinMat, this.sharedCoinRimMat);
      helixToWorld(s, x, h, mesh.position);
      this.scene.add(mesh);
      this.coins.push({ mesh, lane, x, s, h, collected: false, phase: i * 0.5 });
    }
  }

  private pickRandomLane(): -1 | 0 | 1 {
    const v = Math.floor(Math.random() * 3) - 1;
    return v as -1 | 0 | 1;
  }

  /**
   * Returns true if s falls inside a gap or within the landing/takeoff safety buffer
   * around any gap so obstacles never appear immediately before or after a jump gap.
   */
  private isNearGap(s: number, beforeMargin = 11, afterMargin = 18): boolean {
    for (const seg of this.segments) {
      if (!seg.isGap) continue;
      const gStart = seg.sStart;
      const gEnd = seg.sStart + GAME_CONSTANTS.SEGMENT_LENGTH;
      if (s >= gStart - beforeMargin && s <= gEnd + afterMargin) {
        return true;
      }
    }
    return false;
  }

  private spawnPattern(): void {
    const s = this.nextObstacleS;
    if (this.isNearGap(s, 11, 18)) {
      this.nextObstacleS += GAME_CONSTANTS.SEGMENT_LENGTH;
      return;
    }

    const height = Math.max(0, s * GAME_CONSTANTS.HEIGHT_SCALE);
    const width = getPlatformWidthForHeight(height);
    const spacingBase = Math.max(13.5, 25.5 - Math.min(12.0, height * 0.02));
    const lanes: Array<-1 | 0 | 1> = [-1, 0, 1];

    const r = Math.random();
    this.nextPatternCount++;

    // Gentle opening: first 4 obstacles are single-lane with plenty of breathing room & guiding coins
    if (this.nextPatternCount <= 4) {
      const lane = this.pickRandomLane();
      const openLane = lanes.find((l) => l !== lane) ?? 0;
      if (this.nextPatternCount % 2 === 1) {
        this.spawnBarrel(s, lane, false);
        this.spawnCoinLine(s - 3.6, openLane, 4, 2.0);
      } else {
        this.spawnBarricade(s, lane, 1, false);
        this.spawnCoinArc(s, lane, 3, 1.85, 1.6);
      }
      this.nextObstacleS = s + spacingBase + 7;
      return;
    }

    if (r < 0.32) {
      // Single or double lane rolling barrels (single-lane only in early climb; always leaves 1 lane clear)
      const bouncer = height >= 80 && Math.random() < 0.35;
      const primaryLane = this.pickRandomLane();
      this.spawnBarrel(s, primaryLane, bouncer);
      const allowDouble = height >= 65 && Math.random() < 0.52;
      if (allowDouble) {
        const others = lanes.filter((l) => l !== primaryLane);
        const secondLane = others[Math.floor(Math.random() * others.length)];
        const openLane = others.find((l) => l !== secondLane)!;
        const secondS = s + (Math.random() < 0.5 ? 0 : 4.8);
        if (!this.isNearGap(secondS, 11, 18)) {
          this.spawnBarrel(secondS, secondLane, false);
        }
        this.spawnCoinLine(s - 3.8, openLane, 4, 2.0);
      } else {
        this.spawnCoinArc(s, primaryLane, 3, 1.85, 1.7);
      }
      this.nextObstacleS = s + spacingBase + Math.random() * 4.0;
    } else if (r < 0.56) {
      // Jumpable low barricade aligned cleanly to 1 lane (or 2 adjacent lanes higher up)
      const twoWide = height >= 50 && Math.random() < 0.48;
      if (twoWide) {
        const side = Math.random() < 0.5 ? -0.5 : 0.5;
        const arcLane: -1 | 0 | 1 = side < 0 ? -1 : 1;
        this.spawnBarricade(s, side, 2, false);
        this.spawnCoinArc(s, arcLane, 3, 1.85, 1.6);
      } else {
        const lane = this.pickRandomLane();
        this.spawnBarricade(s, lane, 1, false);
        this.spawnCoinArc(s, lane, 3, 1.85, 1.6);
      }
      this.nextObstacleS = s + spacingBase * 0.96;
    } else if (r < 0.76) {
      // Tall barricade blocking 1 lane early, or 2 adjacent lanes higher up — always leaves 1 open lane with coins
      const blockTwo = height >= 70 && Math.random() < 0.58;
      if (blockTwo) {
        const side = Math.random() < 0.5 ? -0.5 : 0.5;
        const openLane: -1 | 0 | 1 = side < 0 ? 1 : -1;
        this.spawnBarricade(s, side, 2, true);
        this.spawnCoinLine(s - 3.6, openLane, 4, 2.0, 0.92);
      } else {
        const blockedLane = this.pickRandomLane();
        const openLane = lanes.find((l) => l !== blockedLane)!;
        this.spawnBarricade(s, blockedLane, 1, true);
        this.spawnCoinLine(s - 3.6, openLane, 4, 2.0, 0.92);
      }
      this.nextObstacleS = s + spacingBase;
    } else if (r < 0.88 && height >= 95) {
      this.spawnSweeper(s, width);
      this.spawnCoinArc(s, 0, 3, 1.9, 1.6);
      this.nextObstacleS = s + spacingBase + 3;
    } else {
      const springLane = this.pickRandomLane();
      this.spawnSpringPad(s, springLane);
      this.spawnCoinArc(s + 7.5, springLane, 6, 4.75, 2.1);
      if (!this.isNearGap(s + 9.5, 11, 18)) {
        this.spawnBarrel(s + 9.5, springLane, false);
      }
      this.nextObstacleS = s + spacingBase + 10;
    }
  }

  private spawnBurst(worldX: number, worldY: number, worldZ: number, colorHex: string, count: number, spread = 5.5): void {
    const cap = this.isSoftwareGl ? Math.min(count, 5) : count;
    for (let i = 0; i < cap; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: colorHex });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.set(worldX, worldY, worldZ);
      const scale0 = 0.65 + Math.random() * 0.75;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);

      this.particles.push({
        mesh,
        vx: (Math.random() - 0.5) * spread * 2,
        vy: 1.8 + Math.random() * spread * 1.1,
        vz: (Math.random() - 0.5) * spread * 2,
        life: 0,
        maxLife: 0.36 + Math.random() * 0.32,
        scale0,
        gravity: 14,
      });
    }
  }

  private triggerFall(reason: FallReason, localKnockVx = 0, knockVy = 4.2, localKnockFwd = 0): void {
    if (this.phase === 'falling' || this.phase === 'gameover') return;
    this.phase = 'falling';
    this.fallReason = reason;
    this.fallTimer = 0;

    // Convert current helix position & local knock velocity into world-space tumble!
    helixToWorld(this.playerS, this.playerX, this.playerH, this.fallWorldPos);
    helixToWorld(this.playerS, this.playerX, 0, this.fallCamAnchor);

    const th = helixTheta(this.playerS);
    const nx = Math.cos(th);
    const nz = -Math.sin(th);
    const tx = -Math.sin(th);
    const tz = -Math.cos(th);
    this.fallWorldVel.set(
      nx * localKnockVx + tx * localKnockFwd,
      knockVy,
      nz * localKnockVx + tz * localKnockFwd,
    );

    this.tumbleSpinX = reason === 'gap' ? 4.4 : 2.8;
    this.tumbleSpinZ = reason === 'edge_left' ? 4.6 : reason === 'edge_right' ? -4.6 : 3.8;
    this.shakeIntensity = 0.55;
    this.runner.shadow.visible = false;

    if (reason === 'barrel' || reason === 'barricade' || reason === 'sweeper') {
      this.sound.playBonk();
      this.spawnBurst(this.fallWorldPos.x, this.fallWorldPos.y + 0.9, this.fallWorldPos.z, '#38bdf8', 12, 6.0);
    }
    this.sound.playFall();

    const height = Math.floor(this.playerS * GAME_CONSTANTS.HEIGHT_SCALE);
    const { updated, isNewBest } = recordFinishedRun(this.progress, {
      score: this.score,
      height,
      coins: this.coinCount,
      maxSpeed: this.maxSpeedReached * 2.4,
      reason,
    });
    this.progress = updated;
    this.isNewBest = isNewBest;
    this.emitHud(true);
  }

  private stepSimulation(dt: number): void {
    this.menuTime += dt;

    if (this.phase === 'menu') {
      this.playerS += 7.0 * dt;
      this.runCycle += dt * 9.5;
      const menuLane = Math.round(Math.sin(this.menuTime * 0.5));
      const targetMenuX = laneOffsetX(menuLane, this.getDeckWidthAt(this.playerS));
      const prevMenuX = this.playerX;
      this.playerX = THREE.MathUtils.damp(this.playerX, targetMenuX, 6.5, dt);
      this.playerVx = (this.playerX - prevMenuX) / Math.max(dt, 0.001);
      let hopH = 0;
      for (const obs of this.obstacles) {
        if (obs.kind === 'barrel' && Math.abs(obs.x - this.playerX) < 1.35) {
          const ds = obs.s - this.playerS;
          if (ds > -2.2 && ds < 3.2) {
            const u = 1 - Math.abs(ds - 0.5) / 2.7;
            if (u > 0) hopH = Math.max(hopH, Math.sin(u * Math.PI * 0.5) * 1.95);
          }
        }
      }
      this.playerH = THREE.MathUtils.damp(this.playerH, hopH, 16, dt);
      this.thrusterIntensity = hopH > 0.2 ? 0.85 : 0;

      this.maintainTrackAndObstacles(dt);
      this.updateRunnerVisuals(dt);
      this.updateAtmosphere(this.playerS * GAME_CONSTANTS.HEIGHT_SCALE);
      this.updateBackdrop(dt);

      // Centered overhead view framing all three lanes symmetrically down the curve
      helixToWorld(this.playerS - 11.8, 1.25, 9.2 + this.playerH * 0.35, this.camera.position);
      helixToWorld(this.playerS + 11.5, 0.2, 0.85 + this.playerH * 0.2, _vB);
      this.camera.lookAt(_vB);
      const menuAspect = this.camera.aspect || 1;
      const menuFov = 62 + (menuAspect < 1 ? THREE.MathUtils.clamp((1 - menuAspect) * 28, 0, 20) : 0);
      if (Math.abs(this.camera.fov - menuFov) > 0.2) {
        this.camera.fov = menuFov;
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    if (this.phase === 'paused' || this.phase === 'gameover') {
      return;
    }

    if (this.phase === 'falling') {
      this.fallTimer += dt;
      this.fallWorldVel.y -= GAME_CONSTANTS.GRAVITY * 0.62 * dt; // dramatic low-gravity orbital tumble
      this.fallWorldPos.addScaledVector(this.fallWorldVel, dt);

      this.runner.root.position.copy(this.fallWorldPos);
      this.runner.root.rotation.x += this.tumbleSpinX * dt;
      this.runner.root.rotation.z += this.tumbleSpinZ * dt;

      helixToWorld(this.playerS - 9.5, this.playerX * 0.45 + 1.8, 7.6, _vA);
      this.camera.position.lerp(_vA, 1 - Math.exp(-3.5 * dt));
      this.camera.lookAt(this.fallWorldPos);

      this.updateParticles(dt);
      this.updateBackdrop(dt);

      if (this.fallTimer >= 1.15) {
        this.phase = 'gameover';
        this.emitHud(true);
      }
      return;
    }

    // ===== Active Playing Simulation =====
    const height = Math.max(0, this.playerS * GAME_CONSTANTS.HEIGHT_SCALE);
    const targetSpeed = getTargetSpeedForHeight(height);
    this.forwardSpeed = THREE.MathUtils.damp(this.forwardSpeed, targetSpeed, 1.4, dt);
    if (this.forwardSpeed > this.maxSpeedReached) this.maxSpeedReached = this.forwardSpeed;

    this.playerS += this.forwardSpeed * dt;
    this.score += this.forwardSpeed * dt * 1.45;

    // Smooth, calm, easy-to-control 3-lane glide tracking exact painted lane center
    const segNow = this.getSegmentAt(this.playerS);
    const widthNow = segNow ? segNow.width : this.getDeckWidthAt(this.playerS);
    const targetX = laneOffsetX(this.currentLane, widthNow);
    const prevX = this.playerX;
    const turnSpeed = getTurnSpeedForHeight(height);
    this.playerX = THREE.MathUtils.damp(this.playerX, targetX, turnSpeed, dt);
    this.playerVx = (this.playerX - prevX) / Math.max(dt, 0.001);
    this.dragVelocity = THREE.MathUtils.damp(this.dragVelocity, 0, 14, dt);
    this.laneEdgeTeeter = Math.max(0, this.laneEdgeTeeter - dt);

    // Coyote time & jump buffer
    if (this.grounded) {
      this.coyoteTimer = GAME_CONSTANTS.COYOTE_TIME;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer -= dt;
      if (this.coyoteTimer > 0) {
        this.executeGroundJump();
      }
    }

    if (this.fastFallRequested && !this.grounded) {
      this.playerVy = Math.min(this.playerVy, -GAME_CONSTANTS.FAST_FALL_SPEED);
      this.fastFallRequested = false;
      this.sound.playSlam();
    }

    if (!this.grounded) {
      this.playerVy -= GAME_CONSTANTS.GRAVITY * dt;
      this.playerH += this.playerVy * dt;
      this.thrusterIntensity = this.playerVy > 0 ? Math.min(1, this.playerVy / 10) : 0.15;
    } else {
      this.thrusterIntensity = THREE.MathUtils.damp(this.thrusterIntensity, 0, 12, dt);
    }

    const seg = segNow;
    const currentWidth = widthNow;
    const isOverGap = seg ? seg.isGap : false;

    if (this.playerH <= 0) {
      if (isOverGap && this.playerH > -0.8) {
        this.grounded = false;
        this.triggerFall('gap', this.playerVx * 0.4, -1.5, this.forwardSpeed * 0.25);
        return;
      }

      if (!this.grounded && this.playerVy < -6) {
        this.sound.playLand();
        if (this.playerVy < -20) {
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.22);
          helixToWorld(this.playerS, this.playerX, 0.15, _vA);
          this.spawnBurst(_vA.x, _vA.y, _vA.z, '#7dd3fc', 7, 4.0);
        }
      }
      this.playerH = 0;
      this.playerVy = 0;
      this.grounded = true;
      this.airBoostUsed = false;
    }

    // Edge teeter feedback when pushing outward on an outer lane or running narrow high-altitude outer lanes
    if (this.grounded && this.laneEdgeTeeter > 0) {
      this.edgeDanger = this.currentLane * Math.min(1, this.laneEdgeTeeter / 0.45);
      if (Math.random() < 0.35) {
        helixToWorld(this.playerS, this.playerX, 0.1, _vA);
        this.spawnBurst(_vA.x, _vA.y, _vA.z, '#fbbf24', 1, 2.0);
      }
    } else if (this.grounded && currentWidth < 3.9 && this.currentLane !== 0) {
      this.edgeDanger = THREE.MathUtils.damp(this.edgeDanger, this.currentLane * 0.3, 8, dt);
    } else {
      this.edgeDanger = THREE.MathUtils.damp(this.edgeDanger, 0, 12, dt);
    }

    if (this.grounded) {
      this.runCycle += dt * (this.forwardSpeed * 0.72);
      const stepPhase = Math.floor(this.runCycle / Math.PI);
      if (stepPhase !== this.lastFootstepSide) {
        this.lastFootstepSide = stepPhase;
        this.sound.playFootstep(stepPhase % 2 === 0);
      }
    } else {
      this.runCycle += dt * 4.5;
    }

    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    // Personal Best gate breakthrough!
    if (this.pbArch && !this.pbPassed && this.playerS >= this.pbArchS) {
      this.pbPassed = true;
      this.recordFlash = performance.now();
      this.sound.playRecord();
      this.shakeIntensity = 0.25;
      helixToWorld(this.pbArchS, -1, 2.2, _vA);
      this.spawnBurst(_vA.x, _vA.y, _vA.z, '#fbbf24', 14, 7.2);
      helixToWorld(this.pbArchS, 1, 2.2, _vB);
      this.spawnBurst(_vB.x, _vB.y, _vB.z, '#38bdf8', 12, 7.2);
    }

    this.maintainTrackAndObstacles(dt);
    this.updateParticles(dt);
    this.updateRunnerVisuals(dt);
    this.updateAtmosphere(height);
    this.updateBackdrop(dt);
    this.updateCamera(dt);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.065) {
      this.hudEmitAccum = 0;
      this.emitHud(false);
    }
  }

  private maintainTrackAndObstacles(dt: number): void {
    const cullBehind = this.playerS - GAME_CONSTANTS.VISIBLE_SEGMENTS_BEHIND * GAME_CONSTANTS.SEGMENT_LENGTH;
    while (this.segments.length > 0 && this.segments[0].sStart + GAME_CONSTANTS.SEGMENT_LENGTH < cullBehind) {
      const old = this.segments.shift()!;
      old.visual.group.visible = false;
      this.segmentPool.push(old.visual);
    }

    const targetAheadS = this.playerS + GAME_CONSTANTS.VISIBLE_SEGMENTS_AHEAD * GAME_CONSTANTS.SEGMENT_LENGTH;
    while (this.nextSegmentIndex * GAME_CONSTANTS.SEGMENT_LENGTH < targetAheadS) {
      this.spawnNextSegment();
    }

    if (this.phase === 'playing') {
      while (this.nextObstacleS < this.playerS + 108) {
        this.spawnPattern();
      }
    } else if (this.phase === 'menu' && this.obstacles.length < 3) {
      const sSpawn = Math.max(this.nextObstacleS, this.playerS + 44 + Math.random() * 14);
      this.spawnBarrel(sSpawn, this.pickRandomLane(), Math.random() < 0.35);
      this.nextObstacleS = sSpawn + 18;
    }

    const pHalfW = GAME_CONSTANTS.PLAYER_HALF_WIDTH;
    const pHeight = 1.7;

    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i];
      const th = helixTheta(obs.s);

      const wAt = this.getDeckWidthAt(obs.s);
      const laneW = laneSpacing(wAt);

      if (obs.kind === 'barrel') {
        obs.s -= obs.speedDown * dt;
        const wBarrel = this.getDeckWidthAt(obs.s);
        obs.x = laneOffsetX(obs.lane, wBarrel);
        const barrelScale = Math.max(0.68, Math.min(1.0, laneSpacing(wBarrel) / 1.8));
        obs.mesh.scale.setScalar(barrelScale);
        obs.bouncePhase += dt * 5.2;
        if (obs.bouncer) {
          obs.h = obs.halfW * barrelScale + Math.abs(Math.sin(obs.bouncePhase)) * 1.25;
        } else {
          obs.h = obs.halfW * barrelScale;
        }

        const bSeg = this.getSegmentAt(obs.s);
        if (bSeg && bSeg.isGap && obs.h < 0.72) {
          this.scene.remove(obs.mesh);
          this.scene.remove(obs.shadow);
          this.obstacles.splice(i, 1);
          continue;
        }

        helixToWorld(obs.s, obs.x, obs.h, obs.mesh.position);
        // Align drum tangent to spiral & spin forward down toward runner!
        const rollAngle = (obs.s * -1.15) / obs.halfW;
        obs.mesh.rotation.set(rollAngle, th, 0);
      } else if (obs.kind === 'sweeper') {
        obs.sweepAmp = laneW;
        obs.sweepPhase += dt * obs.sweepFreq;
        obs.x = obs.sweepCenter + Math.sin(obs.sweepPhase) * obs.sweepAmp;
        helixToWorld(obs.s, obs.x, 0, obs.mesh.position);
        obs.mesh.rotation.set(GAME_CONSTANTS.SLOPE_ANGLE, th + obs.sweepPhase * 2.5, 0);
      } else if (obs.kind === 'barricade_low' || obs.kind === 'barricade_tall') {
        obs.x = laneOffsetX(obs.lane, wAt);
        const curW = obs.laneSpan * laneW * 0.9;
        obs.halfW = curW * 0.48;
        obs.mesh.scale.x = curW / Math.max(0.1, obs.baseWidth);
        helixToWorld(obs.s, obs.x, 0, obs.mesh.position);
        obs.mesh.rotation.set(GAME_CONSTANTS.SLOPE_ANGLE, th, 0);
      } else {
        obs.x = laneOffsetX(obs.lane, wAt);
        helixToWorld(obs.s, obs.x, 0, obs.mesh.position);
        obs.mesh.rotation.set(GAME_CONSTANTS.SLOPE_ANGLE, th, 0);
      }

      if (obs.kind !== 'spring') {
        const sScale = Math.max(0.45, 1 - Math.max(0, obs.h - 0.5) * 0.25);
        helixToWorld(obs.s, obs.x, 0.04, obs.shadow.position);
        obs.shadow.scale.setScalar(sScale);
        obs.shadow.rotation.set(-Math.PI / 2 + GAME_CONSTANTS.SLOPE_ANGLE, th, 0);
      }

      if (obs.s < this.playerS - 18) {
        this.scene.remove(obs.mesh);
        this.scene.remove(obs.shadow);
        this.obstacles.splice(i, 1);
        continue;
      }

      if (this.phase !== 'playing') continue;

      const ds = Math.abs(obs.s - this.playerS);
      const dx = Math.abs(obs.x - this.playerX);

      if (obs.kind === 'spring') {
        if (!obs.triggered && ds < obs.halfS + 0.45 && dx < Math.max(0.42, laneW * 0.55) && this.playerH < 0.65) {
          obs.triggered = true;
          this.playerVy = GAME_CONSTANTS.SPRING_VELOCITY;
          this.playerH = Math.max(this.playerH, 0.2);
          this.grounded = false;
          this.thrusterIntensity = 1.2;
          this.score += 50;
          this.sound.playSpring();
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.16);
          const plate = obs.mesh.getObjectByName('springPlate');
          if (plate) plate.position.y = 0.42;
          helixToWorld(obs.s, obs.x, 0.35, _vA);
          this.spawnBurst(_vA.x, _vA.y, _vA.z, '#38bdf8', 10, 5.2);
        }
        continue;
      }

      // Fair 3-lane lateral threshold so running in an adjacent lane never clips a neighbor obstacle
      const hitHalfW =
        obs.kind === 'barricade_low' || obs.kind === 'barricade_tall'
          ? obs.halfW + Math.min(pHalfW, laneW * 0.16)
          : obs.kind === 'sweeper'
            ? obs.halfW + pHalfW * 0.85
            : Math.min(obs.halfW + pHalfW * 0.72, laneW * 0.52);

      if (ds < obs.halfS + 0.34 && dx < hitHalfW) {
        const playerBottom = this.playerH;
        const playerTop = this.playerH + pHeight;
        const obsTop = obs.kind === 'barrel' ? obs.h + obs.halfW * 0.84 : obs.height - 0.1;
        const obsBottom = obs.kind === 'barrel' ? obs.h - obs.halfW : 0;

        if (playerBottom < obsTop && playerTop > obsBottom + 0.15) {
          const knockSide = this.playerX >= obs.x ? 1 : -1;
          const knockForce = obs.kind === 'sweeper' ? 7.6 : 5.0;
          this.triggerFall(
            obs.kind === 'barrel'
              ? 'barrel'
              : obs.kind === 'sweeper'
                ? 'sweeper'
                : 'barricade',
            knockSide * knockForce,
            5.6,
            -2.0,
          );
          return;
        }
      }

      if (!obs.passed && obs.s < this.playerS - 0.9 && dx < obs.halfW + 0.9 && this.playerH > 0.65) {
        obs.passed = true;
        this.score += 25;
      }
    }

    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      if (c.s < this.playerS - 12 || c.collected) {
        this.scene.remove(c.mesh);
        this.coins.splice(i, 1);
        continue;
      }
      c.x = laneOffsetX(c.lane, this.getDeckWidthAt(c.s));
      c.phase += dt * 4.2;
      c.mesh.rotation.y = c.phase;
      helixToWorld(c.s, c.x, c.h + Math.sin(c.phase * 0.9) * 0.1, c.mesh.position);

      if (this.phase === 'playing') {
        const ds = Math.abs(c.s - this.playerS);
        const dx = Math.abs(c.x - this.playerX);
        const dh = Math.abs(c.h - (this.playerH + 0.85));
        if (ds < 1.1 && dx < Math.max(0.75, laneSpacing(this.getDeckWidthAt(c.s)) * 0.56) && dh < 1.25) {
          c.collected = true;
          this.coinCount += 1;
          this.combo += 1;
          this.comboTimer = 2.6;
          this.score += 10 + Math.min(this.combo, 10) * 2;
          this.sound.playCoin(this.combo);
          helixToWorld(c.s, c.x, c.h, _vA);
          this.spawnBurst(_vA.x, _vA.y, _vA.z, '#fde047', 4, 3.2);
        }
      }
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const t = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(p.scale0 * t);
    }
  }

  private updateRunnerVisuals(dt: number): void {
    const th = helixTheta(this.playerS);
    helixToWorld(this.playerS, this.playerX, this.playerH, this.runner.root.position);
    this.runner.root.rotation.order = 'YXZ';
    this.runner.root.rotation.set(0, th, 0);

    const seg = this.getSegmentAt(this.playerS);
    const showShadow = !seg || !seg.isGap;
    this.runner.shadow.visible = showShadow && this.phase !== 'falling' && this.phase !== 'gameover';
    if (this.runner.shadow.visible) {
      helixToWorld(this.playerS, this.playerX, 0.04, this.runner.shadow.position);
      this.runner.shadow.rotation.order = 'YXZ';
      this.runner.shadow.rotation.set(-Math.PI / 2 + GAME_CONSTANTS.SLOPE_ANGLE, th, 0);
      const s = Math.max(0.42, 1 - this.playerH * 0.14);
      this.runner.shadow.scale.setScalar(s);
    }

    const steerRoll = THREE.MathUtils.clamp(-(this.playerVx + this.dragVelocity * 0.45) * 0.036, -0.32, 0.32);
    const teeterWobble =
      Math.abs(this.edgeDanger) > 0.35
        ? Math.sin(performance.now() * 0.025) * 0.14 * Math.abs(this.edgeDanger)
        : 0;
    this.runner.bodyTilt.rotation.z = THREE.MathUtils.damp(
      this.runner.bodyTilt.rotation.z,
      steerRoll + teeterWobble,
      14,
      dt || 0.016,
    );
    this.runner.bodyTilt.rotation.x = THREE.MathUtils.damp(
      this.runner.bodyTilt.rotation.x,
      this.grounded ? 0.18 : this.playerVy > 0 ? -0.14 : 0.24,
      10,
      dt || 0.016,
    );

    if (this.grounded) {
      const swing = Math.sin(this.runCycle);
      this.runner.legL.rotation.x = swing * 0.88;
      this.runner.legR.rotation.x = -swing * 0.88;
      this.runner.armL.rotation.x = -swing * 0.82;
      this.runner.armR.rotation.x = swing * 0.82;
      this.runner.armL.rotation.z = Math.abs(this.edgeDanger) > 0.4 ? 0.9 : 0.16;
      this.runner.armR.rotation.z = Math.abs(this.edgeDanger) > 0.4 ? -0.9 : -0.16;
      this.runner.torso.position.y = 0.88 + Math.abs(Math.cos(this.runCycle)) * 0.09;
    } else {
      this.runner.legL.rotation.x = 0.62;
      this.runner.legR.rotation.x = -0.38;
      this.runner.armL.rotation.x = -0.78;
      this.runner.armR.rotation.x = -0.5;
      this.runner.armL.rotation.z = 0.32;
      this.runner.armR.rotation.z = -0.32;
      this.runner.torso.position.y = 0.88;
    }

    // Thruster flame cones glow cyan during jumps/boosts
    const glowMatL = this.runner.thrusterGlowL.material as THREE.MeshBasicMaterial;
    const glowMatR = this.runner.thrusterGlowR.material as THREE.MeshBasicMaterial;
    const flicker = 0.8 + Math.sin(performance.now() * 0.06) * 0.2;
    glowMatL.opacity = Math.min(0.95, this.thrusterIntensity * flicker);
    glowMatR.opacity = Math.min(0.95, this.thrusterIntensity * flicker);
    const fScale = 0.5 + this.thrusterIntensity * 0.85 * flicker;
    this.runner.thrusterGlowL.scale.set(1, fScale, 1);
    this.runner.thrusterGlowR.scale.set(1, fScale, 1);

    // Floating tether ribbon trail
    const t = performance.now() * 0.014;
    this.runner.scarfSeg1.rotation.x = 0.1 + Math.sin(t) * 0.15;
    this.runner.scarfSeg1.rotation.y = Math.sin(t * 0.8) * 0.2 + this.playerVx * 0.02;
    this.runner.scarfSeg2.rotation.x = -0.05 + Math.sin(t - 1.1) * 0.26;
    this.runner.scarfSeg2.position.y = 0.67 + Math.sin(t - 0.8) * 0.07;
  }

  private updateCamera(dt: number): void {
    const speedRatio = THREE.MathUtils.clamp(
      (this.forwardSpeed - GAME_CONSTANTS.BASE_SPEED) /
        (GAME_CONSTANTS.MAX_SPEED - GAME_CONSTANTS.BASE_SPEED),
      0,
      1,
    );

    // Centered overhead camera spanning all 3 lanes symmetrically; outward offset counters spiral curve sagitta
    const th = helixTheta(this.playerS);
    const wy = groundY(this.playerS);
    const camDist = 11.8 + speedRatio * 1.0;
    this.camS = this.playerS - camDist;
    this.camX = THREE.MathUtils.damp(this.camX, 1.25, 10, dt);
    this.camH = THREE.MathUtils.damp(this.camH, 9.2 + this.playerH * 0.35, 8.5, dt);

    helixToWorld(this.camS, this.camX, this.camH, _vA);

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeIntensity > 0.005) {
      shakeX = (Math.random() - 0.5) * this.shakeIntensity;
      shakeY = (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, 0, 9.5, dt);
    }

    this.camera.position.set(_vA.x + shakeX, _vA.y + shakeY, _vA.z);

    this.camLookX = THREE.MathUtils.damp(this.camLookX, 0.2, 11, dt);
    helixToWorld(this.playerS + 11.5, this.camLookX, 0.85 + this.playerH * 0.2, _vB);
    this.camera.lookAt(_vB);

    const targetRoll = THREE.MathUtils.clamp(-this.playerVx * 0.005 - this.edgeDanger * 0.015, -0.03, 0.03);
    this.camRoll = THREE.MathUtils.damp(this.camRoll, targetRoll, 9, dt);
    this.camera.rotation.z += this.camRoll;

    // Widen vertical FOV on portrait/narrow screens so both outer lanes stay completely in view
    const aspect = this.camera.aspect || 1;
    const portraitBoost = aspect < 1 ? THREE.MathUtils.clamp((1 - aspect) * 28, 0, 20) : 0;
    const targetFov = 62 + portraitBoost + speedRatio * 5;
    if (Math.abs(this.camFov - targetFov) > 0.05) {
      this.camFov = THREE.MathUtils.damp(this.camFov, targetFov, 4.5, dt);
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    // Orbit directional sunlight with the player so the astronaut & spiral stay crisply lit at all angles!
    this.keyLight.position.set(
      Math.cos(th + 0.6) * 42,
      wy + 34,
      -Math.sin(th + 0.6) * 42,
    );
    helixToWorld(this.playerS + 4, this.playerX, 0, this.keyLight.target.position);
  }

  private updateAtmosphere(height: number): void {
    const t = THREE.MathUtils.clamp(height / 700, 0, 1);
    this.sky.material.uniforms.uTopColor.value.copy(_cTopA).lerp(_cTopB, t);
    this.sky.material.uniforms.uMidColor.value.copy(_cMidA).lerp(_cMidB, t);
    this.sky.material.uniforms.uHorizonColor.value.copy(_cHorA).lerp(_cHorB, t);

    const py = groundY(this.playerS);
    this.sky.mesh.position.set(0, py, 0);
    this.starfield.position.set(0, py, 0);
  }

  private updateBackdrop(dt: number): void {
    const py = groundY(this.playerS);

    // Keep central orbital station core spanning continuously past the player's vertical position
    // Offset vertically in ring multiples (22m) so docking rings never visually slide/pop!
    const snapY = Math.floor(py / 22) * 22;
    this.stationCore.group.position.set(0, snapY, 0);
    this.stationCore.spinner.rotation.y += dt * 0.22;
    this.stationCore.solarWings.rotation.y -= dt * 0.08;

    // Giant Earth gently rotates below your rising spiral orbit!
    this.earth.position.set(-42, py - 188 - Math.min(34, py * 0.04), -36);
    this.earth.rotation.y += dt * 0.018;
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.stepSimulation(dt);
    if (!this.webglError) {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = window.requestAnimationFrame(this.tick);
    }
  };

  private emitHud(force: boolean): void {
    if (this.disposed) return;
    if (!force && !this.onHudUpdate) return;
    const height = Math.floor(Math.max(0, this.playerS * GAME_CONSTANTS.HEIGHT_SCALE));
    const width = getPlatformWidthForHeight(height);
    const tier = getTierForHeight(height);

    this.onHudUpdate({
      phase: this.phase,
      score: Math.floor(this.score),
      height,
      coins: this.coinCount,
      combo: this.combo,
      speedKmh: Math.round(this.forwardSpeed * 2.4),
      platformWidth: width,
      startWidth: GAME_CONSTANTS.START_WIDTH,
      minWidth: GAME_CONSTANTS.MIN_WIDTH,
      tierName: tier.name,
      tierColor: tier.color,
      edgeDanger: this.edgeDanger,
      bestScore: Math.max(this.progress.bestScore, this.phase === 'playing' ? Math.floor(this.score) : 0),
      bestHeight: this.progress.bestHeight,
      beatRecord: this.pbPassed,
      recordFlash: this.recordFlash,
      fallReason: this.fallReason,
      isNewBest: this.isNewBest,
      soundEnabled: this.progress.soundEnabled,
      recentRuns: this.progress.recentRuns,
      totalRuns: this.progress.totalRuns,
      webglError: this.webglError,
    });
  }

  dispose(): void {
    this.disposed = true;
    window.cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);

    if (this.renderer?.domElement) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
      this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);
      if (this.renderer.domElement.parentNode === this.container) {
        this.container.removeChild(this.renderer.domElement);
      }
    }

    this.clearEntities();
    this.textures?.dispose();
    this.envRT?.dispose();
    this.sharedDeckMat?.dispose();
    this.sharedGirderMat?.dispose();
    this.sharedSteelDarkMat?.dispose();
    this.sharedRailGlowMat?.dispose();
    this.sharedLaneGlowMat?.dispose();
    this.sharedCoinMat?.dispose();
    this.sharedCoinRimMat?.dispose();
    this.shadowMatShared?.dispose();
    this.particleGeo?.dispose();
    this.sound.dispose();
    this.renderer?.dispose();
  }
}
