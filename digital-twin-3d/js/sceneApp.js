// digital-twin-3d/js/sceneApp.js
// Presentation + interaction layer for the AIU Lab Air Quality 3D digital twin.
//
// It owns the Three.js renderer / camera / controls, the guided-tutorial
// timeline, the free 3D explorer (raycast hover + click), and the closed-loop
// R8 simulation. All 3D geometry and animated hardware lives in
// hardwareBuilder.js; all text data lives in ../data/labData.js.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PARTS, PART_ORDER, WIRES, GUIDED_STEPS } from '../data/labData.js';
import { buildLabScene } from './hardwareBuilder.js';

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);
const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);
const clamp01 = (value) => clamp(value, 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
const easeInOutCubic = (t) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const easeOutBack = (t) => {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
const formatClock = (seconds) => {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
};

const STEPS = Array.isArray(GUIDED_STEPS) ? GUIDED_STEPS : [];
const STEP_COUNT = STEPS.length;
const STEP_STARTS = STEPS.map((_, index) =>
  STEPS.slice(0, index).reduce((sum, step) => sum + (step.durationSec || 0), 0)
);
const TOTAL_DURATION =
  STEPS.reduce((sum, step) => sum + (step.durationSec || 0), 0) || 1;

const DUST_CLEAN = 95;
const DUST_ALERT = 500;
const DUST_AMBER = 350;
const TEMP_ALERT = 30;
const DUST_REST = 96;
const RECOVERY_RATE = 0.18;
const RECOVERY_RATE_LOW = 0.8;
const FREE_DUST_DECAY_PER_SEC = 22;
const DEFAULT_CAMERA_POS = new THREE.Vector3(9.2, 6.4, 10.2);
const DEFAULT_CAMERA_TARGET = new THREE.Vector3(0, 0.25, 0.55);

// ---------------------------------------------------------------------------
// DOM references (all ids are defined in index.html)
// ---------------------------------------------------------------------------

const canvas = $('twin-canvas');
const viewportWrap = $('viewport-wrap');
const hoverTooltip = $('hover-tooltip');
const modeGuidedBtn = $('btn-mode-guided');
const modeFreeBtn = $('btn-mode-free');
const skip3dBtn = $('btn-skip-3d');
const soundBtn = $('btn-sound');
const wiresBtn = $('btn-wires');
const syncBackendBtn = $('btn-sync-backend');
const backendSyncBadge = $('backend-sync-badge');
const resetCamBtn = $('btn-reset-cam');
const partsDrawer = $('parts-drawer');
const togglePartsBtn = $('btn-toggle-parts');
const partsList = $('parts-list');
const sidePanel = $('side-panel');
const toggleRightBtn = $('btn-toggle-right');
const inspectorModeTitle = $('inspector-mode-title');
const guidedPanel = $('guided-panel');
const guidedStepBadge = $('guided-step-badge');
const guidedTitle = $('guided-title');
const guidedWhy = $('guided-why');
const guidedSafety = $('guided-safety');
const guidedWiringList = $('guided-wiring-list');
const guidedCodeTitle = $('guided-code-title');
const guidedCodeBody = $('guided-code-body');
const codeInstantBtn = $('btn-code-instant');
const codeCopyBtn = $('btn-code-copy');
const explorerPanel = $('explorer-panel');
const partCategoryBadge = $('part-category-badge');
const partReqs = $('part-reqs');
const partTitle = $('part-title');
const partSummary = $('part-summary');
const partSafety = $('part-safety');
const pinsTbody = $('part-pins-table').querySelector('tbody');
const partCodeBody = $('part-code-body');
const codePythonBtn = $('btn-code-python');
const codeBackendBtn = $('btn-code-backend');
const inspectorCopyBtn = $('btn-inspector-copy');
const simAlertBanner = $('sim-alert-banner');
const simModePill = $('sim-mode-pill');
const sliderDust = $('slider-dust');
const valDust = $('val-dust');
const sliderTemp = $('slider-temp');
const valTemp = $('val-temp');
const sliderHum = $('slider-hum');
const valHum = $('val-hum');
const presetCleanBtn = $('btn-preset-clean');
const presetDustBtn = $('btn-preset-dust');
const presetHeatBtn = $('btn-preset-heat');
const fanOnBtn = $('btn-fan-on');
const fanOffBtn = $('btn-fan-off');
const fanAutoBtn = $('btn-fan-auto');
const captionBar = $('caption-bar');
const captionText = $('caption-text');
const playerControls = $('player-controls');
const prevStepBtn = $('btn-prev-step');
const playPauseBtn = $('btn-play-pause');
const nextStepBtn = $('btn-next-step');
const timelineTrack = $('timeline-track');
const timelineFill = $('timeline-fill');
const timelineChapters = $('timeline-chapters');
const playerTime = $('player-time');
const speedSelect = $('select-speed');
const voiceBtn = $('btn-voice');
const playerSkipBtn = $('btn-player-skip');
const freeHud = $('free-hud');
const hudDust = $('hud-dust');
const hudTemp = $('hud-temp');
const hudHum = $('hud-hum');
const hudFan = $('hud-fan');
const hudRgb = $('hud-rgb');
const hudBuzzer = $('hud-buzzer');
const hudMode = $('hud-mode');
const replayGuidedBtn = $('btn-replay-guided');
const guidedDuration = document.querySelector('.guided-duration');
const tabButtons = Array.from(document.querySelectorAll('.tab-btn'));
const tabPanes = Array.from(document.querySelectorAll('.tab-pane'));

// ---------------------------------------------------------------------------
// Three.js scene
// ---------------------------------------------------------------------------

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false,
  powerPreference: 'high-performance',
});
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(
  45,
  window.innerWidth / window.innerHeight,
  0.1,
  100
);
camera.position.copy(DEFAULT_CAMERA_POS);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.maxPolarAngle = Math.PI * 0.48;
controls.minDistance = 2.5;
controls.maxDistance = 18;
controls.target.copy(DEFAULT_CAMERA_TARGET);
controls.update();

// Build every part, wire and helper, then keep the returned animation API.
const lab = buildLabScene(scene, { PARTS, PART_ORDER, WIRES, GUIDED_STEPS });
const partGroups = lab.partGroups || {};
const pickTargets = PART_ORDER.map((id) => partGroups[id]).filter(Boolean);

