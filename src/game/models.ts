import * as THREE from 'three';
import { GAME_CONSTANTS } from './types';
import type { ProceduralTexturePack } from './textures';

export interface RunnerRig {
  root: THREE.Group;
  bodyTilt: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  scarfSeg1: THREE.Mesh;
  scarfSeg2: THREE.Mesh;
  thrusterGlowL: THREE.Mesh;
  thrusterGlowR: THREE.Mesh;
  shadow: THREE.Mesh;
}

export interface SkyDomeBundle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
}

export interface StationCoreBundle {
  group: THREE.Group;
  spinner: THREE.Group;
  solarWings: THREE.Group;
}

/**
 * Deep orbital cosmos sky dome with a radiant cyan-to-gold Earth limb glow
 * hugging the horizon below and a crisp orbital sun.
 */
export function createSkyDome(): SkyDomeBundle {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTopColor: { value: new THREE.Color('#040817') },
      uMidColor: { value: new THREE.Color('#0b1a3b') },
      uHorizonColor: { value: new THREE.Color('#2563a8') },
      uLimbColor: { value: new THREE.Color('#7dd3fc') },
      uBottomColor: { value: new THREE.Color('#082f49') },
      uSunDir: { value: new THREE.Vector3(0.55, 0.28, -0.78).normalize() },
      uSunColor: { value: new THREE.Color('#fff5d6') },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uLimbColor;
      uniform vec3 uBottomColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      varying vec3 vWorldPos;

      void main() {
        vec3 d = normalize(vWorldPos);
        float h = d.y;

        vec3 col = mix(uHorizonColor, uMidColor, smoothstep(-0.04, 0.26, h));
        col = mix(col, uTopColor, smoothstep(0.22, 0.78, h));
        col = mix(col, uBottomColor, smoothstep(-0.08, -0.58, h));

        // Glowing sunlit Earth atmospheric limb arc
        float limb = exp(-abs(h + 0.06) * 14.0);
        col += uLimbColor * limb * 0.42;

        // Crisp sun disc + gentle corona bloom
        float sunAmt = max(dot(d, uSunDir), 0.0);
        col += uSunColor * pow(sunAmt, 12.0) * 0.26;
        col += uSunColor * pow(sunAmt, 240.0) * 1.4;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const geo = new THREE.SphereGeometry(320, 32, 20);
  const mesh = new THREE.Mesh(geo, material);
  return { mesh, material };
}

/**
 * Multi-hue crisp orbital starfield enveloping the spiral ascent.
 */
export function createStarfield(count = 1400): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const r = 135 + Math.random() * 140;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const pick = Math.random();
    if (pick < 0.65) c.set('#f8fafc');
    else if (pick < 0.85) c.set('#bae6fd');
    else c.set('#fde68a');
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: 1.05,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return points;
}

/**
 * Giant sunlit Earth floating dramatically beneath the spiral orbital tower.
 */
export function createEarthPlanet(textures: ProceduralTexturePack): THREE.Group {
  const group = new THREE.Group();

  const planetMat = new THREE.MeshStandardMaterial({
    map: textures.earthMap,
    roughness: 0.72,
    metalness: 0.08,
  });
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(148, 42, 28), planetMat);
  sphere.rotation.z = 0.24;
  group.add(sphere);

  // Soft translucent cyan atmospheric halo shell
  const atmoMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.2,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(155, 36, 24), atmoMat);
  group.add(atmo);

  return group;
}

/**
 * Towering central orbital station core rising through the middle of the spiral.
 * Solar wings and habitat rings stay safely inside r < HELIX_RADIUS - 7.5.
 */
