// digital-twin-3d/js/hardwareBuilder.js
// Procedural 3D hardware for the AIU Lab Air Quality digital twin.
//
// The part ids, pin keys and wire ids below are a 1:1 mirror of
// digital-twin-3d/data/labData.js. buildLabScene() builds the studio bench,
// every board/module and all animated jumper wires, then returns a compact
// animation API for sceneApp.js.
//
// Everything is plain three.js (imported from 'three') so the module works
// with the import map in index.html without any extra dependencies.

import * as THREE from 'three';
import { WIRES as LAB_WIRES } from '../data/labData.js';

// ---------------------------------------------------------------------------
// Constants + tiny utilities
// ---------------------------------------------------------------------------

const TAU = Math.PI * 2;
const PIN_RADIUS = 0.018;
const PIN_HEIGHT = 0.075;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v) => clamp(v, 0, 1);

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return { canvas, ctx: canvas.getContext('2d') };
}

function makeCanvasTexture(width, height, draw, opts = {}) {
  const { canvas, ctx } = makeCanvas(width, height);
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  if (THREE.SRGBColorSpace && 'colorSpace' in texture) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  texture.anisotropy = 8;
  if (opts.repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  return texture;
}

// Soft, round sprite used by the dust cloud and the fan airflow streaks.
function dotTexture(size = 64) {
  return makeCanvasTexture(size, size, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.28, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.62, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

function makeMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.55,
    metalness: 0.05,
    ...opts,
  });
}

function makeGlowMat(color, intensity = 1.4, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color: 0x050608,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.35,
    metalness: 0.1,
    ...opts,
  });
}

// Deterministic PRNG keeps the dust field identical across reloads.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tag the group and every descendant for click / hover raycasting.
function tagPartId(group, partId) {
  group.traverse((child) => {
    child.userData.partId = partId;
  });
  return group;
}

function addBox(parent, w, h, d, material, x, y, z, opts = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = opts.cast !== false;
  mesh.receiveShadow = opts.receive !== false;
  parent.add(mesh);
  return mesh;
}

function addCyl(parent, rTop, rBottom, height, material, x, y, z, segments = 24) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(rTop, rBottom, height, segments),
    material
  );
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addSphere(parent, radius, material, x, y, z, widthSeg = 20, heightSeg = 14) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, widthSeg, heightSeg), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addTorus(parent, radius, tube, material, x, y, z, arc = TAU) {
  const mesh = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 10, 40, arc), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

function addPlane(parent, w, h, material, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

// ---------------------------------------------------------------------------
// Studio lighting
// ---------------------------------------------------------------------------

function buildLighting(scene) {
  // Soft blue sky / dark floor bounce.
  const hemi = new THREE.HemisphereLight(0xc8dcff, 0x0b111c, 0.94);
  scene.add(hemi);

  // Warm key light with soft shadows.
  const key = new THREE.DirectionalLight(0xfff0d8, 2.85);
  key.position.set(6.5, 9.5, 6.5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 40;
  key.shadow.camera.left = -11;
  key.shadow.camera.right = 11;
  key.shadow.camera.top = 11;
  key.shadow.camera.bottom = -11;
  key.shadow.bias = -0.00025;
  key.shadow.normalBias = 0.02;
  scene.add(key);

  // Cool rim from behind, so metallic headers and PCB traces pop.
  const rim = new THREE.DirectionalLight(0x8fc0ff, 1.7);
  rim.position.set(-7.5, 4.5, -6.5);
  scene.add(rim);

  // Gentle frontal fill keeps front faces readable.
  const fill = new THREE.DirectionalLight(0xffffff, 0.46);
  fill.position.set(0.5, 3.5, 9);
  scene.add(fill);

  // Tiny warm bounce under the front edge of the mat.
  const bounce = new THREE.PointLight(0xffb066, 0.35, 14, 2);
  bounce.position.set(-2, 1.3, 6);
  scene.add(bounce);
}

// ---------------------------------------------------------------------------
// Anti-static ESD workbench
// ---------------------------------------------------------------------------

function buildWorkbench(scene) {
  const matTex = makeCanvasTexture(1024, 704, (ctx, w, h) => {
    // Deep ESD mat base with a very soft studio vignette.
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.42, 40, w * 0.5, h * 0.5, w * 0.72);
    bg.addColorStop(0, '#1b2230');
    bg.addColorStop(0.55, '#151b27');
    bg.addColorStop(1, '#0d121b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Fine anti-static grid.
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(130,154,196,0.075)';
    for (let x = 0; x <= w; x += 22) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y <= h; y += 22) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Major 110 px grid with tiny crosshair accents.
    ctx.strokeStyle = 'rgba(130,154,196,0.17)';
    ctx.lineWidth = 1.6;
    for (let x = 0; x <= w; x += 110) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y <= h; y += 110) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Grounding symbol + ESD workstation marking.
    ctx.strokeStyle = 'rgba(148,196,255,0.22)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(72, h - 78, 22, 0, TAU);
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(72 - 15 + i * 5, h - 62 + i * 6);
      ctx.lineTo(72 + 15 - i * 5, h - 62 + i * 6);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(148,196,255,0.26)';
    ctx.font = 'bold 19px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('AIU LAB · ESD SAFE WORKSTATION', 112, h - 70);
    ctx.font = '15px monospace';
    ctx.fillStyle = 'rgba(148,196,255,0.18)';
    ctx.fillText('GROUND POINT · ANTI-STATIC 10^6-10^9 Ω', 112, h - 48);

    // Faint soft light pools from the key light.
    const pool = ctx.createRadialGradient(w * 0.64, h * 0.3, 10, w * 0.64, h * 0.3, 300);
    pool.addColorStop(0, 'rgba(255,232,196,0.05)');
    pool.addColorStop(1, 'rgba(255,232,196,0)');
    ctx.fillStyle = pool;
    ctx.fillRect(0, 0, w, h);
  });

  // Rounded dark slab under the mat.
  const slabMat = makeMat(0x0a0e16, { roughness: 0.8, metalness: 0.15 });
  addBox(scene, 16.25, 0.07, 11.25, slabMat, 0, -0.085, 0);

  // The ESD mat itself.
  const matMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 11),
    new THREE.MeshStandardMaterial({
      map: matTex,
      roughness: 0.93,
      metalness: 0.06,
    })
  );
  matMesh.rotation.x = -Math.PI / 2;
  matMesh.position.y = -0.04;
  matMesh.receiveShadow = true;
  scene.add(matMesh);

  // Lab edge trim: dark anodised rails around the mat.
  const trimMat = makeMat(0x0b1019, { roughness: 0.42, metalness: 0.55 });
  const trims = [
    [16.6, 0.07, 0.18, 0, -0.035, 5.54],
    [16.6, 0.07, 0.18, 0, -0.035, -5.54],
    [0.18, 0.07, 11.2, 8.04, -0.035, 0],
    [0.18, 0.07, 11.2, -8.04, -0.035, 0],
  ];
  for (const [w, h, d, x, y, z] of trims) {
    addBox(scene, w, h, d, trimMat, x, y, z);
  }

  // Small metal ESD grounding stud in the front-right corner.
  const studMat = makeMat(0xc3cad4, { roughness: 0.22, metalness: 0.95 });
  const stud = addCyl(scene, 0.075, 0.075, 0.035, studMat, 7.25, -0.012, 4.72, 20);
  stud.receiveShadow = true;
  const studRing = addTorus(scene, 0.1, 0.018, makeMat(0x22c55e, {
    roughness: 0.4,
    metalness: 0.2,
    emissive: 0x22c55e,
    emissiveIntensity: 0.5,
  }), 7.25, -0.008, 4.72);
  studRing.rotation.x = Math.PI / 2;
}

// ---------------------------------------------------------------------------
// buildLabScene
// ---------------------------------------------------------------------------