const wireById = new Map();
(lab.wireMeshes || []).forEach((wire) => {
  if (wire && wire.id) wireById.set(wire.id, wire);
});

const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();

// ---------------------------------------------------------------------------
// Application state
// ---------------------------------------------------------------------------

const state = {
  dust: 95,
  temp: 24.5,
  hum: 48,
  override: 'AUTO',
  sound: false,
  voice: false,
  syncBackend: false,
  wiresOn: true,
};

let mode = 'guided';
let currentStep = 0;
let stepElapsed = 0;
let isPlaying = false;
let playbackSpeed = 1;
let elapsed = 0;
let selectedPart = 'pi_hat';
let explorerCodeLang = 'python';

let fly = null;
let draggingDust = false;
let fanLatch = false;
let lastBuzzerOn = false;

let revealedWireIds = new Set();
let newWireIds = new Set();
let wireAnimTime = 0;
let revealedPartIds = new Set();
const partPop = new Map();

let currentSnippet = '';
let typewriterTimer = null;
let typewriterToken = 0;

const demoState = { active: false, time: 0 };

let backendTimer = null;
let backendBusy = false;
let backendOnline = false;
let audioCtx = null;
let lastHudKey = '';
let lastSimKey = '';

const speechSupported =
  typeof window !== 'undefined' &&
  'speechSynthesis' in window &&
  typeof window.SpeechSynthesisUtterance === 'function';

// ---------------------------------------------------------------------------
// Renderer resize
// ---------------------------------------------------------------------------

function onResize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
  renderer.setSize(width, height);
}
window.addEventListener('resize', onResize);

// ---------------------------------------------------------------------------
// Smooth camera fly-to (cancelled as soon as the user grabs the scene)
// ---------------------------------------------------------------------------

function toVector3(value, fallback) {
  if (Array.isArray(value) && value.length >= 3) {
    return new THREE.Vector3(Number(value[0]) || 0, Number(value[1]) || 0, Number(value[2]) || 0);
  }
  if (value && typeof value.x === 'number' && typeof value.y === 'number' && typeof value.z === 'number') {
    return new THREE.Vector3(value.x, value.y, value.z);
  }
  return fallback ? fallback.clone() : new THREE.Vector3();
}

function flyTo(position, target, duration = 0.85) {
  fly = {
    fromPos: camera.position.clone(),
    toPos: toVector3(position, camera.position),
    fromTarget: controls.target.clone(),
    toTarget: toVector3(target, controls.target),
    elapsed: 0,
    duration: Math.max(0.12, duration),
  };
}

function updateFly(dt) {
  if (!fly) return;
  fly.elapsed += dt;
  const t = clamp01(fly.elapsed / fly.duration);
  const eased = easeInOutCubic(t);
  camera.position.lerpVectors(fly.fromPos, fly.toPos, eased);
  controls.target.lerpVectors(fly.fromTarget, fly.toTarget, eased);
  camera.lookAt(controls.target);
  if (t >= 1) fly = null;
}

controls.addEventListener('start', () => {
  fly = null;
});

// ---------------------------------------------------------------------------
// Guided tutorial: timeline, typewriter, voiceover
// ---------------------------------------------------------------------------

const chapterButtons = [];

function buildChapters() {
  timelineChapters.replaceChildren();
  chapterButtons.length = 0;
  STEPS.forEach((step, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'timeline-chapter';
    button.dataset.step = String(index + 1);
    button.style.flex = `${Math.max(1, step.durationSec || 1)} 1 0%`;
    button.title = `Step ${step.stepNum}: ${step.title}`;
    button.setAttribute('aria-label', `Step ${step.stepNum}: ${step.title}`);
    button.addEventListener('click', () => enterStep(index));
    timelineChapters.appendChild(button);
    chapterButtons.push(button);
  });
}

function updateChapters(activeIndex) {
  chapterButtons.forEach((button, index) => {
    const active = index === activeIndex;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-current', active ? 'step' : 'false');
  });
}

function updatePlayerUI() {
  if (mode !== 'guided' || !STEP_COUNT) return;
  const step = STEPS[currentStep];
  const stepTime = Math.min(stepElapsed, step.durationSec || 0);
  const absolute = (STEP_STARTS[currentStep] || 0) + stepTime;
  timelineFill.style.width = `${clamp01(absolute / TOTAL_DURATION) * 100}%`;
  playerTime.textContent = `Step ${step.stepNum} of ${STEP_COUNT} · ${formatClock(
    absolute
  )} / ${formatClock(TOTAL_DURATION)}`;
  timelineTrack.setAttribute('aria-valuenow', String(step.stepNum));
  timelineTrack.setAttribute('aria-valuemax', String(STEP_COUNT));
  timelineTrack.setAttribute('aria-valuetext', `Step ${step.stepNum} of ${STEP_COUNT}`);
}

function syncPlayButton() {
  playPauseBtn.textContent = isPlaying ? 'Pause' : 'Play';
  playPauseBtn.classList.toggle('is-playing', isPlaying);
  playPauseBtn.setAttribute('aria-label', isPlaying ? 'Pause tutorial' : 'Play tutorial');
}

function setPlaying(next) {
  if (next && mode !== 'guided') setMode('guided');
  isPlaying = Boolean(next);
  syncPlayButton();
}

function stopTypewriter() {
  typewriterToken += 1;
  if (typewriterTimer !== null) {
    window.clearTimeout(typewriterTimer);
    typewriterTimer = null;
  }
}

function startTypewriter(text) {
  stopTypewriter();
  const token = typewriterToken;
  const source = String(text || '');
  guidedCodeBody.textContent = '';
  let index = 0;

  const step = () => {
    if (token !== typewriterToken) return;
    const chunk = source.slice(index, index + 3);
    index += chunk.length;
    guidedCodeBody.textContent += chunk;
    if (index < source.length) {
      typewriterTimer = window.setTimeout(step, 12);
    } else {
      typewriterTimer = null;
    }
  };

  step();
}

function revealFullSnippet() {
  stopTypewriter();
  guidedCodeBody.textContent = currentSnippet;
}