export function createOrbitalCoreSpire(textures: ProceduralTexturePack): StationCoreBundle {
  const group = new THREE.Group();

  textures.stationCoreMap.repeat.set(3, 10);
  const coreMat = new THREE.MeshStandardMaterial({
    map: textures.stationCoreMap,
    emissive: '#38bdf8',
    emissiveMap: textures.stationCoreMap,
    emissiveIntensity: 0.14,
    roughness: 0.42,
    metalness: 0.52,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: '#64748b',
    roughness: 0.32,
    metalness: 0.85,
  });
  const orangeMat = new THREE.MeshStandardMaterial({
    color: '#f97316',
    roughness: 0.36,
    metalness: 0.35,
  });
  const cyanGlowMat = new THREE.MeshStandardMaterial({
    color: '#7dd3fc',
    emissive: '#0ea5e9',
    emissiveIntensity: 1.0,
    roughness: 0.2,
  });
  const solarMat = new THREE.MeshPhysicalMaterial({
    map: textures.solarPanelMap,
    roughness: 0.22,
    metalness: 0.65,
    clearcoat: 0.65,
  });

  // Main towering cylindrical station spine (centered at origin X=0, Z=0)
  const coreColumn = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.8, 280, 28, 1), coreMat);
  group.add(coreColumn);

  // Structural docking collar rings & luminous telemetry bands every 22m
  for (let y = -110; y <= 110; y += 22) {
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(9.6, 9.6, 2.8, 24), steelMat);
    collar.position.y = y;
    group.add(collar);

    const glowRing = new THREE.Mesh(new THREE.TorusGeometry(9.75, 0.36, 10, 32), cyanGlowMat);
    glowRing.rotation.x = Math.PI / 2;
    glowRing.position.y = y;
    group.add(glowRing);

    const trimRing = new THREE.Mesh(new THREE.TorusGeometry(8.45, 0.45, 10, 28), orangeMat);
    trimRing.rotation.x = Math.PI / 2;
    trimRing.position.y = y + 9;
    group.add(trimRing);
  }

  // Slowly spinning outer habitat ring truss (safely clear of the spiral walkway)
  const spinner = new THREE.Group();
  const habRing = new THREE.Mesh(new THREE.TorusGeometry(15.2, 1.35, 14, 42), steelMat);
  habRing.rotation.x = Math.PI / 2;
  spinner.add(habRing);

  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2;
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 15.2, 10), steelMat);
    spoke.rotation.z = Math.PI / 2;
    spoke.rotation.y = ang;
    spoke.position.set(Math.cos(ang) * 7.6, 0, -Math.sin(ang) * 7.6);
    spinner.add(spoke);
  }
  spinner.position.y = -24;
  group.add(spinner);

  // Compact glowing golden-framed solar array fins extending cleanly between loops
  const solarWings = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    const wing = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.22, 4.2), solarMat);
    wing.position.set(Math.cos(ang) * 13.5, (i % 2 === 0 ? 1 : -1) * 32, -Math.sin(ang) * 13.5);
    wing.rotation.y = ang;
    wing.rotation.x = 0.35;
    solarWings.add(wing);
  }
  group.add(solarWings);

  return { group, spinner, solarWings };
}

/**
 * Smooth, rounded Astronaut EVA runner built with LatheGeometry torso,
 * CapsuleGeometry limbs, glossy bubble helmet with mirror-gold visor,
 * twin oxygen tank backpack with cyan thruster glow, and safety tether ribbons.
 */
