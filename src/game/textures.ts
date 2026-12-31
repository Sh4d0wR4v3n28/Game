import * as THREE from 'three';

export interface ProceduralTexturePack {
  deckMap: THREE.CanvasTexture;
  deckBump: THREE.CanvasTexture;
  girderMap: THREE.CanvasTexture;
  barrelMap: THREE.CanvasTexture;
  barrelBump: THREE.CanvasTexture;
  hazardMap: THREE.CanvasTexture;
  springMap: THREE.CanvasTexture;
  earthMap: THREE.CanvasTexture;
  stationCoreMap: THREE.CanvasTexture;
  solarPanelMap: THREE.CanvasTexture;
  shadowBlob: THREE.CanvasTexture;
  bannerMap: THREE.CanvasTexture;
  dispose: () => void;
}

function finalizeColorTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  wrapS: THREE.Wrapping = THREE.RepeatWrapping,
  wrapT: THREE.Wrapping = THREE.RepeatWrapping,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.needsUpdate = true;
  return tex;
}

function finalizeDataTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  wrapS: THREE.Wrapping = THREE.RepeatWrapping,
  wrapT: THREE.Wrapping = THREE.RepeatWrapping,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = anisotropy;
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Aerospace titanium deck plating with subtle panel grooves, glowing cyan center
 * guide dashes, and high-contrast amber/obsidian outer edge hazard strips.
 */
function createDeckTextures(anisotropy: number): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const bCanvas = document.createElement('canvas');
  bCanvas.width = 512;
  bCanvas.height = 512;
  const bctx = bCanvas.getContext('2d')!;

  // Clean brushed titanium-slate surface
  const bgGrad = ctx.createLinearGradient(0, 0, 512, 0);
  bgGrad.addColorStop(0, '#334155');
  bgGrad.addColorStop(0.18, '#475569');
  bgGrad.addColorStop(0.5, '#52637a');
  bgGrad.addColorStop(0.82, '#475569');
  bgGrad.addColorStop(1, '#334155');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 512, 512);

  bctx.fillStyle = '#8e8e8e';
  bctx.fillRect(0, 0, 512, 512);

  // Brushed horizontal micro-grain
  for (let i = 0; i < 160; i++) {
    const y = Math.random() * 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(15,23,42,0.06)';
    ctx.fillRect(0, y, 512, 1.5);
  }

  // Three clearly separated running lanes across the full width (edges at 1/3 and 2/3)
  const rowCount = 4;
  const rowH = 512 / rowCount;
  const stripeW = 28;
  const usableLeft = stripeW;
  const usableRight = 512 - stripeW;
  const usableW = usableRight - usableLeft;
  const laneW = usableW / 3;

  // Subtle alternating lane surface tints so all 3 lines read instantaneously
  for (let lane = 0; lane < 3; lane++) {
    const lx = usableLeft + lane * laneW;
    ctx.fillStyle = lane === 1 ? '#5b6f8a' : '#415269';
    ctx.fillRect(lx, 0, laneW, 512);

    // Subtle non-slip ribs inside each lane
    for (let r = 0; r < rowCount; r++) {
      const y = r * rowH;
      for (let s = 22; s < rowH - 18; s += 20) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
        ctx.fillRect(lx + 10, y + s, laneW - 20, 4);
        bctx.fillStyle = '#b4b4b4';
        bctx.fillRect(lx + 10, y + s, laneW - 20, 3);
      }
    }

    // Crisp recessed center dashes inside each of the 3 lanes
    const cx = lx + laneW * 0.5;
    ctx.fillStyle = lane === 1 ? 'rgba(125, 211, 252, 0.72)' : 'rgba(226, 232, 240, 0.55)';
    for (let y = 20; y < 512; y += 64) {
      ctx.beginPath();
      ctx.roundRect(cx - 5, y, 10, 28, 5);
      ctx.fill();
    }
  }

  // Re-draw horizontal hull plate seams across the 3 lanes
  for (let r = 0; r < rowCount; r++) {
    const y = r * rowH;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(usableLeft, y, usableW, 4);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.18)';
    ctx.fillRect(usableLeft, y + 4, usableW, 2);
  }

  // Bright cyan glowing lane divider rails at 1/3 and 2/3 width
  for (const div of [1, 2]) {
    const dx = usableLeft + div * laneW;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(dx - 8, 0, 16, 512);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(dx - 4.5, 0, 9, 512);
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(dx - 1.5, 0, 3, 512);
    bctx.fillStyle = '#d8d8d8';
    bctx.fillRect(dx - 6, 0, 12, 512);
  }

  // High-contrast safety-amber / obsidian outer drop-off curbs
  const drawEdgeHazard = (x0: number) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, 0, stripeW, 512);
    ctx.clip();
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(x0, 0, stripeW, 512);
    ctx.fillStyle = '#0f172a';
    for (let y = -64; y < 576; y += 48) {
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x0 + stripeW, y + 24);
      ctx.lineTo(x0 + stripeW, y + 48);
      ctx.lineTo(x0, y + 24);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };
  drawEdgeHazard(0);
  drawEdgeHazard(512 - stripeW);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(stripeW, 0, 4, 512);
  ctx.fillRect(512 - stripeW - 4, 0, 4, 512);

  return {
    map: finalizeColorTexture(canvas, anisotropy, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping),
    bump: finalizeDataTexture(bCanvas, anisotropy, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping),
  };
}

function createGirderTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#f1f5f9');
  grad.addColorStop(0.22, '#cbd5e1');
  grad.addColorStop(0.75, '#94a3b8');
  grad.addColorStop(1, '#475569');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  // Orange NASA-inspired accent stripe
  ctx.fillStyle = '#f97316';
  ctx.fillRect(0, 52, 256, 18);

  // Panel rivets
  for (let x = 20; x < 256; x += 32) {
    for (const y of [14, 114]) {
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(x, y, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x - 1, y - 1, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return finalizeColorTexture(canvas, anisotropy, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping);
}

/**
 * Pressurized rolling orbital cargo / fuel drum texture.
 */
function createBarrelTextures(anisotropy: number): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const bCanvas = document.createElement('canvas');
  bCanvas.width = 256;
  bCanvas.height = 256;
  const bctx = bCanvas.getContext('2d')!;

  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#8e8e8e';
  bctx.fillRect(0, 0, 256, 256);

  // Metallic tank panels
  for (let x = 0; x < 256; x += 32) {
    ctx.fillStyle = x % 64 === 0 ? '#cbd5e1' : '#e2e8f0';
    ctx.fillRect(x, 0, 32, 256);
    ctx.fillStyle = '#475569';
    ctx.fillRect(x, 0, 2, 256);
    bctx.fillStyle = '#252525';
    bctx.fillRect(x, 0, 3, 256);
  }

  // Bold safety-orange pressurized hazard belly band
  ctx.fillStyle = '#ea580c';
  ctx.fillRect(0, 96, 256, 64);
  ctx.fillStyle = '#0f172a';
  for (let x = -32; x < 288; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 114);
    ctx.lineTo(x + 18, 114);
    ctx.lineTo(x + 6, 142);
    ctx.lineTo(x - 12, 142);
    ctx.closePath();
    ctx.fill();
  }

  return {
    map: finalizeColorTexture(canvas, anisotropy),
    bump: finalizeDataTexture(bCanvas, anisotropy),
  };
}

function createHazardTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 64);

  ctx.fillStyle = '#f97316';
  for (let x = -64; x < 320; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 24, 0);
    ctx.lineTo(x + 6, 64);
    ctx.lineTo(x - 18, 64);
    ctx.closePath();
    ctx.fill();
  }

  return finalizeColorTexture(canvas, anisotropy);
}

function createSpringTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 130);
  grad.addColorStop(0, '#0ea5e9');
  grad.addColorStop(0.55, '#0369a1');
  grad.addColorStop(1, '#0f172a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(128, 128, 108, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#fef08a';
  for (const offset of [68, 128]) {
    ctx.beginPath();
    ctx.moveTo(58, offset + 48);
    ctx.lineTo(128, offset - 6);
    ctx.lineTo(198, offset + 48);
    ctx.lineTo(198, offset + 72);
    ctx.lineTo(128, offset + 18);
    ctx.lineTo(58, offset + 72);
    ctx.closePath();
    ctx.fill();
  }

  return finalizeColorTexture(canvas, anisotropy, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
}

/**
 * Swirling oceanic Earth canvas map for the giant planet floating below the orbital spiral.
 */
function createEarthTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const ocean = ctx.createLinearGradient(0, 0, 0, 256);
  ocean.addColorStop(0, '#93c5fd');
  ocean.addColorStop(0.18, '#0284c7');
  ocean.addColorStop(0.5, '#0369a1');
  ocean.addColorStop(0.82, '#0284c7');
  ocean.addColorStop(1, '#bae6fd');
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, 512, 256);

  // Soft stylized continents
  const lands = [
    [95, 110, 58, 34, 0.3],
    [150, 158, 36, 42, -0.2],
    [280, 96, 72, 36, -0.1],
    [320, 150, 48, 38, 0.25],
    [420, 130, 52, 28, -0.15],
  ];
  for (const [cx, cy, rx, ry, rot] of lands) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4d7c0f';
    ctx.beginPath();
    ctx.ellipse(rx * 0.2, -ry * 0.15, rx * 0.55, ry * 0.45, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Soft atmospheric swirling clouds
  ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
  for (let i = 0; i < 42; i++) {
    const cx = Math.random() * 512;
    const cy = 20 + Math.random() * 216;
    const rw = 20 + Math.random() * 55;
    const rh = 6 + Math.random() * 14;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rw, rh, (Math.random() - 0.5) * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeColorTexture(canvas, anisotropy, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping);
}

/**
 * Brushed white spacecraft station core cladding with orange mission rings and glowing viewport bays.
 */
function createStationCoreTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#dbeafe';
  ctx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y += 64) {
    ctx.fillStyle = y % 128 === 0 ? '#e2e8f0' : '#cbd5e1';
    ctx.fillRect(0, y, 512, 64);
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, y, 512, 4);
  }

  for (let x = 0; x < 512; x += 64) {
    ctx.fillStyle = 'rgba(51,65,85,0.28)';
    ctx.fillRect(x, 0, 3, 512);
  }

  // Orange orbital ring bands
  ctx.fillStyle = '#f97316';
  ctx.fillRect(0, 122, 512, 18);
  ctx.fillRect(0, 378, 512, 18);

  // Warm/cyan pressurized porthole windows
  for (let y = 32; y < 512; y += 128) {
    for (let x = 32; x < 512; x += 64) {
      ctx.fillStyle = x % 128 === 32 ? '#38bdf8' : '#fef08a';
      ctx.beginPath();
      ctx.roundRect(x - 10, y - 6, 20, 12, 5);
      ctx.fill();
    }
  }

  return finalizeColorTexture(canvas, anisotropy, THREE.RepeatWrapping, THREE.RepeatWrapping);
}

function createSolarPanelTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(0, 0, 256, 128);

  ctx.strokeStyle = '#60a5fa';
  ctx.lineWidth = 2;
  for (let x = 0; x <= 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  for (let y = 0; y <= 128; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 122);

  return finalizeColorTexture(canvas, anisotropy, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
}

function createShadowBlobTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0, 'rgba(2, 6, 23, 0.72)');
  grad.addColorStop(0.55, 'rgba(2, 6, 23, 0.28)');
  grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createBannerTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(0, 0, 512, 128);

  const sq = 16;
  for (let x = 0; x < 512; x += sq) {
    if ((x / sq) % 2 === 0) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(x, 0, sq, sq);
      ctx.fillRect(x, 128 - sq, sq, sq);
    }
  }

  ctx.fillStyle = '#0f172a';
  ctx.font = '800 54px "Archivo", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PERSONAL BEST', 256, 66);

  return finalizeColorTexture(canvas, anisotropy, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
}

export function createTexturePack(maxAnisotropy: number): ProceduralTexturePack {
  const deck = createDeckTextures(maxAnisotropy);
  const girderMap = createGirderTexture(maxAnisotropy);
  const barrel = createBarrelTextures(maxAnisotropy);
  const hazardMap = createHazardTexture(maxAnisotropy);
  const springMap = createSpringTexture(maxAnisotropy);
  const earthMap = createEarthTexture(maxAnisotropy);
  const stationCoreMap = createStationCoreTexture(maxAnisotropy);
  const solarPanelMap = createSolarPanelTexture(maxAnisotropy);
  const shadowBlob = createShadowBlobTexture();
  const bannerMap = createBannerTexture(maxAnisotropy);

  return {
    deckMap: deck.map,
    deckBump: deck.bump,
    girderMap,
    barrelMap: barrel.map,
    barrelBump: barrel.bump,
    hazardMap,
    springMap,
    earthMap,
    stationCoreMap,
    solarPanelMap,
    shadowBlob,
    bannerMap,
    dispose: () => {
      deck.map.dispose();
      deck.bump.dispose();
      girderMap.dispose();
      barrel.map.dispose();
      barrel.bump.dispose();
      hazardMap.dispose();
      springMap.dispose();
      earthMap.dispose();
      stationCoreMap.dispose();
      solarPanelMap.dispose();
      shadowBlob.dispose();
      bannerMap.dispose();
    },
  };
}