function flashButton(button, message) {
  if (!button) return;
  if (!button.dataset.originalText) {
    button.dataset.originalText = button.textContent.trim();
  }
  button.textContent = message;
  if (button._flashTimer) window.clearTimeout(button._flashTimer);
  button._flashTimer = window.setTimeout(() => {
    button.textContent = button.dataset.originalText;
    button._flashTimer = null;
  }, 1400);
}

function legacyCopy(text) {
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

async function copyText(text, button) {
  let copied = false;
  const value = String(text || '');
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (!copied) copied = legacyCopy(value);
  flashButton(button, copied ? 'Copied!' : 'Copy failed');
}

function cancelSpeech() {
  if (!speechSupported) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Voiceover is optional; ignore browsers that reject the call.
  }
}

function speakStep(step) {
  if (!speechSupported || !state.voice || mode !== 'guided' || !step) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new window.SpeechSynthesisUtterance(
      `${step.title}. ${step.subtitle || ''}`
    );
    utterance.lang = 'en-US';
    utterance.rate = 0.98;
    utterance.pitch = 1;
    utterance.volume = 0.9;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Speech synthesis is best-effort only.
  }
}

function syncVoiceButton() {
  voiceBtn.classList.toggle('is-on', state.voice);
  voiceBtn.setAttribute('aria-pressed', String(state.voice));
  voiceBtn.textContent = speechSupported
    ? `Voice: ${state.voice ? 'ON' : 'OFF'}`
    : 'Voice: N/A';
}

// ---------------------------------------------------------------------------
// Guided panel content
// ---------------------------------------------------------------------------

function renderWiringList(step) {
  guidedWiringList.replaceChildren();
  (step.wiringList || []).forEach((item) => {
    const row = document.createElement('li');

    const swatch = document.createElement('span');
    swatch.className = 'wire-swatch';
    swatch.style.setProperty('--wire-color', item.hex || '#22d3ee');

    const from = document.createElement('span');
    from.className = 'wire-from';
    from.textContent = item.from || '';

    const arrow = document.createElement('span');
    arrow.className = 'wire-arrow';
    arrow.textContent = '→';
    arrow.setAttribute('aria-hidden', 'true');

    const to = document.createElement('span');
    to.className = 'wire-to';
    to.textContent = item.to || '';

    const color = document.createElement('span');
    color.className = 'wire-color';
    color.textContent = item.colorName || '';

    row.append(swatch, from, arrow, to, color);
    guidedWiringList.appendChild(row);
  });
}

function renderGuidedStep(step) {
  guidedStepBadge.textContent = `Step ${step.stepNum} of ${STEP_COUNT}`;
  guidedTitle.textContent = step.title;
  guidedWhy.textContent = step.whyText || '';
  guidedSafety.textContent = step.safetyTip || '';
  guidedCodeTitle.textContent = step.codeTitle || 'Code';
  captionText.textContent = step.subtitle || '';
  if (guidedDuration) guidedDuration.textContent = `${step.durationSec || 0}s`;
  guidedCodeBody.className = `language-${step.codeLang || 'python'}`;
  renderWiringList(step);

  currentSnippet = step.codeSnippet || '';
  startTypewriter(currentSnippet);
  updateChapters(currentStep);
  updatePlayerUI();
}

// ---------------------------------------------------------------------------
// Guided reveal animation state
// ---------------------------------------------------------------------------

// setHighlightedPart applies a restrained cyan emissive tint (0.08 max).
// Keep this guard so selected parts always retain their real hardware colours.
function softenHighlight(partId) {
  const group = partGroups[partId];
  if (!group) return;
  group.traverse((child) => {
    if (!child.isMesh) return;
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    materials.forEach((material) => {
      if (material && material.emissive) {
        material.emissiveIntensity = Math.min(material.emissiveIntensity || 0, 0.08);
      }
    });
  });
}

function applyPartReveal(partIds) {
  const next = new Set(partIds || []);
  PART_ORDER.forEach((partId) => {
    const group = partGroups[partId];
    if (!group) return;

    if (next.has(partId)) {
      const wasVisible = group.visible;
      group.visible = true;
      if (!wasVisible || !revealedPartIds.has(partId)) {
        group.scale.setScalar(0.001);
        partPop.set(partId, 0);
      } else if (!partPop.has(partId) || (partPop.get(partId) || 0) >= 1) {
        group.scale.setScalar(1);
        partPop.set(partId, 1);
      }
    } else {
      group.visible = false;
      group.scale.setScalar(1);
      partPop.delete(partId);
    }
  });
  revealedPartIds = next;
}

function revealAllParts() {
  PART_ORDER.forEach((partId) => {
    const group = partGroups[partId];
    if (!group) return;
    group.visible = true;
    group.scale.setScalar(1);
  });
  revealedPartIds = new Set(PART_ORDER);
  partPop.clear();
}

function updatePartPop(dt) {
  partPop.forEach((time, partId) => {
    const group = partGroups[partId];
    if (!group) return;
    if (time >= 1) {
      group.scale.setScalar(1);
      return;
    }
    const next = Math.min(1, time + dt / 0.55);
    partPop.set(partId, next);
    group.scale.setScalar(Math.max(0.001, easeOutBack(next)));
    if (next >= 1) group.scale.setScalar(1);
  });
}

function applyStepWires(step) {
  const next = new Set(step.revealWires || []);
  newWireIds = new Set();
  next.forEach((id) => {
    if (!revealedWireIds.has(id)) newWireIds.add(id);
  });
  revealedWireIds = next;
  wireAnimTime = 0;
  updateGuidedWires(0, false);
}

function setWireProgressSafe(wire, progress) {
  if (!wire) return;
  wire.group.visible = state.wiresOn;
  lab.setWireProgress(wire, state.wiresOn ? clamp01(progress) : 0);
}