export function createRunner(textures: ProceduralTexturePack): RunnerRig {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  const suitWhiteMat = new THREE.MeshPhysicalMaterial({
    color: '#f8fafc',
    roughness: 0.3,
    metalness: 0.06,
    clearcoat: 0.55,
    clearcoatRoughness: 0.24,
  });
  const suitSlateMat = new THREE.MeshStandardMaterial({
    color: '#334155',
    roughness: 0.6,
    metalness: 0.35,
  });
  const orangeMat = new THREE.MeshPhysicalMaterial({
    color: '#f97316',
    roughness: 0.34,
    metalness: 0.1,
    clearcoat: 0.42,
  });
  const visorGoldMat = new THREE.MeshPhysicalMaterial({
    color: '#f59e0b',
    roughness: 0.08,
    metalness: 0.96,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.24,
    metalness: 0.9,
  });
  const tetherMat = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#0284c7',
    emissiveIntensity: 0.45,
    roughness: 0.35,
    side: THREE.DoubleSide,
  });
  const thrusterGlowMat = new THREE.MeshBasicMaterial({
    color: '#7dd3fc',
    transparent: true,
    opacity: 0.0,
  });

  // Rounded EVA boot & articulated space-suit leg
  const makeLeg = (xOffset: number): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(xOffset, 0.86, 0);

    const hip = new THREE.Mesh(new THREE.SphereGeometry(0.155, 14, 12), suitSlateMat);
    leg.add(hip);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.142, 0.22, 6, 14), suitWhiteMat);
    thigh.position.set(0, -0.2, 0);
    thigh.castShadow = true;
    leg.add(thigh);

    // Ribbed knee joint ring
    const kneeRing = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.032, 8, 16), orangeMat);
    kneeRing.rotation.x = Math.PI / 2;
    kneeRing.position.set(0, -0.39, 0.01);
    leg.add(kneeRing);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.122, 0.22, 6, 14), suitWhiteMat);
    shin.position.set(0, -0.56, 0.02);
    shin.castShadow = true;
    leg.add(shin);

    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.028, 8, 16), suitSlateMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.set(0, -0.68, 0.02);
    leg.add(cuff);

    // Chunky rounded lunar/EVA boot
    const bootUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.122, 0.2, 8, 14), suitWhiteMat);
    bootUpper.rotation.x = Math.PI / 2;
    bootUpper.scale.set(1.06, 1.0, 0.88);
    bootUpper.position.set(0, -0.745, -0.075);
    bootUpper.castShadow = true;
    leg.add(bootUpper);

    const sole = new THREE.Mesh(new THREE.CapsuleGeometry(0.126, 0.22, 6, 14), suitSlateMat);
    sole.rotation.x = Math.PI / 2;
    sole.scale.set(1.1, 1.0, 0.44);
    sole.position.set(0, -0.815, -0.075);
    leg.add(sole);

    const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 10), orangeMat);
    toeCap.scale.set(1.1, 0.72, 0.85);
    toeCap.position.set(0, -0.75, -0.2);
    leg.add(toeCap);

    return leg;
  };

  const legL = makeLeg(-0.19);
  const legR = makeLeg(0.19);
  bodyTilt.add(legL, legR);

  // Waist brief + orange mission utility belt
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.29, 18, 12), suitWhiteMat);
  pelvis.scale.set(1.18, 0.68, 0.84);
  pelvis.position.set(0, 0.88, 0);
  bodyTilt.add(pelvis);

  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.036, 10, 22), orangeMat);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.1, 0.78, 1);
  belt.position.set(0, 0.96, 0);
  bodyTilt.add(belt);

  // Sculpted Torso (bulky glossy EVA spacesuit upper!)
  const torso = new THREE.Group();
  torso.position.set(0, 0.88, 0);
  bodyTilt.add(torso);

  const torsoProfile = [
    new THREE.Vector2(0.0, 0.02),
    new THREE.Vector2(0.29, 0.04),
    new THREE.Vector2(0.32, 0.16),
    new THREE.Vector2(0.34, 0.36),
    new THREE.Vector2(0.37, 0.54),
    new THREE.Vector2(0.34, 0.66),
    new THREE.Vector2(0.25, 0.74),
    new THREE.Vector2(0.18, 0.76),
    new THREE.Vector2(0.0, 0.76),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 24);
  torsoGeo.scale(1.06, 1.0, 0.80);
  const chest = new THREE.Mesh(torsoGeo, suitWhiteMat);
  chest.castShadow = true;
  torso.add(chest);

  // Orange shoulder harness ring
  const yoke = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.035, 10, 22), orangeMat);
  yoke.rotation.x = Math.PI / 2;
  yoke.scale.set(1.06, 0.78, 1);
  yoke.position.y = 0.52;
  torso.add(yoke);

  // Rounded PLSS Life-Support Backpack + twin pressurized O2 tanks
  const pack = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.28, 10, 18), suitWhiteMat);
  pack.scale.set(1.04, 1.0, 0.66);
  pack.position.set(0, 0.42, 0.30);
  pack.castShadow = true;
  torso.add(pack);

  const packStripe = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.04, 6, 14), orangeMat);
  packStripe.scale.set(1.12, 1.0, 0.42);
  packStripe.position.set(0, 0.50, 0.42);
  torso.add(packStripe);

  for (const sx of [-0.12, 0.12]) {
    const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.34, 8, 14), metalMat);
    tank.position.set(sx, 0.36, 0.46);
    torso.add(tank);

    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.068, 0.12, 12), suitSlateMat);
    nozzle.position.set(sx, 0.10, 0.44);
    torso.add(nozzle);
  }

  // Cyan jetpack glow cones (flare up when jumping!)
  const glowGeo = new THREE.ConeGeometry(0.085, 0.46, 12);
  glowGeo.rotateX(Math.PI);
  const thrusterGlowL = new THREE.Mesh(glowGeo, thrusterGlowMat.clone());
  thrusterGlowL.position.set(-0.12, -0.14, 0.44);
  torso.add(thrusterGlowL);

  const thrusterGlowR = new THREE.Mesh(glowGeo, thrusterGlowMat.clone());
  thrusterGlowR.position.set(0.12, -0.14, 0.44);
  torso.add(thrusterGlowR);

  // Luminous trailing EVA safety tether ribbon behind backpack
  const tetherShape = new THREE.Shape();
  tetherShape.moveTo(-0.055, 0);
  tetherShape.quadraticCurveTo(-0.07, 0.28, -0.035, 0.52);
  tetherShape.quadraticCurveTo(0, 0.58, 0.035, 0.52);
  tetherShape.quadraticCurveTo(0.07, 0.28, 0.055, 0);
  tetherShape.closePath();
  const tetherGeo = new THREE.ExtrudeGeometry(tetherShape, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  tetherGeo.rotateX(Math.PI / 2);
  const scarfSeg1 = new THREE.Mesh(tetherGeo, tetherMat);
  scarfSeg1.position.set(0, 0.68, 0.34);
  torso.add(scarfSeg1);

  const scarfSeg2 = new THREE.Mesh(tetherGeo, orangeMat);
  scarfSeg2.scale.set(0.75, 0.9, 0.85);
  scarfSeg2.position.set(0, 0.67, 0.78);
  torso.add(scarfSeg2);

  // Rounded articulated spacesuit arms
  const makeArm = (xOffset: number): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(xOffset, 0.60, 0);

    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 12), suitWhiteMat);
    shoulder.castShadow = true;
    arm.add(shoulder);

    const shoulderRing = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.028, 8, 16), orangeMat);
    shoulderRing.rotation.y = Math.PI / 2;
    shoulderRing.position.set(xOffset > 0 ? 0.04 : -0.04, 0, 0);
    arm.add(shoulderRing);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.108, 0.19, 6, 12), suitWhiteMat);
    upper.position.set(0, -0.18, 0);
    upper.castShadow = true;
    arm.add(upper);

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.098, 12, 10), suitSlateMat);
    elbow.position.set(0, -0.34, 0);
    arm.add(elbow);

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.098, 0.16, 6, 12), suitWhiteMat);
    forearm.position.set(0, -0.46, -0.02);
    arm.add(forearm);

    const gloveRing = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.028, 8, 14), orangeMat);
    gloveRing.rotation.x = Math.PI / 2;
    gloveRing.position.set(0, -0.54, -0.03);
    arm.add(gloveRing);

    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.106, 12, 10), suitSlateMat);
    glove.position.set(0, -0.60, -0.04);
    arm.add(glove);

    return arm;
  };

  const armL = makeArm(-0.42);
  const armR = makeArm(0.42);
  torso.add(armL, armR);

  // Iconic rounded EVA Bubble Helmet + Mirror-Gold Visor + tiny side lamps
  const head = new THREE.Group();
  head.position.set(0, 0.78, 0);
  torso.add(head);

  const neckRing = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.042, 10, 22), suitSlateMat);
  neckRing.rotation.x = Math.PI / 2;
  neckRing.position.set(0, 0.02, 0);
  head.add(neckRing);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.305, 24, 20), suitWhiteMat);
  helmet.scale.set(1.02, 1.0, 1.02);
  helmet.position.set(0, 0.30, 0);
  helmet.castShadow = true;
  head.add(helmet);

  // Reflective mirror-gold solar visor (front = -Z)
  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.278, 22, 18, Math.PI * 0.16, Math.PI * 0.68, Math.PI * 0.24, Math.PI * 0.46),
    visorGoldMat,
  );
  visor.rotation.y = Math.PI;
  visor.position.set(0, 0.30, -0.055);
  head.add(visor);

  // Orange mission stripe along top crest of helmet (looks awesome from chase cam!)
  const crest = new THREE.Mesh(new THREE.TorusGeometry(0.302, 0.026, 8, 22, Math.PI * 0.72), orangeMat);
  crest.rotation.y = Math.PI / 2;
  crest.rotation.x = -0.35;
  crest.position.set(0, 0.30, 0);
  head.add(crest);

  // Tiny helmet comms antenna & side light pods
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.22, 8), metalMat);
  ant.position.set(0.27, 0.50, 0.06);
  head.add(ant);
  const antTip = new THREE.Mesh(
    new THREE.SphereGeometry(0.028, 8, 8),
    new THREE.MeshBasicMaterial({ color: '#38bdf8' }),
  );
  antTip.position.set(0.27, 0.62, 0.06);
  head.add(antTip);

  for (const sx of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.08, 6, 10), suitSlateMat);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(sx * 0.30, 0.31, -0.04);
    head.add(pod);
  }

  // Contact shadow disc
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.shadowBlob,
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 1.42), shadowMat);
  shadow.rotation.x = -Math.PI / 2;

  return {
    root,
    bodyTilt,
    torso,
    head,
    armL,
    armR,
    legL,
    legR,
    scarfSeg1,
    scarfSeg2,
    thrusterGlowL,
    thrusterGlowR,
    shadow,
  };
}