export function buildLabScene(scene, labData) {
  const WIRES = Array.isArray(labData && labData.WIRES) ? labData.WIRES : LAB_WIRES;

  if (!scene.background) scene.background = new THREE.Color(0x050810);
  if (!scene.fog) scene.fog = new THREE.Fog(0x050810, 18, 38);

  buildLighting(scene);
  buildWorkbench(scene);

  // -------------------------------------------------------------------------
  // Shared registry + animation state
  // -------------------------------------------------------------------------

  const partGroups = {};
  // An array for straightforward iteration, with id keys attached for O(1) lookup.
  const wireMeshes = [];
  const pinAnchors = {};

  const pinGeo = new THREE.CylinderGeometry(PIN_RADIUS, PIN_RADIUS, PIN_HEIGHT, 10);

  // Animated references returned to sceneApp.
  let fanImpeller = null;
  let fanStreamParticles = null;
  let fanStreamGeometry = null;
  let fanStreamMaterial = null;
  let fanStreamSeeds = [];
  let fanStreamCount = 0;

  let dustCloud = null;
  let dustCloudState = null;
  let rgbDome = null;
  let rgbLight = null;
  let relayLed = null;
  let buzzerRings = [];
  let buttonCap = null;
  let mqttPackets = [];
  let mqttPathLine = null;
  let wifiBeacon = null;
  let dustIrLed = null;

  let lcdCanvas = null;
  let lcdTexture = null;
  let lastLcdArgs = null;

  let currentHighlight = null;
  let highlightedGroup = null;
  const savedEmissives = new Map();

  // Ground ring that gently pulses beneath the focused / selected part.
  let highlightRing = null;
  let highlightRingCore = null;
  let highlightRingHalo = null;
  let highlightOrbitDot = null;
  let highlightRingRadius = 1;
  let highlightRingTime = 0;
  let highlightOrbitAngle = 0;

  let fanSpeed = 0;
  let fanFlow = 0;
  let dustFlowTime = 0;
  let streamFlowTime = 0;
  let globalTime = 0;

  // -------------------------------------------------------------------------
  // Pin + part plumbing
  // -------------------------------------------------------------------------

  const registerAnchor = (partId, group, pinKey, local) => {
    group.updateMatrixWorld(true);
    if (!pinAnchors[partId]) pinAnchors[partId] = {};
    pinAnchors[partId][pinKey] = new THREE.Vector3(local[0], local[1], local[2]).applyMatrix4(
      group.matrixWorld
    );
  };

  // Adds a gold header pin at base (x, baseY, z) and records its world anchor.
  // Small rubber standoffs so every breakout visibly rests on the ESD mat.
  const addFeet = (group, xs, zs, topLocalY, matLocalY) => {
    const height = topLocalY - matLocalY;
    if (height <= 0.002) return;
    const footMat = makeMat(0x05070a, { roughness: 0.86, metalness: 0.04 });
    for (const x of xs) {
      for (const z of zs) {
        addCyl(group, 0.03, 0.042, height, footMat, x, matLocalY + height / 2, z, 10);
      }
    }
  };

  const placePin = (partId, group, goldMat, pinKey, x, baseY, z) => {
    const pin = new THREE.Mesh(pinGeo, goldMat);
    pin.position.set(x, baseY + PIN_HEIGHT / 2, z);
    pin.castShadow = true;
    group.add(pin);
    registerAnchor(partId, group, pinKey, [x, baseY + PIN_HEIGHT + 0.012, z]);
    return pin;
  };

  const finalizePart = (partId, result) => {
    scene.add(result.group);
    result.group.updateMatrixWorld(true);
    tagPartId(result.group, partId);
    partGroups[partId] = result.group;
    return result;
  };

  // -------------------------------------------------------------------------
  // 1. pi_hat : Raspberry Pi 4 + Hanback IoT Smart Server Plus HAT
  // -------------------------------------------------------------------------

  const buildPiHat = () => {
    const group = new THREE.Group();
    group.position.set(0, 0.25, 0);

    const pcbMat = makeMat(0x14864a, { roughness: 0.38, metalness: 0.04 });
    const pcbEdgeMat = makeMat(0x0d5c33, { roughness: 0.5 });
    const hatMat = makeMat(0x0c4a6e, { roughness: 0.42, metalness: 0.04 });
    const silverMat = makeMat(0xc7ccd5, { roughness: 0.22, metalness: 0.92 });
    const darkMat = makeMat(0x12151a, { roughness: 0.5 });
    const blackMat = makeMat(0x0b0d10, { roughness: 0.46, metalness: 0.18 });
    const socMat = makeMat(0x0a0b0d, { roughness: 0.32, metalness: 0.4 });
    const goldMat = makeMat(0xd8b45a, { roughness: 0.28, metalness: 0.95 });
    const bluePortMat = makeMat(0x1d4ed8, { roughness: 0.42 });

    // --- Raspberry Pi 4 PCB (2.4 x 0.08 x 1.65) ---------------------------
    addBox(group, 2.4, 0.08, 1.65, pcbMat, 0, 0, 0);

    // Green board edge + four mounting holes.
    addBox(group, 2.42, 0.035, 1.67, pcbEdgeMat, 0, -0.024, 0);
    for (const hx of [-1.1, 1.1]) {
      for (const hz of [-0.74, 0.74]) {
        const hole = addCyl(group, 0.045, 0.045, 0.086, darkMat, hx, 0, hz, 14);
        hole.receiveShadow = false;
      }
    }

    // Detailed copper-trace + silkscreen top layer.
    const boardTopTex = makeCanvasTexture(1024, 704, (ctx, w, h) => {
      ctx.fillStyle = '#116b3a';
      ctx.fillRect(0, 0, w, h);

      // Faint inner border.
      ctx.strokeStyle = 'rgba(232,255,240,0.10)';
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 10, w - 20, h - 20);

      // Copper traces.
      ctx.strokeStyle = 'rgba(222,184,91,0.30)';
      ctx.lineWidth = 2;
      const traces = [
        [[40, 540], [210, 540], [260, 500], [430, 500]],
        [[40, 580], [190, 580], [240, 620], [460, 620]],
        [[620, 120], [820, 120], [880, 180], [980, 180]],
        [[560, 360], [740, 360], [790, 410], [980, 410]],
        [[120, 90], [120, 250], [300, 250], [360, 310], [500, 310]],
        [[70, 660], [320, 660], [380, 620], [600, 620]],
        [[840, 520], [840, 650], [940, 650], [980, 610]],
        [[450, 60], [450, 170], [520, 220], [520, 300]],
      ];
      for (const points of traces) {
        ctx.beginPath();
        ctx.moveTo(points[0][0], points[0][1]);
        for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
        ctx.stroke();
      }

      // Vias and pads.
      ctx.fillStyle = 'rgba(228,190,96,0.55)';
      for (let i = 0; i < 34; i++) {
        const vx = 30 + ((i * 137) % 940);
        const vy = 40 + ((i * 211) % 620);
        ctx.beginPath();
        ctx.arc(vx, vy, 3.2, 0, TAU);
        ctx.fill();
      }

      // Silkscreen text.
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(228,255,238,0.78)';
      ctx.font = 'bold 38px monospace';
      ctx.fillText('Raspberry Pi 4 Model B', 42, 62);
      ctx.font = '20px monospace';
      ctx.fillStyle = 'rgba(228,255,238,0.5)';
      ctx.fillText('BCM2711 · 4GB LPDDR4 · 5V/3A USB-C', 42, 92);
      ctx.fillText('WIFI 802.11AC · BT 5.0 · GIGABIT ETH', 42, 118);
      ctx.fillText('GPIO 40-PIN · 3V3 LOGIC ONLY', 42, 668);
      ctx.textAlign = 'right';
      ctx.fillText('AIU LAB EDGE NODE', w - 42, 668);
    });
    const boardTop = addPlane(
      group,
      2.38,
      1.63,
      new THREE.MeshLambertMaterial({
        map: boardTopTex,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
      0,
      0.0415,
      0
    );
    boardTop.rotation.x = -Math.PI / 2;

    // --- Physical ports on the +Z edge -----------------------------------
    const addUsbPort = (x, width, isBlue) => {
      addBox(group, width, 0.19, 0.24, silverMat, x, 0.035, 0.85);
      addBox(group, width - 0.055, 0.135, 0.02, darkMat, x, 0.035, 0.972);
      if (isBlue) {
        addBox(group, width - 0.1, 0.045, 0.012, bluePortMat, x, 0.018, 0.984);
      }
    };
    addUsbPort(-0.78, 0.27, true);
    addUsbPort(-0.46, 0.27, true);
    addUsbPort(0.42, 0.26, false);
    addUsbPort(0.72, 0.26, false);

    // Ethernet RJ45 jack with gold contact fingers.
    addBox(group, 0.35, 0.25, 0.26, silverMat, -1.06, 0.025, 0.85);
    addBox(group, 0.27, 0.15, 0.02, darkMat, -1.06, 0.035, 0.986);
    for (let i = 0; i < 8; i++) {
      addBox(group, 0.016, 0.035, 0.01, goldMat, -1.17 + i * 0.031, 0.09, 0.998, {
        cast: false,
      });
    }

    // USB-C power port.
    addBox(group, 0.17, 0.105, 0.19, silverMat, -0.06, 0.045, 0.86);
    addBox(group, 0.12, 0.055, 0.015, darkMat, -0.06, 0.045, 0.962);

    // Twin micro-HDMI ports.
    addBox(group, 0.17, 0.095, 0.18, silverMat, 0.94, 0.055, 0.86);
    addBox(group, 0.17, 0.095, 0.18, silverMat, 1.14, 0.055, 0.86);
    addBox(group, 0.12, 0.047, 0.014, darkMat, 0.94, 0.055, 0.956);
    addBox(group, 0.12, 0.047, 0.014, darkMat, 1.14, 0.055, 0.956);

    // 3.5 mm audio jack.
    const jack = addCyl(group, 0.07, 0.07, 0.16, darkMat, 0.7, 0.03, 0.87, 18);
    jack.rotation.x = Math.PI / 2;

    // --- Pi components ----------------------------------------------------
    addBox(group, 0.52, 0.065, 0.52, socMat, -0.38, 0.075, -0.16);
    addBox(group, 0.56, 0.02, 0.56, makeMat(0x1b1e23, { roughness: 0.45 }), -0.38, 0.037, -0.16);
    addBox(group, 0.42, 0.045, 0.42, blackMat, 0.38, 0.062, -0.18);
    addBox(group, 0.28, 0.035, 0.2, blackMat, 0.58, 0.055, 0.42);
    addBox(group, 0.18, 0.035, 0.14, silverMat, 0.05, 0.055, -0.55);
    addBox(group, 0.12, 0.07, 0.1, silverMat, -0.72, 0.06, -0.48);

    // SMD passives.
    for (const [px, pz, rot] of [
      [-0.08, 0.5, 0],
      [0.12, 0.5, 0],
      [0.3, 0.52, 0],
      [-0.65, 0.5, 0],
      [0.66, -0.1, Math.PI / 2],
    ]) {
      const smd = addBox(group, 0.075, 0.025, 0.035, blackMat, px, 0.055, pz, {
        cast: false,
      });
      smd.rotation.y = rot;
    }

    // 40-pin GPIO header on the Pi (below the HAT).
    addBox(group, 0.18, 0.075, 1.1, blackMat, 0.94, 0.08, 0.05);
    for (let i = 0; i < 20; i++) {
      const z = -0.5 + i * (1.0 / 19);
      for (const x of [0.905, 0.975]) {
        const pin = new THREE.Mesh(pinGeo, goldMat);
        pin.position.set(x, 0.135, z);
        group.add(pin);
      }
    }

    // --- Hanback HAT, stacked at local y = +0.34 -------------------------
    // Standoffs between the Pi and the HAT.
    for (const sx of [-1.04, 1.04]) {
      for (const sz of [-0.64, 0.64]) {
        const spacer = addCyl(group, 0.035, 0.04, 0.3, goldMat, sx, 0.19, sz, 12);
        spacer.castShadow = true;
      }
    }

    const hatY = 0.34;
    addBox(group, 2.4, 0.06, 1.65, hatMat, 0, hatY, 0);
    addBox(group, 2.42, 0.025, 1.67, makeMat(0x07324c, { roughness: 0.5 }), 0, hatY - 0.038, 0);

    // HAT top silkscreen / connector legend.
    const hatSilkTex = makeCanvasTexture(1024, 704, (ctx, w, h) => {
      ctx.fillStyle = '#0c4a6e';
      ctx.fillRect(0, 0, w, h);

      // Board edge glow.
      ctx.strokeStyle = 'rgba(125,211,252,0.28)';
      ctx.lineWidth = 4;
      ctx.strokeRect(9, 9, w - 18, h - 18);

      // Decorative traces.
      ctx.strokeStyle = 'rgba(125,211,252,0.16)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo(120 + i * 145, 120);
        ctx.lineTo(120 + i * 145, 500);
        ctx.stroke();
      }

      ctx.textAlign = 'center';
      ctx.fillStyle = '#e0f2fe';
      ctx.font = 'bold 62px "Trebuchet MS", sans-serif';
      ctx.fillText('Hanback', w / 2, 112);
      ctx.fillStyle = '#bae6fd';
      ctx.font = 'bold 42px "Trebuchet MS", sans-serif';
      ctx.fillText('IoT Smart Server Plus', w / 2, 166);
      ctx.fillStyle = 'rgba(186,230,253,0.85)';
      ctx.font = '24px monospace';
      ctx.fillText('D00–D27  ·  A0–A7  ·  I2C  ·  SPI', w / 2, 210);

      // Big legend band.
      ctx.fillStyle = 'rgba(2,132,199,0.35)';
      ctx.fillRect(150, 240, w - 300, 58);
      ctx.fillStyle = '#f0f9ff';
      ctx.font = 'bold 27px monospace';
      ctx.fillText('5V   3V3   GND   SDA   SCL   ADC', w / 2, 278);

      // Pin silkscreen labels, drawn inside the two header rails.
      ctx.font = 'bold 17px monospace';
      ctx.fillStyle = 'rgba(224,242,254,0.9)';
      const xToCanvas = (x) => (x / 2.4 + 0.5) * w;
      const zToCanvas = (z) => (0.5 + z / 1.65) * h;
      const leftPins = [
        ['3V3_A', 0.7], ['3V3_B', 0.6], ['5V_A', 0.5], ['5V_B', 0.4],
        ['5V_C', 0.3], ['GND_A', 0.2], ['GND_B', 0.1], ['GND_C', 0.0],
        ['GND_D', -0.1], ['GND_E', -0.2], ['GND_F', -0.3], ['GND_G', -0.4],
        ['A0', -0.5],
      ];
      const rightPins = [
        ['D02', 0.7], ['D03', 0.6], ['D04', 0.5], ['D05', 0.4], ['D06', 0.3],
        ['D12', 0.2], ['D13', 0.1], ['D17', 0.0], ['D22', -0.1], ['D24', -0.2],
      ];
      ctx.textAlign = 'left';
      for (const [name, z] of leftPins) {
        ctx.fillText(name, xToCanvas(-0.79), zToCanvas(z) + 5);
      }
      ctx.textAlign = 'right';
      for (const [name, z] of rightPins) {
        ctx.fillText(name, xToCanvas(0.79), zToCanvas(z) + 5);
      }

      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(186,230,253,0.7)';
      ctx.font = '18px monospace';
      ctx.fillText('HANBACK · AIU LAB HAT REV.C · 3V3 LOGIC', w / 2, h - 36);

      // Corner mounting rings.
      ctx.strokeStyle = 'rgba(224,242,254,0.38)';
      ctx.lineWidth = 3;
      for (const [cx, cy] of [[54, 54], [w - 54, 54], [54, h - 54], [w - 54, h - 54]]) {
        ctx.beginPath();
        ctx.arc(cx, cy, 15, 0, TAU);
        ctx.stroke();
      }
    });
    const hatSilk = addPlane(
      group,
      2.38,
      1.63,
      new THREE.MeshLambertMaterial({
        map: hatSilkTex,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
      0,
      hatY + 0.0315,
      0
    );
    hatSilk.rotation.x = -Math.PI / 2;

    // Metallic 40-pin + analog header rails on the HAT.
    const headerRailMat = makeMat(0x0a0c10, { roughness: 0.42, metalness: 0.28 });
    addBox(group, 0.19, 0.055, 1.48, headerRailMat, -0.95, hatY + 0.058, 0.08);
    addBox(group, 0.19, 0.055, 1.2, headerRailMat, 0.95, hatY + 0.058, 0.25);

    // Decorative 2 x 20 GPIO pass-through header on the HAT's rear edge.
    addBox(group, 2.02, 0.05, 0.14, headerRailMat, 0, hatY + 0.058, -0.68);
    for (const hz of [-0.72, -0.64]) {
      for (let i = 0; i < 20; i += 1) {
        const passPin = new THREE.Mesh(pinGeo, goldMat);
        passPin.position.set(-0.95 + i * 0.1, hatY + 0.102, hz);
        passPin.castShadow = true;
        group.add(passPin);
      }
    }

    // HAT connector details: ADC chip, level shifter, electrolytic cap.
    // Keep the back-centre clear so the Hanback title stays readable.
    const hatChipMat = makeMat(0x0b0d10, { roughness: 0.68, metalness: 0.05 });
    addBox(group, 0.34, 0.045, 0.24, hatChipMat, -0.28, hatY + 0.065, 0.4);
    addBox(group, 0.22, 0.04, 0.18, hatChipMat, 0.28, hatY + 0.062, 0.34);
    addCyl(group, 0.075, 0.075, 0.14, makeMat(0x1e293b, { roughness: 0.35 }), 0.6, hatY + 0.1, -0.68, 18);
    addCyl(group, 0.055, 0.055, 0.11, makeMat(0x1d4ed8, { roughness: 0.4 }), -0.55, hatY + 0.085, 0.5, 16);

    // Glowing green PWR LED.
    const pwrLed = addSphere(group, 0.028, makeGlowMat(0x22c55e, 1.8), 0.62, hatY + 0.055, 0.6, 12, 10);
    pwrLed.castShadow = false;

    // Subtle cyan Wi-Fi beacon ring.
    wifiBeacon = addTorus(
      group,
      0.12,
      0.009,
      new THREE.MeshBasicMaterial({
        color: 0x67e8f9,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      }),
      0.62,
      hatY + 0.06,
      0.6,
      TAU
    );
    wifiBeacon.rotation.x = Math.PI / 2;

    // --- Exact pin anchors used by labData.WIRES -------------------------
    const pinBaseY = hatY + 0.085;
    const leftPins = [
      ['3V3_A', 0.7], ['3V3_B', 0.6], ['5V_A', 0.5], ['5V_B', 0.4],
      ['5V_C', 0.3], ['GND_A', 0.2], ['GND_B', 0.1], ['GND_C', 0.0],
      ['GND_D', -0.1], ['GND_E', -0.2], ['GND_F', -0.3], ['GND_G', -0.4],
      ['A0', -0.5],
    ];
    const rightPins = [
      ['D02_SDA', 0.7], ['D03_SCL', 0.6], ['D04', 0.5], ['D05', 0.4],
      ['D06', 0.3], ['D12', 0.2], ['D13', 0.1], ['D17', 0.0],
      ['D22', -0.1], ['D24', -0.2],
    ];
    for (const [key, z] of leftPins) {
      placePin('pi_hat', group, goldMat, key, -0.95, pinBaseY, z);
    }
    for (const [key, z] of rightPins) {
      placePin('pi_hat', group, goldMat, key, 0.95, pinBaseY, z);
    }

    addFeet(group, [-0.95, 0.95], [-0.6, 0.6], -0.0415, -0.29);

    return { group };
  };

  // -------------------------------------------------------------------------
  // 2. dht11 : temp + humidity sensor
  // -------------------------------------------------------------------------

  const buildDht11 = () => {
    const group = new THREE.Group();
    group.position.set(-2.7, 0.22, 2.2);

    const pcbMat = makeMat(0x0e7490, { roughness: 0.42, metalness: 0.04 });
    const cyanMat = makeMat(0x38bdf8, { roughness: 0.44 });
    const goldMat = makeMat(0xd8b45a, { roughness: 0.28, metalness: 0.95 });
    const silverMat = makeMat(0xc7ccd5, { roughness: 0.24, metalness: 0.9 });
    const darkMat = makeMat(0x0b1116, { roughness: 0.46 });

    // Teal breakout PCB.
    addBox(group, 1.02, 0.06, 1.18, pcbMat, 0, 0, 0);
    addBox(group, 1.04, 0.02, 1.2, makeMat(0x0a5a6e, { roughness: 0.5 }), 0, -0.035, 0);

    // Silkscreen pads.
    for (const [px, pz] of [[-0.36, -0.48], [0, -0.48], [0.36, -0.48]]) {
      addCyl(group, 0.045, 0.045, 0.012, goldMat, px, 0.036, pz, 14);
    }
    addBox(group, 0.16, 0.025, 0.08, darkMat, 0.37, 0.045, 0.25);
    addBox(group, 0.09, 0.03, 0.05, makeMat(0xb45309, { roughness: 0.6 }), -0.38, 0.045, 0.22);

    // Perforated cyan lattice housing.
    const latticeTex = makeCanvasTexture(512, 384, (ctx, w, h) => {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(0, 0, w, h);

      // Vent-hole lattice.
      const step = 34;
      for (let y = 16; y < h - 8; y += step) {
        for (let x = 16; x < w - 8; x += step) {
          ctx.fillStyle = 'rgba(2,32,46,0.55)';
          ctx.beginPath();
          ctx.roundRect
            ? ctx.roundRect(x, y, 18, 18, 4)
            : ctx.rect(x, y, 18, 18);
          ctx.fill();
        }
      }

      // Fine white plastic ribs.
      ctx.strokeStyle = 'rgba(255,255,255,0.30)';
      ctx.lineWidth = 2;
      for (let x = 0; x <= w; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y <= h; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      ctx.fillStyle = 'rgba(240,249,255,0.92)';
      ctx.font = 'bold 40px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('DHT11', w / 2, 58);
      ctx.font = '18px monospace';
      ctx.fillText('TEMP · RH', w / 2, h - 22);
    });
    const latticeMat = new THREE.MeshStandardMaterial({
      map: latticeTex,
      roughness: 0.48,
      metalness: 0.02,
    });
    addBox(group, 0.72, 0.52, 0.34, [
      latticeMat, latticeMat, latticeMat, cyanMat, latticeMat, latticeMat,
    ], 0, 0.3, 0.08);

    // Housing feet + a tiny status insert.
    addBox(group, 0.76, 0.035, 0.38, cyanMat, 0, 0.045, 0.08);
    addBox(group, 0.5, 0.025, 0.29, makeMat(0x0c4a6e, { roughness: 0.5 }), 0, 0.565, 0.08);

    // 3 header pins (VCC / DATA / GND).
    placePin('dht11', group, goldMat, 'VCC', -0.32, 0.03, -0.55);
    placePin('dht11', group, goldMat, 'DATA', 0, 0.03, -0.55);
    placePin('dht11', group, goldMat, 'GND', 0.32, 0.03, -0.55);

    // Pull-up resistor and decoupling cap.
    const resistor = addCyl(group, 0.024, 0.024, 0.11, makeMat(0x9a6a3a, { roughness: 0.6 }), 0.2, 0.065, -0.38, 10);
    resistor.rotation.z = Math.PI / 2;
    addCyl(group, 0.04, 0.04, 0.07, makeMat(0x1d4ed8, { roughness: 0.4 }), -0.22, 0.065, -0.38, 14);

    const labelPcb = addPlane(
      group,
      0.82,
      0.46,
      new THREE.MeshBasicMaterial({
        map: makeCanvasTexture(256, 214, (ctx, w, h) => {
          ctx.clearRect(0, 0, w, h);
          ctx.fillStyle = 'rgba(224,242,254,0.72)';
          ctx.font = 'bold 18px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('AIU LAB', w / 2, 30);
          ctx.font = '13px monospace';
          ctx.fillText('DHT11 BREAKOUT', w / 2, 52);
        }),
        transparent: true,
        depthWrite: false,
      }),
      0,
      0.025,
      0.18
    );
    labelPcb.rotation.x = -Math.PI / 2;

    // Silver pin header base.
    addBox(group, 0.78, 0.03, 0.12, silverMat, 0, 0.04, -0.55);

    addFeet(group, [-0.42, 0.42], [-0.5, 0.5], -0.035, -0.26);

    return { group };
  };

  // -------------------------------------------------------------------------
  // 3. dust_sensor : Sharp GP2Y1010AU0F
  // -------------------------------------------------------------------------

  const buildDustSensor = () => {
    const group = new THREE.Group();
    group.position.set(-0.4, 0.3, 2.3);

    const bodyMat = makeMat(0x30343a, { roughness: 0.76, metalness: 0.06 });
    const bodyDarkMat = makeMat(0x1c1f24, { roughness: 0.7 });
    const darkMat = makeMat(0x090b0e, { roughness: 0.5 });
    const pcbMat = makeMat(0x15803d, { roughness: 0.42 });
    const goldMat = makeMat(0xd8b45a, { roughness: 0.28, metalness: 0.95 });
    const silverMat = makeMat(0xc7ccd5, { roughness: 0.24, metalness: 0.9 });

    // Conditioning mini-board under the optical block.
    addBox(group, 1.24, 0.06, 0.92, pcbMat, 0, -0.28, 0.04);
    addBox(group, 1.26, 0.025, 0.94, makeMat(0x0d5c33, { roughness: 0.5 }), 0, -0.32, 0.04);

    // Resistor, capacitor, tiny driver transistor.
    const resistor = addCyl(group, 0.03, 0.03, 0.16, makeMat(0xb45309, { roughness: 0.6 }), -0.36, -0.24, 0.24, 10);
    resistor.rotation.z = Math.PI / 2;
    addCyl(group, 0.052, 0.052, 0.13, makeMat(0x1d4ed8, { roughness: 0.4 }), 0.3, -0.24, 0.24, 16);
    addBox(group, 0.1, 0.04, 0.1, darkMat, 0.02, -0.25, 0.28);

    for (const [px, pz] of [[-0.5, 0.44], [-0.3, 0.44], [0.5, 0.44]]) {
      addCyl(group, 0.03, 0.03, 0.008, silverMat, px, -0.275, pz, 12);
    }

    // Matte charcoal optical housing (1.25 x 0.55 x 0.95).
    addBox(group, 1.25, 0.55, 0.95, bodyMat, 0, 0, 0);
    addBox(group, 1.27, 0.045, 0.97, bodyDarkMat, 0, 0.275, 0);
    addBox(group, 1.27, 0.045, 0.97, bodyDarkMat, 0, -0.275, 0);

    // Side vent slots.
    for (const z of [-0.2, 0, 0.2]) {
      addBox(group, 0.03, 0.32, 0.07, darkMat, -0.627, 0, z, { cast: false });
      addBox(group, 0.03, 0.32, 0.07, darkMat, 0.627, 0, z, { cast: false });
    }

    // Circular optical dust intake, centred on the front face.
    const intakeHole = addCyl(group, 0.135, 0.135, 0.03, darkMat, 0, 0.01, 0.465, 28);
    intakeHole.rotation.x = Math.PI / 2;
    const intakeRing = addTorus(group, 0.155, 0.03, bodyDarkMat, 0, 0.01, 0.48);
    intakeRing.castShadow = true;
    const intakeBezel = addTorus(group, 0.205, 0.014, silverMat, 0, 0.01, 0.486);
    intakeBezel.castShadow = true;

    // Subtle glowing internal IR pulse LED (in front of the dark intake).
    const irGlow = addPlane(
      group,
      0.105,
      0.105,
      new THREE.MeshBasicMaterial({
        map: dotTexture(),
        color: 0xff5a3c,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      0,
      0.01,
      0.486
    );
    dustIrLed = irGlow;
    const irCore = addSphere(group, 0.028, makeGlowMat(0xff6a3d, 2.4), 0, 0.01, 0.497, 12, 10);
    irCore.castShadow = false;

    // A little lens hood over the inlet.
    addBox(group, 0.34, 0.06, 0.12, bodyDarkMat, 0, 0.16, 0.46);

    // Top silkscreen label.
    addPlane(
      group,
      0.82,
      0.28,
      new THREE.MeshBasicMaterial({
        map: makeCanvasTexture(512, 176, (ctx, w, h) => {
          ctx.fillStyle = '#17191d';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = 'rgba(203,213,225,0.18)';
          ctx.lineWidth = 2;
          ctx.strokeRect(5, 5, w - 10, h - 10);
          ctx.textAlign = 'center';
          ctx.fillStyle = 'rgba(226,232,240,0.82)';
          ctx.font = 'bold 30px monospace';
          ctx.fillText('SHARP', w / 2, 54);
          ctx.font = 'bold 22px monospace';
          ctx.fillStyle = 'rgba(203,213,225,0.72)';
          ctx.fillText('GP2Y1010AU0F', w / 2, 94);
          ctx.font = '15px monospace';
          ctx.fillStyle = 'rgba(148,163,184,0.65)';
          ctx.fillText('OPTICAL DUST SENSOR', w / 2, 132);
        }),
        toneMapped: false,
      }),
      0,
      0.299,
      -0.12
    ).rotation.x = -Math.PI / 2;

    // 4-pin header at the rear edge.
    addBox(group, 0.95, 0.04, 0.13, darkMat, 0, -0.24, -0.42);
    placePin('dust_sensor', group, goldMat, 'VCC', -0.45, -0.25, -0.41);
    placePin('dust_sensor', group, goldMat, 'LED', -0.15, -0.25, -0.41);
    placePin('dust_sensor', group, goldMat, 'VO', 0.15, -0.25, -0.41);
    placePin('dust_sensor', group, goldMat, 'GND', 0.45, -0.25, -0.41);

    // Silkscreen pin labels on the mini-board.
    for (const [label, px] of [['VCC', -0.45], ['LED', -0.15], ['VO', 0.15], ['GND', 0.45]]) {
      addPlane(
        group,
        0.18,
        0.7,
        new THREE.MeshBasicMaterial({
          map: makeCanvasTexture(64, 256, (ctx, w, h) => {
            ctx.clearRect(0, 0, w, h);
            ctx.save();
            ctx.translate(w / 2, h / 2);
            ctx.rotate(-Math.PI / 2);
            ctx.fillStyle = 'rgba(228,255,238,0.85)';
            ctx.font = 'bold 22px monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, 0, 0);
            ctx.restore();
          }),
          transparent: true,
          depthWrite: false,
        }),
        px,
        -0.247,
        -0.11
      ).rotation.x = -Math.PI / 2;
    }

    return { group };
  };

  // -------------------------------------------------------------------------
  // 4. i2c_lcd : 16x2 blue LCD + PCF8574 backpack
  // -------------------------------------------------------------------------

  const buildLcd = () => {
    const group = new THREE.Group();
    group.position.set(3.4, 0.6, -0.9);
    group.rotation.x = -0.25;

    const pcbMat = makeMat(0x1b4d8f, { roughness: 0.42 });
    const bezelMat = makeMat(0x9aa2ad, { roughness: 0.26, metalness: 0.82 });
    const blackMat = makeMat(0x12151a, { roughness: 0.5 });
    const darkMat = makeMat(0x07090c, { roughness: 0.5 });
    const goldMat = makeMat(0xd8b45a, { roughness: 0.28, metalness: 0.95 });
    const blueMat = makeMat(0x1d4ed8, { roughness: 0.4 });
    const silverMat = makeMat(0xc7ccd5, { roughness: 0.24, metalness: 0.9 });

    // LCD PCB.
    addBox(group, 1.34, 0.08, 0.9, pcbMat, 0, 0, -0.15);
    addBox(group, 1.36, 0.025, 0.92, makeMat(0x123a6d, { roughness: 0.5 }), 0, -0.048, -0.15);

    // Mounting holes.
    for (const hx of [-0.57, 0.57]) {
      for (const hz of [-0.47, 0.25]) {
        addCyl(group, 0.038, 0.038, 0.09, darkMat, hx, 0, hz, 14);
      }
    }

    // Metallic bezel + recessed dark LCD window.
    addBox(group, 1.16, 0.54, 0.11, bezelMat, 0, 0.075, 0.32);
    addBox(group, 1.035, 0.43, 0.115, blackMat, 0, 0.075, 0.325);
    addBox(group, 1.055, 0.035, 0.1, darkMat, 0, 0.305, 0.32);
    addBox(group, 1.055, 0.035, 0.1, darkMat, 0, -0.155, 0.32);

    // Live 512 x 192 LCD texture.
    const canvasPair = makeCanvas(512, 192);
    lcdCanvas = canvasPair;
    lcdTexture = new THREE.CanvasTexture(canvasPair.canvas);
    if (THREE.SRGBColorSpace && 'colorSpace' in lcdTexture) {
      lcdTexture.colorSpace = THREE.SRGBColorSpace;
    }
    lcdTexture.anisotropy = 8;
    const lcdScreen = addPlane(
      group,
      1.0,
      0.375,
      new THREE.MeshBasicMaterial({ map: lcdTexture, toneMapped: false }),
      0,
      0.075,
      0.39
    );
    lcdScreen.renderOrder = 2;

    // PCF8574 backpack behind the LCD.
    addBox(group, 0.56, 0.09, 0.52, makeMat(0x0c2f5e, { roughness: 0.45 }), 0, -0.01, -0.44);
    addBox(group, 0.2, 0.045, 0.16, blackMat, -0.08, 0.045, -0.44);
    addCyl(group, 0.065, 0.065, 0.07, blueMat, 0.16, 0.045, -0.55, 18);
    addBox(group, 0.12, 0.08, 0.11, silverMat, -0.2, 0.045, -0.56);

    // Backpack silkscreen.
    addPlane(
      group,
      0.48,
      0.32,
      new THREE.MeshBasicMaterial({
        map: makeCanvasTexture(256, 170, (ctx, w, h) => {
          ctx.fillStyle = '#0c2f5e';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = 'rgba(147,197,253,0.35)';
          ctx.lineWidth = 2;
          ctx.strokeRect(6, 6, w - 12, h - 12);
          ctx.fillStyle = '#bfdbfe';
          ctx.font = 'bold 20px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('PCF8574', w / 2, 44);
          ctx.font = '15px monospace';
          ctx.fillStyle = '#93c5fd';
          ctx.fillText('I2C 0x27', w / 2, 72);
          ctx.fillText('16x2 LCD', w / 2, 94);
          ctx.fillStyle = 'rgba(147,197,253,0.7)';
          ctx.font = '11px monospace';
          ctx.fillText('AIU LAB', w / 2, h - 18);
        }),
        toneMapped: false,
      }),
      0,
      0.04,
      -0.181
    ).rotation.x = -Math.PI / 2;

    // 4-pin header at the rear-bottom edge.
    addBox(group, 0.86, 0.04, 0.13, darkMat, 0, -0.035, -0.56);
    placePin('i2c_lcd', group, goldMat, 'VCC', -0.3, -0.03, -0.55);
    placePin('i2c_lcd', group, goldMat, 'SDA', -0.1, -0.03, -0.55);
    placePin('i2c_lcd', group, goldMat, 'SCL', 0.1, -0.03, -0.55);
    placePin('i2c_lcd', group, goldMat, 'GND', 0.3, -0.03, -0.55);

    // Bezel screws.
    for (const [sx, sy] of [[-0.53, 0.27], [0.53, 0.27], [-0.53, -0.12], [0.53, -0.12]]) {
      addCyl(group, 0.022, 0.022, 0.02, bezelMat, sx, sy, 0.385, 10);
    }

    // Counter-rotated desk stand: the display is tilted toward the camera,
    // while this support stays vertical and rests on the ESD mat.
    const stand = new THREE.Group();
    stand.rotation.x = 0.25;
    group.add(stand);
    addBox(stand, 0.62, 0.05, 0.5, darkMat, 0, -0.595, 0);
    addBox(stand, 0.085, 0.55, 0.085, darkMat, 0, -0.3, 0);
    addBox(stand, 0.3, 0.055, 0.17, darkMat, 0, -0.055, 0.02);
    addCyl(stand, 0.055, 0.055, 0.085, silverMat, 0, -0.018, 0.04, 14);

    return { group };
  };

  // -------------------------------------------------------------------------
  // 5. relay : 5V Songle SRD-05VDC-SL-C module
  // -------------------------------------------------------------------------

  const buildRelay = () => {
    const group = new THREE.Group();
    group.position.set(3.1, 0.25, 1.3);

    const pcbMat = makeMat(0x15803d, { roughness: 0.42 });
    const pcbEdgeMat = makeMat(0x0d5c33, { roughness: 0.5 });
    const blueMat = makeMat(0x0284c7, { roughness: 0.34, metalness: 0.08 });
    const blueDarkMat = makeMat(0x0369a1, { roughness: 0.4 });
    const termMat = makeMat(0x16a34a, { roughness: 0.42 });
    const silverMat = makeMat(0xc7ccd5, { roughness: 0.24, metalness: 0.9 });
    const goldMat = makeMat(0xd8b45a, { roughness: 0.28, metalness: 0.95 });
    const darkMat = makeMat(0x0b0d10, { roughness: 0.48 });

    // Breakout PCB.
    addBox(group, 1.32, 0.06, 1.02, pcbMat, 0, 0, 0);
    addBox(group, 1.34, 0.022, 1.04, pcbEdgeMat, 0, -0.038, 0);

    // Copper / silkscreen detail plane.
    addPlane(
      group,
      1.26,
      0.96,
      new THREE.MeshLambertMaterial({
        map: makeCanvasTexture(512, 390, (ctx, w, h) => {
          ctx.fillStyle = '#15803d';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = 'rgba(220,252,231,0.18)';
          ctx.lineWidth = 2;
          ctx.strokeRect(8, 8, w - 16, h - 16);
          ctx.strokeStyle = 'rgba(222,184,91,0.35)';
          for (let i = 0; i < 5; i++) {
            ctx.beginPath();
            ctx.moveTo(30 + i * 100, 40);
            ctx.lineTo(30 + i * 100, 330);
            ctx.stroke();
          }
          ctx.fillStyle = 'rgba(220,252,231,0.6)';
          ctx.font = 'bold 18px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('5V RELAY MODULE · ACTIVE HIGH', w / 2, 28);
          ctx.textAlign = 'left';
          ctx.fillText('VCC', 30, 358);
          ctx.fillText('IN', 168, 358);
          ctx.fillText('GND', 292, 358);
          ctx.textAlign = 'right';
          ctx.fillText('COM     NO     NC', w - 30, 358);
        }),
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
      0,
      0.0315,
      0
    ).rotation.x = -Math.PI / 2;

    // Iconic Songle bright-blue relay cube.
    addBox(group, 0.62, 0.56, 0.74, blueMat, 0, 0.34, 0.02);
    addBox(group, 0.66, 0.06, 0.78, blueDarkMat, 0, 0.635, 0.02);
    addBox(group, 0.22, 0.035, 0.66, blueDarkMat, -0.19, 0.665, 0.02);
    addBox(group, 0.22, 0.035, 0.66, blueDarkMat, 0.19, 0.665, 0.02);

    // Relay top label.
    addPlane(
      group,
      0.56,
      0.68,
      new THREE.MeshStandardMaterial({
        map: makeCanvasTexture(512, 620, (ctx, w, h) => {
          ctx.fillStyle = '#0284c7';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = 'rgba(255,255,255,0.28)';
          ctx.lineWidth = 4;
          ctx.strokeRect(16, 16, w - 32, h - 32);
          ctx.fillStyle = '#f0f9ff';
          ctx.textAlign = 'center';
          ctx.font = 'bold 96px "Trebuchet MS", sans-serif';
          ctx.fillText('Songle', w / 2, 160);
          ctx.font = 'bold 45px monospace';
          ctx.fillText('SRD-05VDC-SL-C', w / 2, 260);
          ctx.fillStyle = '#bae6fd';
          ctx.font = '38px monospace';
          ctx.fillText('10A 250VAC / 10A 30VDC', w / 2, 340);
          ctx.fillStyle = 'rgba(240,249,255,0.7)';
          ctx.font = '28px monospace';
          ctx.fillText('COIL 5VDC · 70mA', w / 2, 420);
          ctx.fillText('AIU LAB ACTUATOR', w / 2, 480);
          ctx.strokeStyle = 'rgba(240,249,255,0.22)';
          ctx.lineWidth = 3;
          for (let i = 0; i < 7; i++) {
            ctx.beginPath();
            ctx.moveTo(70, 520 + i * 10);
            ctx.lineTo(w - 70, 520 + i * 10);
            ctx.stroke();
          }
        }),
        roughness: 0.4,
        metalness: 0.1,
      }),
      0,
      0.668,
      0.02
    ).rotation.x = -Math.PI / 2;

    // Coil / contact markings on the front face.
    addPlane(
      group,
      0.5,
      0.32,
      new THREE.MeshBasicMaterial({
        map: makeCanvasTexture(256, 164, (ctx, w, h) => {
          ctx.fillStyle = '#02699d';
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = 'rgba(224,242,254,0.85)';
          ctx.font = 'bold 18px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('COIL', w / 2, 36);
          ctx.textAlign = 'left';
          ctx.fillText('+', 24, 96);
          ctx.textAlign = 'right';
          ctx.fillText('−', w - 24, 96);
          ctx.textAlign = 'center';
          ctx.font = '12px monospace';
          ctx.fillText('SRD', w / 2, 142);
        }),
        toneMapped: false,
      }),
      0,
      0.4,
      0.392
    );

    // Three green screw terminal blocks: COM / NO / NC.
    const terminalZ = 0.54;
    const terminalXs = [-0.39, 0, 0.39];
    for (const tx of terminalXs) {
      addBox(group, 0.28, 0.3, 0.3, termMat, tx, 0.185, terminalZ);
      addBox(group, 0.24, 0.035, 0.26, makeMat(0x0f7a35, { roughness: 0.45 }), tx, 0.35, terminalZ);
      addCyl(group, 0.048, 0.048, 0.05, silverMat, tx, 0.34, terminalZ, 12);
      addBox(group, 0.07, 0.15, 0.035, darkMat, tx, 0.18, terminalZ + 0.155);
    }
    registerAnchor('relay', group, 'COM', [-0.39, 0.39, terminalZ + 0.02]);
    registerAnchor('relay', group, 'NO', [0, 0.39, terminalZ + 0.02]);
    registerAnchor('relay', group, 'NC', [0.39, 0.39, terminalZ + 0.02]);

    // Signal header pins VCC / IN / GND.
    addBox(group, 0.9, 0.045, 0.13, darkMat, 0, 0.03, -0.49);
    placePin('relay', group, goldMat, 'VCC', -0.31, 0.035, -0.48);
    placePin('relay', group, goldMat, 'IN', 0, 0.035, -0.48);
    placePin('relay', group, goldMat, 'GND', 0.31, 0.035, -0.48);

    // Flyback diode, driver transistor, resistors.
    const diode = addCyl(group, 0.023, 0.023, 0.11, darkMat, 0.44, 0.075, -0.3, 10);
    diode.rotation.z = Math.PI / 2;
    addBox(group, 0.09, 0.08, 0.07, darkMat, 0.24, 0.075, -0.35);
    addBox(group, 0.08, 0.025, 0.04, makeMat(0xb45309, { roughness: 0.6 }), 0.52, 0.075, -0.12);
    addBox(group, 0.08, 0.025, 0.04, makeMat(0xb45309, { roughness: 0.6 }), -0.52, 0.075, -0.12);

    // Red PWR LED + live green/amber relay LED.
    const pwrLed = addSphere(group, 0.024, makeGlowMat(0xef4444, 1.7), -0.49, 0.075, 0.32, 10, 8);
    pwrLed.castShadow = false;
    relayLed = addSphere(group, 0.026, makeGlowMat(0x22c55e, 0.85), -0.36, 0.075, 0.32, 10, 8);
    relayLed.castShadow = false;

    addFeet(group, [-0.58, 0.58], [-0.4, 0.4], -0.04, -0.29);

    return { group };
  };

  // -------------------------------------------------------------------------
  // 6. dc_fan : 5V exhaust fan on a stand
  // -------------------------------------------------------------------------

  const buildFan = () => {
    const group = new THREE.Group();
    group.position.set(5.0, 0.85, 1.3);

    const blackMat = makeMat(0x181b20, { roughness: 0.58, metalness: 0.2 });
    const frameMat = makeMat(0x24282f, { roughness: 0.5, metalness: 0.24 });
    const bladeMat = makeMat(0x2d323b, { roughness: 0.34, metalness: 0.24 });
    const hubMat = makeMat(0x0a0c0f, { roughness: 0.38, metalness: 0.45 });
    const grillMat = makeMat(0x2b323c, { roughness: 0.46, metalness: 0.36 });
    const termMat = makeMat(0x16a34a, { roughness: 0.42 });
    const silverMat = makeMat(0xc7ccd5, { roughness: 0.24, metalness: 0.9 });
    const goldMat = makeMat(0xd8b45a, { roughness: 0.28, metalness: 0.95 });

    // Stand: weighted base + upright + tilt bracket.
    addBox(group, 1.02, 0.07, 1.02, blackMat, 0, -0.84, 0);
    addBox(group, 0.72, 0.03, 0.72, makeMat(0x0b0d10, { roughness: 0.5 }), 0, -0.79, 0);
    addBox(group, 0.15, 0.8, 0.15, blackMat, 0, -0.42, 0);
    addBox(group, 0.4, 0.12, 0.22, frameMat, 0, -0.02, 0);
    addCyl(group, 0.09, 0.09, 0.18, silverMat, 0, -0.03, 0, 18);

    // Square matte-black frame built from four bars so the rotor stays visible.
    addBox(group, 0.32, 0.18, 1.3, frameMat, 0, 0.56, 0);
    addBox(group, 0.32, 0.18, 1.3, frameMat, 0, -0.56, 0);
    addBox(group, 0.32, 0.94, 0.18, frameMat, 0, 0, 0.56);
    addBox(group, 0.32, 0.94, 0.18, frameMat, 0, 0, -0.56);

    // Circular shrouds front + back.
    for (const sx of [0.165, -0.165]) {
      const shroud = addTorus(group, 0.53, 0.055, blackMat, sx, 0, 0);
      shroud.rotation.y = Math.PI / 2;
    }
    const shroudWall = new THREE.Mesh(
      new THREE.CylinderGeometry(0.53, 0.53, 0.32, 48, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0x1a1f26,
        roughness: 0.5,
        metalness: 0.3,
        side: THREE.DoubleSide,
      })
    );
    shroudWall.rotation.z = Math.PI / 2;
    shroudWall.castShadow = true;
    group.add(shroudWall);

    // Frame corner posts / screw bosses.
    for (const sy of [-0.56, 0.56]) {
      for (const sz of [-0.56, 0.56]) {
        addCyl(group, 0.065, 0.065, 0.36, blackMat, 0, sy, sz, 14).rotation.z = Math.PI / 2;
      }
    }

    // Protective front ring + cross spokes.
    const frontRing = addTorus(group, 0.31, 0.018, grillMat, 0.205, 0, 0);
    frontRing.rotation.y = Math.PI / 2;
    addBox(group, 0.025, 1.02, 0.045, grillMat, 0.205, 0, 0);
    addBox(group, 0.025, 0.045, 1.02, grillMat, 0.205, 0, 0);
    addBox(group, 0.022, 0.9, 0.025, grillMat, 0.205, 0, 0).rotation.x = Math.PI / 4;
    addBox(group, 0.022, 0.9, 0.025, grillMat, 0.205, 0, 0).rotation.x = -Math.PI / 4;

    // Seven-blade angled rotor. The impeller spins around local +X.
    const impeller = new THREE.Group();
    impeller.position.x = 0.03;
    for (let i = 0; i < 7; i++) {
      const bladeGroup = new THREE.Group();
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.38, 0.18), bladeMat);
      blade.position.set(0, 0.25, 0);
      blade.rotation.y = 0.55;
      blade.rotation.z = 0.05;
      blade.castShadow = true;
      bladeGroup.add(blade);
      bladeGroup.rotation.x = (i / 7) * TAU;
      impeller.add(bladeGroup);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.09, 0.14, 20), hubMat);
    hub.rotation.z = Math.PI / 2;
    hub.castShadow = true;
    impeller.add(hub);
    const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.16, 16), silverMat);
    hubCap.rotation.z = Math.PI / 2;
    hubCap.position.x = 0.04;
    impeller.add(hubCap);
    group.add(impeller);

    // Back motor can + cable grommet.
    addCyl(group, 0.15, 0.15, 0.2, hubMat, -0.28, 0, 0, 20).rotation.z = Math.PI / 2;
    addCyl(group, 0.07, 0.07, 0.08, blackMat, -0.4, 0, 0.18, 14).rotation.z = Math.PI / 2;

    // Tiny cyan corner status emitters keep the black frame readable.
    for (const [cy, cz] of [[0.56, 0.56], [0.56, -0.56], [-0.56, 0.56], [-0.56, -0.56]]) {
      const emitter = addSphere(
        group,
        0.022,
        makeGlowMat(0x38bdf8, 1.4),
        0.17,
        cy,
        cz,
        8,
        6
      );
      emitter.castShadow = false;
    }

    // POS / NEG screw terminals on the lower rear.
    for (const [tz, label] of [[0.26, 'POS'], [-0.02, 'NEG']]) {
      addBox(group, 0.2, 0.18, 0.2, termMat, -0.24, -0.47, tz);
      addCyl(group, 0.04, 0.04, 0.045, silverMat, -0.24, -0.38, tz, 12);
      addPlane(
        group,
        0.16,
        0.08,
        new THREE.MeshBasicMaterial({
          map: makeCanvasTexture(64, 32, (ctx, w, h) => {
            ctx.clearRect(0, 0, w, h);
            ctx.fillStyle = 'rgba(240,253,244,0.9)';
            ctx.font = 'bold 16px monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, w / 2, h / 2);
          }),
          transparent: true,
          depthWrite: false,
          toneMapped: false,
        }),
        -0.335,
        -0.47,
        tz
      );
    }
    registerAnchor('dc_fan', group, 'POS', [-0.24, -0.33, 0.35]);
    registerAnchor('dc_fan', group, 'NEG', [-0.24, -0.33, 0.07]);

    // Label on the frame front (above the circular shroud).
    addPlane(
      group,
      0.52,
      0.13,
      new THREE.MeshBasicMaterial({
        map: makeCanvasTexture(256, 64, (ctx, w, h) => {
          ctx.clearRect(0, 0, w, h);
          ctx.fillStyle = 'rgba(186,221,255,0.85)';
          ctx.font = 'bold 20px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('DC 5V · 1200 RPM', w / 2, 26);
          ctx.fillStyle = 'rgba(147,197,253,0.52)';
          ctx.font = '13px monospace';
          ctx.fillText('EXHAUST · 7 BLADE', w / 2, 49);
        }),
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
      0.163,
      0.585,
      0
    ).rotation.y = Math.PI / 2;

    // Airflow particle streaks (blow out along local +X).
    fanStreamCount = 54;
    fanStreamSeeds = [];
    const positions = new Float32Array(fanStreamCount * 3);
    for (let i = 0; i < fanStreamCount; i++) {
      fanStreamSeeds.push({
        y: (Math.random() - 0.5) * 0.95,
        z: (Math.random() - 0.5) * 0.95,
        phase: Math.random(),
        speed: 0.32 + Math.random() * 0.55,
        size: 0.65 + Math.random() * 0.7,
      });
      positions[i * 3] = 0.3;
      positions[i * 3 + 1] = 0;
      positions[i * 3 + 2] = 0;
    }
    fanStreamGeometry = new THREE.BufferGeometry();
    fanStreamGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    fanStreamMaterial = new THREE.PointsMaterial({
      size: 0.048,
      map: dotTexture(),
      color: 0xa8ddff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    const stream = new THREE.Points(fanStreamGeometry, fanStreamMaterial);
    stream.frustumCulled = false;
    group.add(stream);

    return { group, fanImpeller: impeller, fanStreamParticles: stream };
  };

  // -------------------------------------------------------------------------
  // 7. buzzer : piezo alert module
  // -------------------------------------------------------------------------

  const buildBuzzer = () => {
    const group = new THREE.Group();
    group.position.set(2.5, 0.25, 2.6);

    const bodyMat = makeMat(0x17181b, { roughness: 0.4, metalness: 0.12 });
    const blackMat = makeMat(0x090a0c, { roughness: 0.5 });
    const silverMat = makeMat(0xc7ccd5, { roughness: 0.24, metalness: 0.9 });
    const pcbMat = makeMat(0x0e7490, { roughness: 0.42 });
    const goldMat = makeMat(0xd8b45a, { roughness: 0.28, metalness: 0.95 });

    // Module PCB + piezo cylinder.
    addBox(group, 0.86, 0.06, 0.86, pcbMat, 0, -0.16, 0);
    addBox(group, 0.88, 0.02, 0.88, makeMat(0x0a5a6e, { roughness: 0.5 }), 0, -0.198, 0);
    addCyl(group, 0.28, 0.28, 0.42, bodyMat, 0, 0.08, 0, 32);
    addCyl(group, 0.285, 0.285, 0.035, makeMat(0x212429, { roughness: 0.42 }), 0, 0.285, 0, 32);

    // Top acoustic hole + silver disc.
    addCyl(group, 0.135, 0.135, 0.032, silverMat, 0, 0.31, 0, 24);
    addCyl(group, 0.047, 0.047, 0.04, blackMat, 0, 0.322, 0, 18);
    addTorus(group, 0.075, 0.008, silverMat, 0, 0.329, 0).rotation.x = -Math.PI / 2;

    // Side vent holes.
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * TAU;
      const hx = Math.cos(angle) * 0.282;
      const hz = Math.sin(angle) * 0.282;
      addCyl(group, 0.018, 0.018, 0.03, blackMat, hx, 0.08, hz, 10).rotation.z = Math.PI / 2;
    }

    // Pin header SIG / VCC / GND.
    addBox(group, 0.72, 0.04, 0.12, blackMat, 0, -0.13, 0.34);
    placePin('buzzer', group, goldMat, 'SIG', -0.3, -0.13, 0.35);
    placePin('buzzer', group, goldMat, 'VCC', 0, -0.13, 0.35);
    placePin('buzzer', group, goldMat, 'GND', 0.3, -0.13, 0.35);

    // Three animated acoustic wave rings.
    const rings = [];
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.27, 0.335, 44),
        new THREE.MeshBasicMaterial({
          color: 0x7dd3fc,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.335;
      group.add(ring);
      rings.push({ mesh: ring, phase: i / 3, speed: 1.5 });
    }

    addFeet(group, [-0.32, 0.32], [-0.32, 0.32], -0.19, -0.29);

    return { group, buzzerRings: rings };
  };

  // -------------------------------------------------------------------------
  // 8. rgb_led : RGB status module
  // -------------------------------------------------------------------------

  const buildRgbLed = () => {
    const group = new THREE.Group();
    group.position.set(1.1, 0.22, 2.6);

    const pcbMat = makeMat(0x312e81, { roughness: 0.42 });
    const blackMat = makeMat(0x0b0d10, { roughness: 0.48 });
    const silverMat = makeMat(0xc7ccd5, { roughness: 0.24, metalness: 0.9 });
    const goldMat = makeMat(0xd8b45a, { roughness: 0.28, metalness: 0.95 });

    // Mini PCB + header base.
    addBox(group, 0.8, 0.06, 0.6, pcbMat, 0, 0, 0);
    addBox(group, 0.82, 0.02, 0.62, makeMat(0x242158, { roughness: 0.5 }), 0, -0.038, 0);
    addBox(group, 0.66, 0.04, 0.12, blackMat, 0, 0.03, 0.28);

    // 4-pin header (R / G / B / GND).
    placePin('rgb_led', group, goldMat, 'R', -0.27, 0.03, 0.3);
    placePin('rgb_led', group, goldMat, 'G', -0.09, 0.03, 0.3);
    placePin('rgb_led', group, goldMat, 'B', 0.09, 0.03, 0.3);
    placePin('rgb_led', group, goldMat, 'GND', 0.27, 0.03, 0.3);

    // Series resistors.
    for (const rx of [-0.27, -0.09, 0.09]) {
      addBox(group, 0.035, 0.022, 0.065, makeMat(0x8a5b32, { roughness: 0.6 }), rx, 0.05, 0.15);
    }

    // Frosted translucent LED dome.
    const domeMat = new THREE.MeshStandardMaterial({
      color: 0xf8fbff,
      emissive: 0x22c55e,
      emissiveIntensity: 0.9,
      roughness: 0.16,
      metalness: 0.04,
      transparent: true,
      opacity: 0.86,
    });
    const ledBase = addCyl(group, 0.075, 0.075, 0.06, silverMat, 0, 0.07, 0, 16);
    ledBase.castShadow = true;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.145, 28, 20), domeMat);
    dome.position.set(0, 0.2, 0);
    dome.scale.y = 1.15;
    dome.castShadow = true;
    group.add(dome);
    // Fake specular hot-spot.
    addSphere(
      group,
      0.035,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        toneMapped: false,
      }),
      -0.045,
      0.28,
      0.04,
      10,
      8
    ).castShadow = false;

    // Dedicated PointLight for the dome glow.
    const light = new THREE.PointLight(0x22c55e, 1.25, 2.6, 2);
    light.position.set(0, 0.3, 0);
    group.add(light);

    addFeet(group, [-0.3, 0.3], [-0.2, 0.2], -0.03, -0.26);

    return { group, rgbDome: dome, rgbLight: light };
  };

  // -------------------------------------------------------------------------
  // 9. push_button : tactile switch module
  // -------------------------------------------------------------------------

  const buildButton = () => {
    const group = new THREE.Group();
    group.position.set(-1.5, 0.22, 2.6);

    const pcbMat = makeMat(0x0e7490, { roughness: 0.42 });
    const frameMat = makeMat(0xb8bec6, { roughness: 0.25, metalness: 0.85 });
    const capMat = makeMat(0x20242a, { roughness: 0.34, metalness: 0.12 });
    const blackMat = makeMat(0x0b0d10, { roughness: 0.48 });
    const goldMat = makeMat(0xd8b45a, { roughness: 0.28, metalness: 0.95 });

    // Module PCB.
    addBox(group, 0.9, 0.06, 0.9, pcbMat, 0, 0, 0);
    addBox(group, 0.92, 0.02, 0.92, makeMat(0x0a5a6e, { roughness: 0.5 }), 0, -0.038, 0);

    // Silver square frame.
    addBox(group, 0.5, 0.14, 0.5, frameMat, 0, 0.1, 0);
    addBox(group, 0.42, 0.05, 0.42, blackMat, 0, 0.155, 0);
    // Tiny corner tabs.
    for (const [tx, tz] of [[-0.27, -0.27], [0.27, -0.27], [-0.27, 0.27], [0.27, 0.27]]) {
      addBox(group, 0.09, 0.1, 0.09, frameMat, tx, 0.08, tz);
    }

    // Clickable dark cap (animated by pressButtonAnim).
    const cap = addCyl(group, 0.165, 0.17, 0.11, capMat, 0, 0.205, 0, 28);
    cap.userData.restY = cap.position.y;
    addTorus(group, 0.15, 0.012, frameMat, 0, 0.258, 0).rotation.x = -Math.PI / 2;
    const capDot = addCyl(group, 0.045, 0.045, 0.012, makeMat(0x3a4048, { roughness: 0.5 }), 0, 0.262, 0, 18);
    capDot.castShadow = false;
    capDot.userData.capDot = true;

    // SIG / GND pins at the rear edge.
    addBox(group, 0.56, 0.04, 0.12, blackMat, 0, 0.03, -0.42);
    placePin('push_button', group, goldMat, 'SIG', -0.16, 0.03, -0.41);
    placePin('push_button', group, goldMat, 'GND', 0.16, 0.03, -0.41);

    // Pull-up resistor + activity LED.
    addBox(group, 0.08, 0.025, 0.04, makeMat(0x8a5b32, { roughness: 0.6 }), 0.3, 0.05, -0.18);
    addSphere(group, 0.018, makeGlowMat(0x38bdf8, 0.9), 0.34, 0.065, 0.06, 8, 6).castShadow = false;

    addFeet(group, [-0.34, 0.34], [-0.34, 0.34], -0.03, -0.26);

    return { group, buttonCap: cap };
  };

  // -------------------------------------------------------------------------
  // 10. mqtt_cloud : floating Mosquitto + Express server stack
  // -------------------------------------------------------------------------

  const buildMqttCloud = () => {
    const group = new THREE.Group();
    group.position.set(0, 1.55, -2.9);

    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x0f1c2e,
      roughness: 0.12,
      metalness: 0.5,
      transparent: true,
      opacity: 0.74,
    });
    const innerMat = makeMat(0x080f1c, { roughness: 0.38, metalness: 0.55 });
    const railMat = makeMat(0x0b1220, { roughness: 0.35, metalness: 0.6 });
    const silverMat = makeMat(0xc7ccd5, { roughness: 0.24, metalness: 0.9 });
    const amberMat = makeMat(0xf59e0b, { roughness: 0.24, metalness: 0.82 });

    // Two stacked translucent server units.
    addBox(group, 1.5, 0.5, 0.62, glassMat, 0, 0.36, 0);
    addBox(group, 1.5, 0.5, 0.62, glassMat, 0, -0.25, 0);

    // Inner chassis + front vent panels.
    addBox(group, 1.34, 0.36, 0.45, innerMat, 0, 0.36, -0.03);
    addBox(group, 1.34, 0.36, 0.45, innerMat, 0, -0.25, -0.03);

    // Side rails + feet.
    addBox(group, 0.075, 1.16, 0.075, railMat, -0.79, 0.055, 0);
    addBox(group, 0.075, 1.16, 0.075, railMat, 0.79, 0.055, 0);
    addBox(group, 1.42, 0.035, 0.6, railMat, 0, -0.525, 0);
    for (const fx of [-0.55, 0.55]) {
      addBox(group, 0.16, 0.06, 0.16, makeMat(0x050a12, { roughness: 0.45 }), fx, -0.57, 0.18);
    }

    // Front label (upper unit).
    addPlane(
      group,
      1.38,
      0.42,
      new THREE.MeshBasicMaterial({
        map: makeCanvasTexture(768, 236, (ctx, w, h) => {
          ctx.fillStyle = '#07111f';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = 'rgba(56,189,248,0.35)';
          ctx.lineWidth = 3;
          ctx.strokeRect(8, 8, w - 16, h - 16);
          ctx.textAlign = 'center';
          ctx.fillStyle = '#7dd3fc';
          ctx.font = 'bold 54px "Trebuchet MS", sans-serif';
          ctx.fillText('Mosquitto', w / 2, 76);
          ctx.fillStyle = '#bae6fd';
          ctx.font = 'bold 30px monospace';
          ctx.fillText('MQTTS :8883  ·  TLS', w / 2, 124);
          ctx.fillStyle = '#a7f3d0';
          ctx.font = '26px monospace';
          ctx.fillText('Express R8 + SQLite', w / 2, 172);
          ctx.fillStyle = 'rgba(148,163,184,0.75)';
          ctx.font = '17px monospace';
          ctx.fillText('aiu/lab/air/{data,telemetry,control}', w / 2, 208);
        }),
        toneMapped: false,
      }),
      0,
      0.38,
      0.315
    );

    // Front label (lower unit).
    addPlane(
      group,
      1.38,
      0.4,
      new THREE.MeshBasicMaterial({
        map: makeCanvasTexture(768, 224, (ctx, w, h) => {
          ctx.fillStyle = '#07111f';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = 'rgba(56,189,248,0.22)';
          ctx.lineWidth = 2;
          ctx.strokeRect(8, 8, w - 16, h - 16);
          ctx.strokeStyle = 'rgba(125,211,252,0.18)';
          for (let i = 0; i < 9; i++) {
            ctx.beginPath();
            ctx.moveTo(40, 34 + i * 18);
            ctx.lineTo(w - 40, 34 + i * 18);
            ctx.stroke();
          }
          ctx.textAlign = 'left';
          ctx.fillStyle = '#e0f2fe';
          ctx.font = 'bold 24px monospace';
          ctx.fillText('NODE 01', 46, 96);
          ctx.fillStyle = '#93c5fd';
          ctx.font = '20px monospace';
          ctx.fillText('TLS 1.3 · QoS 1', 46, 128);
          ctx.fillStyle = '#a7f3d0';
          ctx.font = '18px monospace';
          ctx.fillText('persist: sqlite', 46, 158);
          ctx.fillStyle = 'rgba(148,163,184,0.7)';
          ctx.font = '15px monospace';
          ctx.fillText('R8 RULE ENGINE', 46, 190);
          // Activity LEDs.
          for (let i = 0; i < 3; i++) {
            ctx.fillStyle = ['#22c55e', '#38bdf8', '#f59e0b'][i];
            ctx.beginPath();
            ctx.arc(w - 60 - i * 30, 196, 6, 0, TAU);
            ctx.fill();
          }
        }),
        toneMapped: false,
      }),
      0,
      -0.27,
      0.315
    );

    // TLS padlock badge.
    addBox(group, 0.15, 0.12, 0.07, amberMat, 0.62, -0.075, 0.35);
    const shackle = addTorus(group, 0.055, 0.014, amberMat, 0.62, 0.01, 0.35, Math.PI);
    shackle.rotation.z = 0;
    addSphere(group, 0.018, makeGlowMat(0x22c55e, 1.8), 0.62, -0.075, 0.39, 8, 6).castShadow = false;

    // Tiny top status LED strip.
    for (let i = 0; i < 4; i++) {
      addSphere(
        group,
        0.018,
        makeGlowMat(i % 2 === 0 ? 0x22c55e : 0x38bdf8, 1.4),
        -0.42 + i * 0.16,
        0.635,
        0.16,
        8,
        6
      ).castShadow = false;
    }

    // Small "cloud upload" antenna.
    addCyl(group, 0.018, 0.018, 0.26, silverMat, 0.62, 0.76, -0.05, 10);
    addSphere(group, 0.045, makeGlowMat(0x38bdf8, 1.4), 0.62, 0.9, -0.05, 12, 10).castShadow = false;

    return { group };
  };

  // -------------------------------------------------------------------------
  // Build and register every module
  // -------------------------------------------------------------------------

  finalizePart('pi_hat', buildPiHat());
  finalizePart('dht11', buildDht11());
  finalizePart('dust_sensor', buildDustSensor());
  finalizePart('i2c_lcd', buildLcd());
  finalizePart('relay', buildRelay());
  const fanResult = finalizePart('dc_fan', buildFan());
  fanImpeller = fanResult.fanImpeller;
  fanStreamParticles = fanResult.fanStreamParticles;
  buzzerRings = finalizePart('buzzer', buildBuzzer()).buzzerRings;
  const rgbResult = finalizePart('rgb_led', buildRgbLed());
  rgbDome = rgbResult.rgbDome;
  rgbLight = rgbResult.rgbLight;
  buttonCap = finalizePart('push_button', buildButton()).buttonCap;
  finalizePart('mqtt_cloud', buildMqttCloud());

  // A click can call buttonCap.press(); sceneApp may also set userData.pressed.
  buttonCap.press = () => {
    buttonCap.userData.pressed = true;
    buttonCap.userData.pressTimer = 0.2;
  };
  buttonCap.userData.pressed = false;
  buttonCap.userData.pressTimer = 0;

  // -------------------------------------------------------------------------
  // Animated jumper wires
  // -------------------------------------------------------------------------

  const connectorGeo = new THREE.BoxGeometry(0.058, 0.058, 0.13);
  const connectorMat = new THREE.MeshStandardMaterial({
    color: 0x111318,
    roughness: 0.4,
    metalness: 0.1,
  });
  const startTangent = new THREE.Vector3(0, 0, 1);

  const orientConnector = (connector, at, tangent) => {
    connector.position.copy(at);
    if (tangent.lengthSq() > 1e-8) {
      connector.quaternion.setFromUnitVectors(startTangent, tangent.clone().normalize());
    }
  };

  WIRES.forEach((wire, wireIndex) => {
    const [fromPart, fromPin] = wire.from;
    const [toPart, toPin] = wire.to;
    const a = pinAnchors[fromPart] ? pinAnchors[fromPart][fromPin] : null;
    const b = pinAnchors[toPart] ? pinAnchors[toPart][toPin] : null;

    if (!a || !b) {
      console.warn(
        `[hardwareBuilder] Missing pin anchor for wire "${wire.id}": ` +
          `${fromPart}.${fromPin} -> ${toPart}.${toPin}`
      );
      return;
    }

    const dist = a.distanceTo(b);
    const lift = clamp(0.14 + dist * 0.085, 0.18, 0.44);

    // Spread parallel jumpers sideways so they do not z-fight.
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const planar = Math.hypot(dx, dz) || 1;
    const sideX = -dz / planar;
    const sideZ = dx / planar;
    const spread = ((wireIndex % 5) - 2) * 0.025;

    const startUp = a.clone().add(new THREE.Vector3(0, 0.055, 0));
    const endUp = b.clone().add(new THREE.Vector3(0, 0.055, 0));

    const c1 = a.clone().lerp(b, 0.33);
    c1.y += lift;
    c1.x += sideX * spread;
    c1.z += sideZ * spread;

    const c2 = a.clone().lerp(b, 0.67);
    c2.y += lift;
    c2.x += sideX * spread;
    c2.z += sideZ * spread;

    const curve = new THREE.CatmullRomCurve3([a.clone(), startUp, c1, c2, endUp, b.clone()]);
    const thickness = wire.thickness || 0.022;
    const tubeGeo = new THREE.TubeGeometry(curve, 36, thickness, 8, false);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: wire.color || 0x3b82f6,
      roughness: 0.46,
      metalness: 0.06,
    });
    const tube = new THREE.Mesh(tubeGeo, tubeMat);
    tube.castShadow = true;
    tube.receiveShadow = true;

    const startPlug = new THREE.Mesh(connectorGeo, connectorMat);
    const endPlug = new THREE.Mesh(connectorGeo, connectorMat);
    orientConnector(startPlug, a, curve.getTangentAt(0.02));
    orientConnector(endPlug, b, curve.getTangentAt(0.98));

    const wireGroup = new THREE.Group();
    wireGroup.name = wire.id;
    wireGroup.userData.wireId = wire.id;
    wireGroup.userData.partId = wire.partId;
    wireGroup.add(tube, startPlug, endPlug);
    scene.add(wireGroup);

    const totalIndices = tubeGeo.index ? tubeGeo.index.count : tubeGeo.attributes.position.count;

    const wireEntry = {
      id: wire.id,
      wireId: wire.id,
      partId: wire.partId,
      label: wire.label,
      group: wireGroup,
      object3D: wireGroup,
      mesh: tube,
      tube,
      tubeGeo,
      startPlug,
      endPlug,
      curve,
      totalIndices,
    };
    // Let `wireMeshes.forEach((wire) => { wire.visible = false; })` work too.
    Object.defineProperty(wireEntry, 'visible', {
      enumerable: true,
      get: () => wireGroup.visible,
      set: (value) => {
        wireGroup.visible = Boolean(value);
      },
    });
    wireMeshes.push(wireEntry);
    wireMeshes[wire.id] = wireEntry;
  });

  // -------------------------------------------------------------------------
  // Airborne dust cloud (180 micro-specks)
  // -------------------------------------------------------------------------

  const DUST_COUNT = 180;
  const dustRandom = mulberry32(20261207);
  const dustPositions = new Float32Array(DUST_COUNT * 3);
  const dustBase = [];
  const dustPhases = new Float32Array(DUST_COUNT);
  const dustSpeeds = new Float32Array(DUST_COUNT);
  const dustSizes = new Float32Array(DUST_COUNT);

  for (let i = 0; i < DUST_COUNT; i++) {
    // Hover above the dust sensor and Pi/HAT, biased to the front of the bench.
    const x = -2.0 + dustRandom() * 3.9;
    const y = 0.36 + dustRandom() * 1.55;
    const z = 0.25 + dustRandom() * 2.75;
    dustBase.push(new THREE.Vector3(x, y, z));
    dustPhases[i] = dustRandom();
    dustSpeeds[i] = 0.28 + dustRandom() * 0.7;
    dustSizes[i] = 0.75 + dustRandom() * 0.85;
    dustPositions[i * 3] = x;
    dustPositions[i * 3 + 1] = y;
    dustPositions[i * 3 + 2] = z;
  }

  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustMaterial = new THREE.PointsMaterial({
    size: 0.052,
    map: dotTexture(),
    color: 0xbec9d4,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    sizeAttenuation: true,
  });
  dustCloud = new THREE.Points(dustGeometry, dustMaterial);
  dustCloud.frustumCulled = false;
  dustCloud.renderOrder = 3;
  scene.add(dustCloud);

  dustCloudState = {
    base: dustBase,
    phases: dustPhases,
    speeds: dustSpeeds,
    sizes: dustSizes,
  };

  // Drift direction: from the dust sensor towards the exhaust fan.
  const dustSource = new THREE.Vector3(-0.4, 0.3, 2.3);
  const fanPosition = new THREE.Vector3(5.0, 0.85, 1.3);
  const driftDir = new THREE.Vector3().subVectors(fanPosition, dustSource).normalize();

  // -------------------------------------------------------------------------
  // MQTTS packet path (pi_hat <-> mqtt_cloud)
  // -------------------------------------------------------------------------

  const packetCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.7, 0.15),
    new THREE.Vector3(0.15, 1.7, -0.5),
    new THREE.Vector3(1.0, 2.55, -1.35),
    new THREE.Vector3(0.25, 2.75, -2.25),
    new THREE.Vector3(-0.75, 2.4, -2.7),
    new THREE.Vector3(0, 1.55, -2.9),
  ]);

  mqttPathLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(packetCurve.getPoints(80)),
    new THREE.LineDashedMaterial({
      color: 0x3b82f6,
      dashSize: 0.115,
      gapSize: 0.095,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      toneMapped: false,
    })
  );
  mqttPathLine.computeLineDistances();
  scene.add(mqttPathLine);

  const packetColors = [0x38bdf8, 0xa78bfa];
  for (let i = 0; i < 2; i++) {
    const color = packetColors[i];
    const packet = new THREE.Group();

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 16, 12),
      new THREE.MeshBasicMaterial({ color, toneMapped: false })
    );
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(0.135, 18, 14),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      })
    );
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.115, 0.011, 8, 28),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      })
    );
    halo.rotation.x = Math.PI / 2;
    packet.add(core, glow, halo);
    packet.visible = false;
    scene.add(packet);

    mqttPackets.push({
      group: packet,
      core,
      glow,
      halo,
      curve: packetCurve,
      t: i === 0 ? 0.06 : 0.56,
      dir: i === 0 ? 1 : -1,
      speed: i === 0 ? 0.085 : 0.07,
      phase: i * Math.PI,
      baseColor: color,
    });
  }

  // -------------------------------------------------------------------------
  // Highlight support (hover / selected part)
  // -------------------------------------------------------------------------

  const HIGHLIGHT_COLOR = 0x0ea5e9;
  const HIGHLIGHT_EMISSIVE_INTENSITY = 0.08;
  const HIGHLIGHT_RING_Y = 0.015;

  const setGroupHighlight = (group, on) => {
    if (!group) return;
    group.traverse((child) => {
      if (!child.isMesh) return;
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) {
        if (!material || !material.emissive) continue;
        if (on) {
          if (!savedEmissives.has(material)) {
            savedEmissives.set(material, {
              color: material.emissive.getHex(),
              intensity: material.emissiveIntensity == null ? 1 : material.emissiveIntensity,
            });
          }
          // A restrained cyan tint keeps matte black plastic (Sharp sensor,
          // LCD bezel) dark while still reading as selected on screen.
          material.emissive.setHex(HIGHLIGHT_COLOR);
          material.emissiveIntensity = HIGHLIGHT_EMISSIVE_INTENSITY;
        } else if (savedEmissives.has(material)) {
          const saved = savedEmissives.get(material);
          material.emissive.setHex(saved.color);
          material.emissiveIntensity = saved.intensity;
          savedEmissives.delete(material);
        }
      }
    });
  };

  const buildHighlightRing = () => {
    if (highlightRing) return;

    highlightRing = new THREE.Group();
    highlightRing.visible = false;

    highlightRingCore = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1, 96),
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      })
    );
    highlightRingCore.rotation.x = -Math.PI / 2;
    highlightRing.add(highlightRingCore);

    highlightRingHalo = new THREE.Mesh(
      new THREE.RingGeometry(1.02, 1.12, 96),
      new THREE.MeshBasicMaterial({
        color: 0x0ea5e9,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      })
    );
    highlightRingHalo.rotation.x = -Math.PI / 2;
    highlightRing.add(highlightRingHalo);

    highlightOrbitDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 12, 8),
      new THREE.MeshBasicMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      })
    );
    highlightRing.add(highlightOrbitDot);

    scene.add(highlightRing);
  };

  function updateHighlightRing(dt) {
    if (!highlightRing || !highlightRing.visible) return;

    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    highlightRingTime += step;
    highlightOrbitAngle = (highlightOrbitAngle + step * 0.85) % TAU;

    const pulse = 0.5 + 0.5 * Math.sin(highlightRingTime * 2.4);
    highlightRingCore.scale.setScalar(highlightRingRadius * (1 + pulse * 0.018));
    highlightRingHalo.scale.setScalar(highlightRingRadius * (1 + pulse * 0.045));
    highlightRingCore.material.opacity = 0.42 + pulse * 0.26;
    highlightRingHalo.material.opacity = 0.08 + pulse * 0.12;

    const orbitX = Math.cos(highlightOrbitAngle) * highlightRingRadius * 1.08;
    const orbitZ = Math.sin(highlightOrbitAngle) * highlightRingRadius * 1.08;
    highlightOrbitDot.position.set(orbitX, 0.012, orbitZ);
    const dotPulse = 0.82 + 0.18 * Math.sin(highlightRingTime * 5.5);
    highlightOrbitDot.scale.setScalar(dotPulse);
    highlightOrbitDot.material.opacity = 0.62 + 0.32 * dotPulse;
  }

  const placeHighlightRing = (group) => {
    if (!group) {
      if (highlightRing) highlightRing.visible = false;
      return;
    }

    buildHighlightRing();

    // Measure the part at its natural scale so the reveal pop animation
    // (group.scale) never shrinks the ring footprint.
    const savedScale = group.scale.clone();
    group.scale.set(1, 1, 1);
    group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(group);
    group.scale.copy(savedScale);
    group.updateMatrixWorld(true);

    if (box.isEmpty()) {
      highlightRing.visible = false;
      return;
    }

    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    highlightRingRadius = clamp(Math.max(size.x, size.z) * 0.62 + 0.06, 0.24, 4.6);
    highlightRing.position.set(center.x, HIGHLIGHT_RING_Y, center.z);
    highlightRingTime = 0;
    highlightOrbitAngle = 0;
    highlightRing.visible = true;
    updateHighlightRing(0);
  };

  // -------------------------------------------------------------------------
  // LCD renderer (512 x 192)
  // -------------------------------------------------------------------------

  function updateLCD(line1, line2, isAlert) {
    if (!lcdCanvas || !lcdTexture) return;
    const { ctx, canvas } = lcdCanvas;
    const w = canvas.width;
    const h = canvas.height;
    const cols = 16;
    const rows = 2;
    const cellW = w / cols;
    const cellH = h / rows;

    const text1 = String(line1 == null ? '' : line1).slice(0, cols);
    const text2 = String(line2 == null ? '' : line2).slice(0, cols);
    const alert = Boolean(isAlert);
    const argsKey = `${text1}|${text2}|${alert}`;
    if (argsKey === lastLcdArgs) return;
    lastLcdArgs = argsKey;

    // Backlit panel background.
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    if (alert) {
      bg.addColorStop(0, '#2a0d08');
      bg.addColorStop(0.5, '#180707');
      bg.addColorStop(1, '#0f0404');
    } else {
      bg.addColorStop(0, '#06243d');
      bg.addColorStop(0.5, '#03192c');
      bg.addColorStop(1, '#02111f');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Backlight glow.
    const glow = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w / 1.25);
    glow.addColorStop(0, alert ? 'rgba(251,191,36,0.12)' : 'rgba(56,189,248,0.16)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Character-cell grid (very subtle, like a real character LCD).
    ctx.strokeStyle = alert ? 'rgba(251,191,36,0.09)' : 'rgba(103,232,249,0.08)';
    ctx.lineWidth = 1;
    for (let c = 0; c <= cols; c++) {
      ctx.beginPath();
      ctx.moveTo(c * cellW, 0);
      ctx.lineTo(c * cellW, h);
      ctx.stroke();
    }
    for (let r = 0; r <= rows; r++) {
      ctx.beginPath();
      ctx.moveTo(0, r * cellH);
      ctx.lineTo(w, r * cellH);
      ctx.stroke();
    }

    // Text.
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.font = 'bold 33px "Courier New", monospace';
    const colors = alert ? ['#fbbf24', '#f87171'] : ['#67e8f9', '#4ade80'];
    const lines = [text1, text2];
    for (let r = 0; r < rows; r++) {
      ctx.fillStyle = colors[r];
      ctx.shadowColor = colors[r];
      ctx.shadowBlur = 10;
      const y = r * cellH + cellH / 2 + 1;
      const line = lines[r];
      for (let c = 0; c < line.length; c++) {
        ctx.fillText(line[c], c * cellW + cellW / 2, y);
      }
    }
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';

    // A small blinking-block cursor at the end of line 2.
    const cursorAlpha = alert ? 0.85 : 0.6;
    ctx.fillStyle = alert ? `rgba(248,113,113,${cursorAlpha})` : `rgba(74,222,128,${cursorAlpha})`;
    const cx = Math.min(cols - 1, text2.length) * cellW + 5;
    ctx.fillRect(cx, cellH + cellH - 16, cellW - 10, 5);

    // Panel vignette + scanlines.
    const vignette = ctx.createRadialGradient(w / 2, h / 2, h * 0.25, w / 2, h / 2, h * 0.8);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.32)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.018)';
    for (let y = 0; y < h; y += 4) {
      ctx.fillRect(0, y, w, 1);
    }

    lcdTexture.needsUpdate = true;
  }

  // -------------------------------------------------------------------------
  // Relay / RGB status
  // -------------------------------------------------------------------------

  function setRelay(on) {
    if (!relayLed || !relayLed.material) return;
    const active = Boolean(on);
    const color = active ? 0xf59e0b : 0x22c55e;
    relayLed.material.color.setHex(0x050608);
    relayLed.material.emissive.setHex(color);
    relayLed.material.emissiveIntensity = active ? 2.1 : 0.8;
  }

  const RGB_COLORS = {
    green: 0x22c55e,
    amber: 0xf59e0b,
    yellow: 0xf59e0b,
    red: 0xef4444,
    blue: 0x3b82f6,
    off: 0x30353d,
  };

  function setRgbLed(mode, pulsePhase) {
    let key = String(mode || 'green').toLowerCase();
    if (key.includes('alert') || key.includes('danger') || key.includes('red')) key = 'red';
    else if (key.includes('warn') || key.includes('amber')) key = 'amber';
    else if (key.includes('blue')) key = 'blue';
    else if (key.includes('off')) key = 'off';
    else if (key.includes('green') || key.includes('ok')) key = 'green';
    const color = RGB_COLORS[key] == null ? RGB_COLORS.green : RGB_COLORS[key];
    const phase = Number.isFinite(pulsePhase) ? pulsePhase : 0;
    const pulse = key === 'red' ? 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(phase * TAU)) : 1;
    const off = key === 'off';

    if (rgbDome && rgbDome.material) {
      rgbDome.material.color.setHex(off ? 0xd7dde5 : color);
      rgbDome.material.emissive.setHex(color);
      rgbDome.material.emissiveIntensity = off ? 0 : 0.55 + 1.45 * pulse;
      rgbDome.material.opacity = off ? 0.5 : 0.86;
    }
    if (rgbLight) {
      rgbLight.color.setHex(color);
      rgbLight.intensity = off ? 0 : 0.65 + 1.05 * pulse;
    }
  }

  // -------------------------------------------------------------------------
  // Dust / fan / buzzer / MQTT animation
  // -------------------------------------------------------------------------

  function setDustLevel(dustVal, fanOn, dt) {
    if (!dustCloud || !dustCloudState) return;
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    const dust = Math.max(0, Number(dustVal) || 0);
    const level = clamp01(dust / 500);
    const warm = clamp01((dust - 480) / 320);

    // Ease the fan airflow.
    fanFlow += ((fanOn ? 1 : 0) - fanFlow) * Math.min(1, step * 2.4);
    dustFlowTime += step;

    // Visible count follows dust density (and clears when the fan runs).
    const visibleFraction = clamp01(dust / 500) * (1 - fanFlow * 0.62);
    const visibleCount = Math.floor(DUST_COUNT * visibleFraction);
    dustCloud.geometry.setDrawRange(0, visibleCount);

    // Haze opacity + warm colour shift above 500 ug/m3.
    dustCloud.material.opacity =
      clamp01(dust / 650) * (fanOn ? 0.3 : 0.9) * (0.35 + 0.65 * (1 - fanFlow * 0.5));
    const cool = new THREE.Color(0xaebdca);
    const hot = new THREE.Color(0xe8a75c);
    dustCloud.material.color.copy(cool).lerp(hot, warm);
    dustCloud.material.size = 0.046 + level * 0.018;

    // Drift the specks toward the exhaust fan, then past it.
    const positionAttr = dustCloud.geometry.attributes.position;
    const { base, phases, speeds } = dustCloudState;
    for (let i = 0; i < DUST_COUNT; i++) {
      const b = base[i];
      const speed = speeds[i];
      const cycle = (phases[i] + dustFlowTime * speed * (0.12 + fanFlow * 0.75)) % 1;
      const drift = cycle * fanFlow * 3.4;
      const swirl = Math.sin(globalTime * 0.8 + phases[i] * TAU) * 0.055;
      const rise = Math.cos(globalTime * 0.55 + phases[i] * TAU) * 0.035;
      positionAttr.setXYZ(
        i,
        b.x + driftDir.x * drift + swirl,
        b.y + driftDir.y * drift + rise,
        b.z + driftDir.z * drift + swirl * 0.6
      );
    }
    positionAttr.needsUpdate = true;

    // The Sharp sensor's internal IR LED pulses harder in dusty air.
    if (dustIrLed && dustIrLed.material) {
      dustIrLed.material.opacity =
        0.3 + clamp01(dust / 550) * 0.45 + 0.06 * Math.sin(globalTime * 7.5);
    }
  }

  function updateBuzzer(active, dt) {
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    for (const ring of buzzerRings) {
      if (active) {
        ring.phase = (ring.phase + step * ring.speed) % 1;
        const scale = 0.55 + ring.phase * 2.15;
        ring.mesh.scale.setScalar(scale);
        ring.mesh.material.opacity = (1 - ring.phase) * 0.62;
      } else {
        ring.phase = 0;
        ring.mesh.material.opacity = 0;
        ring.mesh.scale.setScalar(0.55);
      }
    }
  }

  function updateFan(fanOn, dt) {
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    globalTime += step;

    if (fanImpeller) {
      fanSpeed += ((fanOn ? 1 : 0) - fanSpeed) * Math.min(1, step * 3.2);
      fanImpeller.rotation.x += fanSpeed * step * 17.5;
    }

    if (fanStreamParticles && fanStreamGeometry && fanStreamMaterial) {
      fanStreamMaterial.opacity = fanSpeed * 0.42;
      streamFlowTime += step;
      const positionAttr = fanStreamGeometry.attributes.position;
      for (let i = 0; i < fanStreamCount; i++) {
        const seed = fanStreamSeeds[i];
        const t = (seed.phase + streamFlowTime * seed.speed * (0.4 + fanSpeed)) % 1;
        const x = 0.3 + t * 2.9;
        const spread = 0.55 + t * 1.45;
        positionAttr.setXYZ(i, x, seed.y * spread, seed.z * spread);
      }
      positionAttr.needsUpdate = true;
    }

    // Subtle Wi-Fi beacon pulse.
    if (wifiBeacon && wifiBeacon.material) {
      const pulse = 0.5 + 0.5 * Math.sin(globalTime * 3.2);
      wifiBeacon.material.opacity = 0.28 + pulse * 0.38;
      const s = 0.85 + pulse * 0.2;
      wifiBeacon.scale.set(s, s, s);
    }
  }

  function updateMqttPackets(active, isAlert, dt) {
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    const speedMult = isAlert ? 2.6 : 1;

    if (mqttPathLine && mqttPathLine.material) {
      mqttPathLine.material.opacity = active ? 0.36 : 0.14;
      mqttPathLine.material.color.setHex(isAlert ? 0xef4444 : 0x3b82f6);
    }

    for (const packet of mqttPackets) {
      packet.group.visible = Boolean(active);
      if (!active) continue;

      const packetColor = isAlert ? 0xef4444 : packet.baseColor;
      packet.core.material.color.setHex(packetColor);
      packet.glow.material.color.setHex(packetColor);
      packet.halo.material.color.setHex(packetColor);

      packet.t += packet.dir * packet.speed * speedMult * step;
      if (packet.t > 1) packet.t -= 1;
      if (packet.t < 0) packet.t += 1;

      const point = packet.curve.getPointAt(clamp01(packet.t));
      packet.group.position.copy(point);

      const pulse = 1 + 0.16 * Math.sin(globalTime * 6 + packet.phase + packet.t * TAU * 2);
      packet.glow.scale.setScalar(pulse);
      const corePulse = 0.9 + 0.14 * Math.sin(globalTime * 9 + packet.phase);
      packet.core.scale.setScalar(corePulse);
      packet.halo.rotation.z += step * 1.8;
      packet.halo.material.opacity = 0.35 + 0.22 * Math.sin(globalTime * 4 + packet.phase);
    }
  }

  // -------------------------------------------------------------------------
  // Wire draw-on animation
  // -------------------------------------------------------------------------

  function setWireProgress(wireObj, t) {
    let wire = wireObj;
    if (typeof wire === 'string') wire = wireMeshes[wire];
    if (!wire || !wire.tubeGeo) return;

    const progress = clamp01(Number.isFinite(t) ? t : 0);
    const count = Math.floor(wire.totalIndices * progress);
    wire.tubeGeo.setDrawRange(0, count);
    wire.tube.visible = count > 0;
    wire.startPlug.visible = progress > 0.02;
    wire.endPlug.visible = progress >= 0.98;
  }

  // -------------------------------------------------------------------------
  // Part highlight
  // -------------------------------------------------------------------------

  function setHighlightedPart(partId) {
    if (currentHighlight === partId) return;

    if (highlightedGroup) {
      setGroupHighlight(highlightedGroup, false);
      highlightedGroup = null;
    }

    currentHighlight = partId || null;
    if (partId && partGroups[partId]) {
      highlightedGroup = partGroups[partId];
      setGroupHighlight(highlightedGroup, true);
      placeHighlightRing(highlightedGroup);
    } else {
      placeHighlightRing(null);
    }
  }

  // -------------------------------------------------------------------------
  // Push-button press animation
  // -------------------------------------------------------------------------

  function pressButtonAnim(dt) {
    if (!buttonCap) return;
    // Calling pressButtonAnim() from a click handler is also treated as a press.
    if (dt === undefined) {
      buttonCap.press();
      dt = 0.016;
    }
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    const restY = buttonCap.userData.restY == null ? 0.205 : buttonCap.userData.restY;
    const pressed = buttonCap.userData.pressed === true;
    const target = pressed ? restY - 0.045 : restY;

    // Critically damped-feeling exponential ease.
    const k = 1 - Math.exp(-step * 34);
    buttonCap.position.y += (target - buttonCap.position.y) * k;

    if (pressed) {
      buttonCap.userData.pressTimer -= step;
      if (buttonCap.userData.pressTimer <= 0) {
        buttonCap.userData.pressed = false;
      }
    }

    // Keep the cap's highlight dot glued to it.
    for (const child of buttonCap.parent.children) {
      if (child.userData.capDot) child.position.y = buttonCap.position.y + 0.057;
    }
  }

  // -------------------------------------------------------------------------
  // Initial visual state
  // -------------------------------------------------------------------------

  updateLCD('Dust: 95.5 ug/m3', 'T:24.5C AIR OK', false);
  setRelay(false);
  setRgbLed('green', 0);
  setDustLevel(95, false, 0);
  updateBuzzer(false, 0);
  updateFan(false, 0);
  updateMqttPackets(false, false, 0);
  setHighlightedPart(null);

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  return {
    partGroups,
    wireMeshes,
    pinAnchors,
    fanImpeller,
    fanStreamParticles,
    dustCloud,
    rgbDome,
    rgbLight,
    relayLed,
    buzzerRings,
    mqttPackets,
    buttonCap,
    updateLCD,
    setRelay,
    setRgbLed,
    setDustLevel,
    updateBuzzer,
    updateFan,
    updateMqttPackets,
    setWireProgress,
    setHighlightedPart,
    updateHighlightRing,
    pressButtonAnim,
  };
}