function updateGuidedWires(dt, advance = true) {
  if (mode !== 'guided') return;
  if (advance) wireAnimTime += dt;
  if (!STEP_COUNT) return;

  const step = STEPS[currentStep];
  const duration = Math.max(0.6, (step.durationSec || 10) * 0.45);
  const progress = clamp01(wireAnimTime / duration);

  step.revealWires.forEach((id) => {
    const wire = wireById.get(id);
    if (!wire) return;
    setWireProgressSafe(wire, newWireIds.has(id) ? progress : 1);
  });

  WIRES.forEach((wireData) => {
    if (revealedWireIds.has(wireData.id)) return;
    const wire = wireById.get(wireData.id);
    if (!wire) return;
    wire.group.visible = false;
    lab.setWireProgress(wire, 0);
  });
}

function revealAllWires() {
  WIRES.forEach((wireData) => {
    const wire = wireById.get(wireData.id);
    if (!wire) return;
    wire.group.visible = state.wiresOn;
    lab.setWireProgress(wire, state.wiresOn ? 1 : 0);
  });
}

function refreshWires() {
  if (mode === 'free') revealAllWires();
  else updateGuidedWires(0, false);
}

function enterStep(index, options = {}) {
  if (!STEP_COUNT) return;
  currentStep = clamp(Number(index) || 0, 0, STEP_COUNT - 1);
  const step = STEPS[currentStep];

  stepElapsed = 0;
  applyPartReveal(step.revealParts || []);
  applyStepWires(step);
  renderGuidedStep(step);

  if (lab.setHighlightedPart) lab.setHighlightedPart(step.focusPart || null);
  if (step.focusPart) softenHighlight(step.focusPart);
  flyTo(step.cameraPos, step.cameraTarget);

  if (step.simPreset) applySimPreset(step.simPreset);
  if (!options.silent) speakStep(step);
}

// ---------------------------------------------------------------------------
// Simulation: R8 closed loop
// ---------------------------------------------------------------------------

function computeAlert() {
  return state.override === 'ON'
    ? true
    : state.override === 'OFF'
      ? false
      : state.dust > 500 || state.temp > 30;
}

function resolveFan(alert) {
  if (state.override === 'ON') return true;
  if (state.override === 'OFF') return false;

  if (alert) fanLatch = true;
  if (fanLatch && state.dust <= DUST_REST && state.temp <= TEMP_ALERT) {
    fanLatch = false;
  }
  return fanLatch;
}

function applySimPreset(preset) {
  demoState.active = false;
  demoState.time = 0;

  if (preset === 'alert') {
    state.dust = 650;
    state.temp = 24.5;
    state.hum = 48;
    state.override = 'AUTO';
    fanLatch = false;
  } else if (preset === 'heat') {
    state.dust = DUST_CLEAN;
    state.temp = 36;
    state.hum = 48;
    state.override = 'AUTO';
    fanLatch = false;
  } else if (preset === 'demo_cycle') {
    state.dust = DUST_CLEAN;
    state.temp = 24.5;
    state.hum = 48;
    state.override = 'AUTO';
    fanLatch = false;
    demoState.active = true;
    demoState.time = 0;
  } else {
    state.dust = DUST_CLEAN;
    state.temp = 24.5;
    state.hum = 48;
    state.override = 'AUTO';
    fanLatch = false;
  }

  syncOverrideButtons();
  syncSimControls();
}

function recoverDust(dt) {
  // In Free mode, hold the alert state with a steady ~22 ug/m3 per second
  // decay so the spinning fan, red LED, buzzer rings and LCD ALERT remain
  // observable for several seconds before the room clears itself.
  if (mode === 'free' && state.dust > DUST_AMBER) {
    state.dust = clamp(state.dust - FREE_DUST_DECAY_PER_SEC * dt, 0, 800);
    return;
  }

  const rate = state.dust > DUST_AMBER ? RECOVERY_RATE : RECOVERY_RATE_LOW;
  let next = DUST_CLEAN + (state.dust - DUST_CLEAN) * Math.exp(-rate * dt);
  // Close the final few micrograms so the fan can actually switch off.
  if (next < DUST_CLEAN + 4) next = DUST_CLEAN;
  state.dust = clamp(next, 0, 800);
}

function updateDemoCycle(dt) {
  if (!demoState.active) return;
  const rate = dt * (isPlaying ? playbackSpeed : 1);
  demoState.time += rate;
  const time = demoState.time;

  if (time < 1.0) {
    state.dust = DUST_CLEAN;
  } else if (time < 2.2) {
    const t = smoothstep((time - 1.0) / 1.2);
    state.dust = lerp(DUST_CLEAN, 650, t);
  } else {
    recoverDust(rate);
  }

  state.dust = clamp(state.dust, 0, 800);
}

// ---------------------------------------------------------------------------
// Simulation UI + backend sync
// ---------------------------------------------------------------------------