/**
 * Curved pressurized orbital cargo/fuel drum (LatheGeometry + riveted titanium rings).
 */
export function createBarrelModel(
  textures: ProceduralTexturePack,
  bouncer: boolean,
): THREE.Group {
  const group = new THREE.Group();
  const radius = bouncer ? 0.62 : 0.56;
  const width = bouncer ? 1.18 : 1.05;

  const hullMat = new THREE.MeshPhysicalMaterial({
    map: textures.barrelMap,
    bumpMap: textures.barrelBump,
    bumpScale: 0.035,
    color: bouncer ? '#fbbf24' : '#f1f5f9',
    roughness: 0.34,
    metalness: 0.68,
    clearcoat: 0.35,
  });
  const ringMat = new THREE.MeshStandardMaterial({
    color: bouncer ? '#f97316' : '#1e293b',
    roughness: 0.28,
    metalness: 0.88,
  });
  const endMat = new THREE.MeshStandardMaterial({
    color: bouncer ? '#fef08a' : '#334155',
    emissive: bouncer ? '#d97706' : '#0ea5e9',
    emissiveIntensity: bouncer ? 0.55 : 0.18,
    roughness: 0.28,
    metalness: 0.72,
  });

  const halfW = width * 0.5;
  const pts: THREE.Vector2[] = [];
  const segs = 12;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = -halfW + t * width;
    const bulge = Math.sin(t * Math.PI) * 0.13;
    pts.push(new THREE.Vector2(radius * (0.9 + bulge), y));
  }
  const bodyGeo = new THREE.LatheGeometry(pts, 24);
  bodyGeo.rotateZ(Math.PI / 2);

  const body = new THREE.Mesh(bodyGeo, hullMat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  for (const frac of [-0.36, -0.14, 0.14, 0.36]) {
    const t = frac + 0.5;
    const r = radius * (0.9 + Math.sin(t * Math.PI) * 0.13) + 0.015;
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(r, 0.036, 10, 24), ringMat);
    hoop.rotation.y = Math.PI / 2;
    hoop.position.x = frac * width;
    group.add(hoop);
  }

  for (const side of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.86, radius * 0.86, 0.06, 20), endMat);
    cap.rotation.z = Math.PI / 2;
    cap.position.x = side * (halfW - 0.04);
    group.add(cap);

    const valve = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), ringMat);
    valve.scale.set(0.55, 1, 1);
    valve.position.x = side * (halfW + 0.01);
    group.add(valve);
  }

  return group;
}