function setToggleLabel(button, text) {
  if (!button) return;
  const textNode = Array.from(button.childNodes).find(
    (node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim().length > 0
  );
  if (textNode) textNode.textContent = ` ${text}`;
  else button.appendChild(document.createTextNode(` ${text}`));
}

function syncSoundButton() {
  soundBtn.classList.toggle('is-on', state.sound);
  soundBtn.setAttribute('aria-pressed', String(state.sound));
  setToggleLabel(soundBtn, `Sound: ${state.sound ? 'ON' : 'OFF'}`);
}

function syncWiresButton() {
  wiresBtn.classList.toggle('is-on', state.wiresOn);
  wiresBtn.setAttribute('aria-pressed', String(state.wiresOn));
  setToggleLabel(wiresBtn, `Wires: ${state.wiresOn ? 'ON' : 'OFF'}`);
}

function syncOverrideButtons() {
  const pairs = [
    [fanOnBtn, 'ON'],
    [fanOffBtn, 'OFF'],
    [fanAutoBtn, 'AUTO'],
  ];
  pairs.forEach(([button, value]) => {
    const active = state.override === value;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function syncSimControls(skipDustSlider = false) {
  const key = `${skipDustSlider}|${Math.round(state.dust)}|${Number(state.temp).toFixed(1)}|${Math.round(state.hum)}`;
  if (key === lastSimKey) return;
  lastSimKey = key;

  if (!skipDustSlider) sliderDust.value = String(Math.round(state.dust));
  sliderTemp.value = Number(state.temp).toFixed(1);
  sliderHum.value = String(Math.round(state.hum));

  valDust.textContent = `${Math.round(state.dust)} µg/m³`;
  valTemp.textContent = `${Number(state.temp).toFixed(1)} °C`;
  valHum.textContent = `${Math.round(state.hum)} %RH`;
}

function setSimOverride(value) {
  state.override = value;
  demoState.active = false;
  syncOverrideButtons();
  if (state.syncBackend) void postBackendControl(value);
}

function updateSimHud(alert, fanOn, rgbMode) {
  const key = `${Math.round(state.dust)}|${Number(state.temp).toFixed(1)}|${Math.round(state.hum)}|${fanOn}|${rgbMode}|${alert}|${state.override}`;
  if (key === lastHudKey) return;
  lastHudKey = key;

  hudDust.textContent = String(Math.round(state.dust));
  hudTemp.textContent = Number(state.temp).toFixed(1);
  hudHum.textContent = String(Math.round(state.hum));
  hudFan.textContent = fanOn ? 'ON' : 'OFF';
  hudRgb.textContent = rgbMode;
  hudBuzzer.textContent = alert ? 'ON' : 'OFF';
  hudMode.textContent = state.override;

  simModePill.textContent =
    state.override === 'AUTO' ? 'AUTO · R8' : `MANUAL · ${state.override}`;
  simModePill.classList.toggle('is-manual', state.override !== 'AUTO');

  simAlertBanner.textContent = alert
    ? 'ALERT · HIGH DUST OR TEMPERATURE · R8'
    : 'AIR QUALITY NORMAL';
  simAlertBanner.classList.toggle('is-alert', alert);
  simAlertBanner.classList.toggle('is-normal', !alert);
}

function setBackendBadge(text) {
  backendSyncBadge.textContent = text;
}

async function postBackendControl(command) {
  if (!state.syncBackend) return;
  try {
    const response = await fetch('/api/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    backendOnline = true;
    if (state.syncBackend) setBackendBadge('LIVE');
  } catch {
    backendOnline = false;
    if (state.syncBackend) setBackendBadge('OFFLINE');
  }
}

function applyBackendSnapshot(data) {
  if (!data || typeof data !== 'object') return;
  const latest = data.latest;
  if (latest && typeof latest === 'object') {
    const dust = Number(latest.dust);
    const temp = Number(latest.temp);
    const hum = Number(latest.humidity);
    if (Number.isFinite(dust) && !draggingDust) state.dust = clamp(dust, 0, 800);
    if (Number.isFinite(temp)) state.temp = clamp(temp, 18, 40);
    if (Number.isFinite(hum)) state.hum = clamp(hum, 20, 90);
  }

  const command = data.override && data.override.command;
  if (['ON', 'OFF', 'AUTO'].includes(command)) {
    state.override = command;
    syncOverrideButtons();
  }
}

async function pollBackend() {
  if (!state.syncBackend || backendBusy) return;
  backendBusy = true;
  try {
    const response = await fetch('/api/data', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    backendOnline = true;
    if (state.syncBackend) setBackendBadge('LIVE');
    applyBackendSnapshot(data);
  } catch {
    backendOnline = false;
    if (state.syncBackend) setBackendBadge('OFFLINE');
  } finally {
    backendBusy = false;
  }
}

function setBackendSyncEnabled(enabled) {
  state.syncBackend = Boolean(enabled);
  syncBackendBtn.classList.toggle('is-on', state.syncBackend);
  syncBackendBtn.setAttribute('aria-pressed', String(state.syncBackend));

  if (backendTimer !== null) {
    window.clearInterval(backendTimer);
    backendTimer = null;
  }

  if (state.syncBackend) {
    setBackendBadge('SYNC');
    void pollBackend();
    backendTimer = window.setInterval(() => {
      void pollBackend();
    }, 1500);
    void postBackendControl(state.override);
  } else {
    backendOnline = false;
    setBackendBadge('OFF');
  }
}

// ---------------------------------------------------------------------------
// Audio: optional low-volume buzzer pulse
// ---------------------------------------------------------------------------

function ensureAudioContext() {
  if (audioCtx) return audioCtx;
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;
  try {
    audioCtx = new AudioCtor();
  } catch {
    audioCtx = null;
    return null;
  }
  return audioCtx;
}

function playBuzzerPulse() {
  if (!state.sound) return;
  const ctx = ensureAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      const resume = ctx.resume();
      if (resume && typeof resume.catch === 'function') resume.catch(() => {});
    }

    const now = ctx.currentTime;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(880, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.028, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.18);
  } catch {
    // A missing / blocked audio device must never break the simulation.
  }
}

// ---------------------------------------------------------------------------
// Part explorer
// ---------------------------------------------------------------------------

function buildPartsList() {
  partsList.replaceChildren();

  PART_ORDER.forEach((partId) => {
    const part = PARTS[partId];
    if (!part) return;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'part-item';
    button.dataset.partId = partId;
    button.setAttribute('aria-label', `${part.shortName}, ${part.category}`);

    const dot = document.createElement('span');
    dot.className = 'part-dot';
    dot.style.setProperty('--part-color', part.badgeColor || '#22d3ee');

    const body = document.createElement('span');
    body.className = 'part-body';

    const name = document.createElement('span');
    name.className = 'part-name';
    name.textContent = part.shortName;

    const reqs = document.createElement('span');
    reqs.className = 'part-reqs';
    (part.reqs || []).forEach((code) => {
      const pill = document.createElement('span');
      pill.className = 'req-pill';
      pill.textContent = code;
      reqs.appendChild(pill);
    });

    body.append(name, reqs);
    button.append(dot, body);
    button.addEventListener('click', () => {
      selectPart(partId, { open: true, fly: true });
    });
    partsList.appendChild(button);
  });
}

function updatePartListActive() {
  partsList.querySelectorAll('[data-part-id]').forEach((button) => {
    const active = button.dataset.partId === selectedPart;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-current', active ? 'true' : 'false');
  });
}

function ensureSidePanelOpen() {
  if (!sidePanel.classList.contains('collapsed')) return;
  sidePanel.classList.remove('collapsed');
  sidePanel.dataset.collapsed = 'false';
  toggleRightBtn.setAttribute('aria-expanded', 'true');
  toggleRightBtn.setAttribute('aria-label', 'Collapse inspector panel');
}

function setActiveTab(name) {
  tabButtons.forEach((button) => {
    const active = button.dataset.tab === name;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', String(active));
  });
  tabPanes.forEach((pane) => {
    const active = pane.dataset.pane === name;
    pane.classList.toggle('hidden', !active);
    pane.classList.toggle('is-active', active);
  });
}

function setExplorerCodeLang(lang) {
  explorerCodeLang = lang === 'backend' ? 'backend' : 'python';
  codePythonBtn.classList.toggle('is-active', explorerCodeLang === 'python');
  codeBackendBtn.classList.toggle('is-active', explorerCodeLang === 'backend');
  codePythonBtn.setAttribute('aria-pressed', String(explorerCodeLang === 'python'));
  codeBackendBtn.setAttribute('aria-pressed', String(explorerCodeLang === 'backend'));
  refreshPartCode();
}

function refreshPartCode() {
  const part = PARTS[selectedPart];
  if (!part) {
    partCodeBody.textContent = '';
    return;
  }
  const isBackend = explorerCodeLang === 'backend';
  partCodeBody.textContent = (isBackend ? part.backendCode : part.pythonCode) || '';
  partCodeBody.className = isBackend ? 'language-javascript' : 'language-python';
}

function buildPartReqs(reqs) {
  partReqs.replaceChildren();
  (reqs || []).forEach((code) => {
    const pill = document.createElement('span');
    pill.className = 'req-pill';
    pill.textContent = code;
    partReqs.appendChild(pill);
  });
}

function buildPartPins(pins) {
  pinsTbody.replaceChildren();
  (pins || []).forEach((pin) => {
    const row = document.createElement('tr');

    const partPinCell = document.createElement('td');
    const color = document.createElement('span');
    color.className = 'pin-color';
    color.style.setProperty('--pin-color', pin.wireColor || '#22d3ee');
    partPinCell.append(color, document.createTextNode(pin.partPin || '—'));

    const hatCell = document.createElement('td');
    hatCell.textContent = pin.hatPin || '—';

    const bcmCell = document.createElement('td');
    bcmCell.textContent = pin.bcmPin == null ? '—' : String(pin.bcmPin);

    const roleCell = document.createElement('td');
    roleCell.textContent = pin.role || '';

    row.append(partPinCell, hatCell, bcmCell, roleCell);
    pinsTbody.appendChild(row);
  });
}

function selectPart(partId, options = {}) {
  const part = PARTS[partId];
  if (!part) return;

  if (options.open !== false && mode !== 'free') setMode('free');
  if (options.open !== false) ensureSidePanelOpen();

  selectedPart = partId;
  partCategoryBadge.textContent = part.category;
  partCategoryBadge.dataset.category = part.category;
  partTitle.textContent = part.name;
  partSummary.textContent = part.summary || '';
  partSafety.textContent = part.safetyNote || '';
  buildPartReqs(part.reqs);
  buildPartPins(part.pins);
  refreshPartCode();
  updatePartListActive();

  if (lab.setHighlightedPart) lab.setHighlightedPart(partId);
  softenHighlight(partId);
  if (options.fly) focusCameraOnPart(partId);
}

function focusCameraOnPart(partId) {
  const group = partGroups[partId];
  if (!group) return;

  const box = new THREE.Box3().setFromObject(group);
  if (box.isEmpty()) return;

  const center = box.getCenter(new THREE.Vector3());
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const radius = Math.max(0.35, sphere.radius || 0.5);
  const direction = new THREE.Vector3(0.95, 0.72, 1.15).normalize();
  const distance = clamp(radius * 4.4, 2.8, 7.5);
  const position = center.clone().addScaledVector(direction, distance);
  flyTo(position, center);
}

function resetCamera() {
  if (mode === 'guided' && STEP_COUNT) {
    const step = STEPS[currentStep];
    flyTo(step.cameraPos, step.cameraTarget);
  } else {
    flyTo(DEFAULT_CAMERA_POS, DEFAULT_CAMERA_TARGET);
  }
}

// ---------------------------------------------------------------------------
// Raycasting: hover tooltip, click inspection, double-click focus
// ---------------------------------------------------------------------------

function pointerToNdc(event) {
  const rect = canvas.getBoundingClientRect();
  pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  return pointerNdc;
}

function isObjectVisible(object) {
  let node = object;
  while (node) {
    if (node.visible === false) return false;
    node = node.parent;
  }
  return true;
}

function pickPart(event) {
  raycaster.setFromCamera(pointerToNdc(event), camera);
  const intersections = raycaster.intersectObjects(pickTargets, true);
  for (const hit of intersections) {
    if (!isObjectVisible(hit.object)) continue;
    let node = hit.object;
    while (node && !node.userData.partId) node = node.parent;
    if (node && node.userData.partId) return { partId: node.userData.partId, hit };
  }
  return null;
}

function hideTooltip() {
  hoverTooltip.classList.add('hidden');
  hoverTooltip.setAttribute('aria-hidden', 'true');
  // Clear the inline cursor so the stylesheet's grab / grabbing cursor wins.
  canvas.style.cursor = '';
}

function showTooltip(partId, event) {
  const part = PARTS[partId];
  if (!part) return;

  hoverTooltip.replaceChildren();
  const title = document.createElement('strong');
  title.textContent = part.shortName;
  const reqs = document.createElement('span');
  reqs.textContent = (part.reqs || []).join(', ');
  hoverTooltip.append(title, reqs);

  const rect = viewportWrap.getBoundingClientRect();
  const x = clamp(event.clientX - rect.left, 130, Math.max(130, rect.width - 130));
  const y = Math.max(44, event.clientY - rect.top);
  hoverTooltip.style.left = `${x}px`;
  hoverTooltip.style.top = `${y}px`;
  hoverTooltip.classList.remove('hidden');
  hoverTooltip.setAttribute('aria-hidden', 'false');
  canvas.style.cursor = 'pointer';
}

let pressStart = null;

canvas.addEventListener('pointermove', (event) => {
  if (mode !== 'free') {
    hideTooltip();
    return;
  }
  const picked = pickPart(event);
  if (picked) showTooltip(picked.partId, event);
  else hideTooltip();
});

canvas.addEventListener('pointerleave', hideTooltip);

canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  pressStart = { x: event.clientX, y: event.clientY };
});

window.addEventListener('pointerup', (event) => {
  if (!pressStart) return;
  const distance = Math.hypot(event.clientX - pressStart.x, event.clientY - pressStart.y);
  pressStart = null;

  if (mode !== 'free' || distance > 5) return;
  const picked = pickPart(event);
  if (!picked) return;

  if (picked.partId === 'push_button') {
    if (lab.pressButtonAnim) lab.pressButtonAnim();
    toggleTestSpike();
  }
  selectPart(picked.partId, { open: true, fly: false });
});

canvas.addEventListener('dblclick', (event) => {
  if (mode !== 'free') return;
  const picked = pickPart(event);
  if (!picked || picked.partId === 'push_button') return;
  selectPart(picked.partId, { open: true, fly: true });
});

function toggleTestSpike() {
  const clearing =
    state.dust > DUST_ALERT || state.temp > TEMP_ALERT || state.override === 'ON';
  if (clearing) {
    state.dust = DUST_CLEAN;
    state.temp = 24.5;
    state.hum = 48;
    state.override = 'AUTO';
    fanLatch = false;
  } else {
    state.dust = 650;
    state.override = 'AUTO';
  }
  demoState.active = false;
  syncOverrideButtons();
  syncSimControls();
}

// ---------------------------------------------------------------------------
// Mode switching + panel visibility
// ---------------------------------------------------------------------------

function applyModeUI() {
  const guided = mode === 'guided';
  document.body.classList.toggle('mode-guided', guided);
  document.body.classList.toggle('mode-free', !guided);

  modeGuidedBtn.classList.toggle('is-active', guided);
  modeGuidedBtn.setAttribute('aria-pressed', String(guided));
  modeFreeBtn.classList.toggle('is-active', !guided);
  modeFreeBtn.setAttribute('aria-pressed', String(!guided));

  guidedPanel.classList.toggle('hidden', !guided);
  explorerPanel.classList.toggle('hidden', guided);
  captionBar.classList.toggle('hidden', !guided);
  playerControls.classList.toggle('hidden', !guided);
  freeHud.classList.toggle('hidden', guided);

  inspectorModeTitle.textContent = guided ? 'Build Inspector' : 'Component Inspector';
}

function setMode(nextMode, options = {}) {
  mode = nextMode === 'free' ? 'free' : 'guided';
  applyModeUI();

  if (mode === 'free') {
    isPlaying = false;
    demoState.active = false;
    demoState.time = 0;
    syncPlayButton();
    cancelSpeech();
    stopTypewriter();
    hideTooltip();
    revealAllParts();
    state.wiresOn = true;
    syncWiresButton();
    revealAllWires();
    if (lab.setHighlightedPart) lab.setHighlightedPart(null);
    updatePartListActive();
    if (!options.keepCamera) flyTo(DEFAULT_CAMERA_POS, DEFAULT_CAMERA_TARGET);
  } else {
    hideTooltip();
    enterStep(currentStep);
  }
}

// ---------------------------------------------------------------------------
// Main per-frame simulation update
// ---------------------------------------------------------------------------

let lastLcdKey = '';

function updateLcd(dt, alert) {
  const key = `${Math.round(state.dust)}|${Number(state.temp).toFixed(1)}|${alert}`;
  if (key === lastLcdKey) return;

  lastLcdKey = key;

  const line1 = `Dust:${Math.round(state.dust)} ug/m3`.slice(0, 16);
  const line2 = `T:${Number(state.temp).toFixed(1)}C ${
    alert ? 'ALERT' : 'AIR OK'
  }`.slice(0, 16);
  lab.updateLCD(line1, line2, alert);
}

function updateSimulation(dt) {
  if (demoState.active) updateDemoCycle(dt);

  let alert = computeAlert();
  let fanOn = resolveFan(alert);

  // Closed-loop recovery in Free mode: a running exhaust fan pulls dust down.
  if (
    mode === 'free' &&
    !demoState.active &&
    state.override === 'AUTO' &&
    fanOn &&
    state.dust > DUST_CLEAN
  ) {
    recoverDust(dt);
  }

  alert = computeAlert();
  fanOn = resolveFan(alert);

  const rgbMode = alert ? 'RED' : state.dust > DUST_AMBER ? 'AMBER' : 'GREEN';

  if (lab.setRelay) lab.setRelay(fanOn);
  if (lab.setRgbLed) lab.setRgbLed(rgbMode, elapsed);
  if (lab.updateFan) lab.updateFan(fanOn, dt);
  if (lab.updateBuzzer) lab.updateBuzzer(alert, dt);
  if (lab.setDustLevel) lab.setDustLevel(state.dust, fanOn, dt);
  if (lab.updateMqttPackets) lab.updateMqttPackets(true, alert, dt);
  if (lab.pressButtonAnim) lab.pressButtonAnim(dt);

  updateLcd(dt, alert);
  updateSimHud(alert, fanOn, rgbMode);
  syncSimControls(draggingDust);

  if (alert && !lastBuzzerOn && state.sound) playBuzzerPulse();
  lastBuzzerOn = alert;
}

// ---------------------------------------------------------------------------
// Playback clock
// ---------------------------------------------------------------------------

function updatePlayback(dt) {
  if (mode !== 'guided' || !STEP_COUNT) return;

  if (isPlaying) {
    stepElapsed += dt * playbackSpeed;
    const duration = STEPS[currentStep].durationSec || 0;
    if (stepElapsed >= duration) {
      if (currentStep < STEP_COUNT - 1) {
        enterStep(currentStep + 1);
      } else {
        stepElapsed = duration;
        setPlaying(false);
      }
    }
  }

  updatePlayerUI();
}

// ---------------------------------------------------------------------------
// UI event wiring
// ---------------------------------------------------------------------------

modeGuidedBtn.addEventListener('click', () => setMode('guided'));
modeFreeBtn.addEventListener('click', () => setMode('free'));
skip3dBtn.addEventListener('click', () => setMode('free'));
playerSkipBtn.addEventListener('click', () => setMode('free'));

resetCamBtn.addEventListener('click', resetCamera);

soundBtn.addEventListener('click', () => {
  state.sound = !state.sound;
  syncSoundButton();
  if (state.sound) {
    ensureAudioContext();
    playBuzzerPulse();
  }
});

wiresBtn.addEventListener('click', () => {
  state.wiresOn = !state.wiresOn;
  syncWiresButton();
  refreshWires();
});

syncBackendBtn.addEventListener('click', () => {
  setBackendSyncEnabled(!state.syncBackend);
});

voiceBtn.addEventListener('click', () => {
  if (!speechSupported) {
    state.voice = false;
    syncVoiceButton();
    return;
  }
  state.voice = !state.voice;
  syncVoiceButton();
  if (state.voice && mode === 'guided') speakStep(STEPS[currentStep]);
  else cancelSpeech();
});

prevStepBtn.addEventListener('click', () => {
  if (currentStep > 0) enterStep(currentStep - 1);
});

nextStepBtn.addEventListener('click', () => {
  if (currentStep < STEP_COUNT - 1) enterStep(currentStep + 1);
});

playPauseBtn.addEventListener('click', () => {
  if (
    !isPlaying &&
    currentStep === STEP_COUNT - 1 &&
    stepElapsed >= (STEPS[currentStep].durationSec || 0) - 0.01
  ) {
    enterStep(0);
  }
  setPlaying(!isPlaying);
});

speedSelect.addEventListener('change', () => {
  const value = Number(speedSelect.value);
  playbackSpeed = Number.isFinite(value) && value > 0 ? value : 1;
});

timelineTrack.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    if (currentStep > 0) enterStep(currentStep - 1);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    if (currentStep < STEP_COUNT - 1) enterStep(currentStep + 1);
  } else if (event.key === 'Home') {
    event.preventDefault();
    enterStep(0);
  } else if (event.key === 'End') {
    event.preventDefault();
    enterStep(STEP_COUNT - 1);
  }
});

codeInstantBtn.addEventListener('click', revealFullSnippet);
codeCopyBtn.addEventListener('click', () => {
  void copyText(currentSnippet, codeCopyBtn);
});

tabButtons.forEach((button) => {
  button.addEventListener('click', () => setActiveTab(button.dataset.tab));
});

codePythonBtn.addEventListener('click', () => setExplorerCodeLang('python'));
codeBackendBtn.addEventListener('click', () => setExplorerCodeLang('backend'));
inspectorCopyBtn.addEventListener('click', () => {
  const part = PARTS[selectedPart];
  if (!part) return;
  const code =
    explorerCodeLang === 'backend' ? part.backendCode : part.pythonCode;
  void copyText(code || '', inspectorCopyBtn);
});

sliderDust.addEventListener('pointerdown', () => {
  draggingDust = true;
});
window.addEventListener('pointerup', () => {
  draggingDust = false;
});
sliderDust.addEventListener('input', () => {
  state.dust = clamp(Number(sliderDust.value) || 0, 0, 800);
  demoState.active = false;
  syncSimControls(true);
});

sliderTemp.addEventListener('input', () => {
  state.temp = clamp(Number(sliderTemp.value) || 0, 18, 40);
  demoState.active = false;
  syncSimControls();
});

sliderHum.addEventListener('input', () => {
  state.hum = clamp(Number(sliderHum.value) || 0, 20, 90);
  syncSimControls();
});