/**
 * Sleek beveled orbital hazard barricade with glowing amber/ruby warning domes.
 */
export function createBarricadeModel(
  textures: ProceduralTexturePack,
  width: number,
  tall: boolean,
): THREE.Group {
  const group = new THREE.Group();
  const h = tall ? 2.15 : 1.02;

  const legMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.28,
    metalness: 0.84,
  });
  const baseMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    roughness: 0.72,
    metalness: 0.45,
  });
  const boardMat = new THREE.MeshPhysicalMaterial({
    map: textures.hazardMap,
    roughness: 0.3,
    metalness: 0.25,
    clearcoat: 0.55,
  });
  const beaconMat = new THREE.MeshPhysicalMaterial({
    color: tall ? '#ef4444' : '#f59e0b',
    emissive: tall ? '#ef4444' : '#f59e0b',
    emissiveIntensity: 1.2,
    roughness: 0.12,
    clearcoat: 1.0,
  });

  const makeRoundedBoard = (w: number, bh: number) => {
    const hw = w * 0.5;
    const hh = bh * 0.5;
    const r = Math.min(0.08, hh * 0.4);
    const shape = new THREE.Shape();
    shape.moveTo(-hw + r, -hh);
    shape.lineTo(hw - r, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
    shape.lineTo(hw, hh - r);
    shape.quadraticCurveTo(hw, hh, hw - r, hh);
    shape.lineTo(-hw + r, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
    shape.lineTo(-hw, -hh + r);
    shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: 0.12,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.025,
      bevelSegments: 3,
    });
    g.center();
    const pos = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, (pos.getX(i) + hw) / Math.max(0.5, w * 0.8), (pos.getY(i) + hh) / bh);
    }
    return g;
  };

  const legSpread = Math.max(0.45, width * 0.42);
  for (const sx of [-1, 1]) {
    const lx = sx * legSpread;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, h, 14), legMat);
    post.position.set(lx, h * 0.5, 0);
    post.castShadow = true;
    group.add(post);

    const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.42, 6, 12), baseMat);
    foot.rotation.x = Math.PI / 2;
    foot.position.set(lx, 0.06, 0);
    group.add(foot);

    const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.07, 14), baseMat);
    beaconBase.position.set(lx, h + 0.02, 0);
    group.add(beaconBase);

    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), beaconMat);
    beacon.position.set(lx, h + 0.11, 0);
    group.add(beacon);
  }

  const board1 = new THREE.Mesh(makeRoundedBoard(width, 0.40), boardMat);
  board1.position.set(0, tall ? 1.54 : 0.72, 0);
  board1.castShadow = true;
  group.add(board1);

  if (tall) {
    const board2 = new THREE.Mesh(makeRoundedBoard(width, 0.36), boardMat);
    board2.position.set(0, 0.9, 0);
    board2.castShadow = true;
    group.add(board2);
  }

  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, width * 0.9, 10), legMat);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, tall ? 0.38 : 0.3, 0);
  group.add(bar);

  return group;
}