presetCleanBtn.addEventListener('click', () => applySimPreset('clean'));
presetDustBtn.addEventListener('click', () => applySimPreset('alert'));
presetHeatBtn.addEventListener('click', () => applySimPreset('heat'));

fanOnBtn.addEventListener('click', () => setSimOverride('ON'));
fanOffBtn.addEventListener('click', () => setSimOverride('OFF'));
fanAutoBtn.addEventListener('click', () => setSimOverride('AUTO'));

replayGuidedBtn.addEventListener('click', () => {
  setMode('guided');
  enterStep(0);
  setPlaying(true);
});

togglePartsBtn.addEventListener('click', () => {
  const collapsed = partsDrawer.classList.toggle('collapsed');
  partsDrawer.dataset.collapsed = String(collapsed);
  togglePartsBtn.setAttribute('aria-expanded', String(!collapsed));
  togglePartsBtn.setAttribute(
    'aria-label',
    collapsed ? 'Expand parts drawer' : 'Collapse parts drawer'
  );
});

toggleRightBtn.addEventListener('click', () => {
  const collapsed = sidePanel.classList.toggle('collapsed');
  sidePanel.dataset.collapsed = String(collapsed);
  toggleRightBtn.setAttribute('aria-expanded', String(!collapsed));
  toggleRightBtn.setAttribute(
    'aria-label',
    collapsed ? 'Expand inspector panel' : 'Collapse inspector panel'
  );
});

// ---------------------------------------------------------------------------
// Initialisation
// ---------------------------------------------------------------------------

buildPartsList();
buildChapters();
syncSoundButton();
syncWiresButton();
syncVoiceButton();
syncOverrideButtons();
syncSimControls();
syncPlayButton();
selectPart('pi_hat', { open: false, fly: false });
setActiveTab('overview');
setExplorerCodeLang('python');
setMode('guided', { keepCamera: true });

function syncBackendButton() {
  syncBackendBtn.classList.toggle('is-on', state.syncBackend);
  syncBackendBtn.setAttribute('aria-pressed', String(state.syncBackend));
  setBackendBadge(state.syncBackend ? (backendOnline ? 'LIVE' : 'SYNC') : 'OFF');
}

syncBackendButton();

// ---------------------------------------------------------------------------
// Animation loop
// ---------------------------------------------------------------------------

let previousTime = performance.now();

function tick(now) {
  window.requestAnimationFrame(tick);
  const dt = clamp((now - previousTime) / 1000, 0.001, 0.05);
  previousTime = now;
  elapsed += dt;

  updatePlayback(dt);
  updateGuidedWires(dt);
  updatePartPop(dt);
  if (lab.updateHighlightRing) lab.updateHighlightRing(dt);
  updateSimulation(dt);
  updateFly(dt);

  controls.update();
  renderer.render(scene, camera);
}

window.requestAnimationFrame(tick);