/**
 * Spinning orbital defense drone bumper sweeping across the spiral deck.
 */
export function createSweeperModel(textures: ProceduralTexturePack): THREE.Group {
  const group = new THREE.Group();
  const radius = 0.48;
  const height = 1.12;

  const hullMat = new THREE.MeshPhysicalMaterial({
    map: textures.hazardMap,
    color: '#e2e8f0',
    roughness: 0.28,
    metalness: 0.65,
    clearcoat: 0.6,
  });
  const ringMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    roughness: 0.24,
    metalness: 0.88,
  });

  const pts = [
    new THREE.Vector2(0, 0.04),
    new THREE.Vector2(radius * 1.06, 0.08),
    new THREE.Vector2(radius * 1.02, 0.24),
    new THREE.Vector2(radius * 0.85, height * 0.52),
    new THREE.Vector2(radius * 1.04, height - 0.14),
    new THREE.Vector2(radius * 1.1, height),
    new THREE.Vector2(0, height + 0.04),
  ];
  const drum = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), hullMat);
  drum.castShadow = true;
  group.add(drum);

  for (const ry of [0.22, height * 0.52, height - 0.14]) {
    const r = radius * (ry === height * 0.52 ? 0.88 : 1.05);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.052, 10, 24), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = ry;
    group.add(ring);
  }

  const eyeDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 16, 12),
    new THREE.MeshPhysicalMaterial({
      color: '#f43f5e',
      emissive: '#e11d48',
      emissiveIntensity: 1.2,
      roughness: 0.12,
      clearcoat: 1.0,
    }),
  );
  eyeDome.position.y = height + 0.18;
  group.add(eyeDome);

  return group;
}

/**
 * Glowing cyan zero-G repulsor jump boost pad.
 */
export function createSpringPadModel(textures: ProceduralTexturePack): THREE.Group {
  const group = new THREE.Group();

  const frameMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.24,
    metalness: 0.88,
  });
  const plateMat = new THREE.MeshPhysicalMaterial({
    map: textures.springMap,
    roughness: 0.22,
    metalness: 0.2,
    clearcoat: 0.8,
    emissive: '#0284c7',
    emissiveIntensity: 0.65,
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.02, 0.12, 24), frameMat);
  base.position.y = 0.06;
  group.add(base);

  const glowRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.84, 0.055, 10, 28),
    new THREE.MeshStandardMaterial({
      color: '#7dd3fc',
      emissive: '#0ea5e9',
      emissiveIntensity: 1.2,
      roughness: 0.18,
    }),
  );
  glowRing.rotation.x = Math.PI / 2;
  glowRing.position.y = 0.15;
  group.add(glowRing);

  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.8, 0.1, 24), plateMat);
  plate.position.y = 0.2;
  plate.name = 'springPlate';
  group.add(plate);

  return group;
}

/**
 * Gleaming golden solar energy coin ring.
 */
export function createCoinMesh(coinMat: THREE.MeshStandardMaterial, rimMat: THREE.MeshStandardMaterial): THREE.Group {
  const g = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.1, 20), coinMat);
  disc.rotation.x = Math.PI / 2;
  g.add(disc);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.055, 10, 22), rimMat);
  g.add(rim);

  return g;
}

/**
 * Illuminated golden Personal Best orbital gate spanning the spiral track.
 */
export function createPersonalBestArch(textures: ProceduralTexturePack, width: number): THREE.Group {
  const group = new THREE.Group();
  const towerH = 4.6;
  const halfW = width * 0.5 + 0.38;

  const steelMat = new THREE.MeshStandardMaterial({
    color: '#fbbf24',
    roughness: 0.2,
    metalness: 0.88,
  });
  const bannerMat = new THREE.MeshPhysicalMaterial({
    map: textures.bannerMap,
    roughness: 0.32,
    metalness: 0.1,
    emissive: '#b45309',
    emissiveIntensity: 0.38,
    clearcoat: 0.4,
    side: THREE.DoubleSide,
  });

  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, towerH, 16), steelMat);
    post.position.set(sx * halfW, towerH * 0.5, 0);
    group.add(post);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.24, 16), steelMat);
    base.position.set(sx * halfW, 0.12, 0);
    group.add(base);

    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), steelMat);
    finial.position.set(sx * halfW, towerH + 0.08, 0);
    group.add(finial);
  }

  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, halfW * 2 + 0.2, 14), steelMat);
  beam.rotation.z = Math.PI / 2;
  beam.position.set(0, towerH, 0);
  group.add(beam);

  const banner = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(3.6, halfW * 1.9), 1.05), bannerMat);
  banner.position.set(0, towerH - 0.65, 0);
  banner.name = 'pbBanner';
  group.add(banner);

  return group;
}

export interface DeckSegmentVisual {
  group: THREE.Group;
  deck: THREE.Mesh;
  leftBeam: THREE.Group;
  rightBeam: THREE.Group;
  leftRail: THREE.Group;
  rightRail: THREE.Group;
  laneDividerL: THREE.Mesh;
  laneDividerR: THREE.Mesh;
  coreStrut: THREE.Mesh;
  crossTruss: THREE.Mesh;
}

function createSideFairing(length: number, mat: THREE.MeshStandardMaterial): THREE.Group {
  const g = new THREE.Group();
  const topFlange = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, length), mat);
  topFlange.position.y = 0.26;
  g.add(topFlange);

  const web = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.64, length), mat);
  web.position.y = -0.08;
  g.add(web);

  const botFlange = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, length), mat);
  botFlange.position.y = -0.4;
  g.add(botFlange);
  return g;
}

function createMagneticRail(length: number, railMat: THREE.MeshStandardMaterial, postMat: THREE.MeshStandardMaterial): THREE.Group {
  const g = new THREE.Group();
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, length, 10), railMat);
  tube.rotation.x = Math.PI / 2;
  tube.position.y = 0.19;
  g.add(tube);

  for (const pz of [-length * 0.34, 0, length * 0.34]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.06, 0.22, 10), postMat);
    post.position.set(0, 0.08, pz);
    g.add(post);
  }
  return g;
}

export function createDeckSegment(
  length: number,
  sharedMats: {
    deck: THREE.MeshStandardMaterial;
    girder: THREE.MeshStandardMaterial;
    steelDark: THREE.MeshStandardMaterial;
    railGlow: THREE.MeshStandardMaterial;
    laneGlow: THREE.MeshStandardMaterial;
  },
): DeckSegmentVisual {
  const group = new THREE.Group();
  // Slight overlap hides outer-radius seams along the curved helix!
  const overlapLen = length + 0.72;

  const deck = new THREE.Mesh(new THREE.BoxGeometry(1, 0.34, overlapLen), sharedMats.deck);
  deck.position.set(0, -0.17, 0);
  deck.receiveShadow = true;
  group.add(deck);

  const leftBeam = createSideFairing(overlapLen, sharedMats.girder);
  leftBeam.position.set(-0.5, -0.34, 0);
  group.add(leftBeam);

  const rightBeam = createSideFairing(overlapLen, sharedMats.girder);
  rightBeam.position.set(0.5, -0.34, 0);
  group.add(rightBeam);

  const leftRail = createMagneticRail(overlapLen, sharedMats.railGlow, sharedMats.steelDark);
  const rightRail = createMagneticRail(overlapLen, sharedMats.railGlow, sharedMats.steelDark);
  group.add(leftRail, rightRail);

  // Flush glowing cyan lane-divider strips dividing the deck into 3 unmistakable lanes
  const dividerGeo = new THREE.BoxGeometry(0.095, 0.035, overlapLen);
  const laneDividerL = new THREE.Mesh(dividerGeo, sharedMats.laneGlow);
  laneDividerL.position.set(-0.15, 0.014, 0);
  const laneDividerR = new THREE.Mesh(dividerGeo, sharedMats.laneGlow);
  laneDividerR.position.set(0.15, 0.014, 0);
  group.add(laneDividerL, laneDividerR);

  const crossTruss = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1, 12), sharedMats.steelDark);
  crossTruss.rotation.z = Math.PI / 2;
  crossTruss.position.set(0, -0.68, 0);
  group.add(crossTruss);

  // Radial steel cantilever strut reaching inward straight into the towering orbital core!
  const coreStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 1, 12), sharedMats.girder);
  coreStrut.rotation.z = Math.PI / 2;
  group.add(coreStrut);

  return { group, deck, leftBeam, rightBeam, leftRail, rightRail, laneDividerL, laneDividerR, coreStrut, crossTruss };
}

export function layoutDeckSegment(vis: DeckSegmentVisual, width: number, isGap: boolean, hasStrut: boolean): void {
  vis.deck.visible = !isGap;
  vis.deck.scale.x = width;

  const edgeX = width * 0.5 + 0.18;
  vis.leftBeam.visible = !isGap;
  vis.rightBeam.visible = !isGap;
  vis.leftBeam.position.x = -edgeX;
  vis.rightBeam.position.x = edgeX;

  vis.leftRail.visible = !isGap;
  vis.rightRail.visible = !isGap;
  vis.leftRail.position.x = -(width * 0.5 + 0.04);
  vis.rightRail.position.x = width * 0.5 + 0.04;

  // Exact 1/3 and 2/3 lane boundaries matching the painted deck texture (456/512 usable inner width)
  const dividerOffset = (width * (456 / 512)) / 6;
  vis.laneDividerL.visible = !isGap;
  vis.laneDividerR.visible = !isGap;
  vis.laneDividerL.position.x = -dividerOffset;
  vis.laneDividerR.position.x = dividerOffset;
  vis.laneDividerL.scale.x = Math.max(0.55, Math.min(1.15, width / 6.5));
  vis.laneDividerR.scale.x = Math.max(0.55, Math.min(1.15, width / 6.5));

  vis.crossTruss.visible = !isGap;
  vis.crossTruss.scale.y = width + 0.35;

  // Connect inner edge cleanly back to the central station spire (radius ~8.2)
  vis.coreStrut.visible = hasStrut && !isGap;
  if (vis.coreStrut.visible) {
    const innerEdgeDist = GAME_CONSTANTS.HELIX_RADIUS - width * 0.5;
    const strutLen = Math.max(4, innerEdgeDist - 7.8);
    vis.coreStrut.scale.y = strutLen;
    vis.coreStrut.position.set(-(width * 0.5 + strutLen * 0.5 - 0.3), -0.68, 0);
  }
}
