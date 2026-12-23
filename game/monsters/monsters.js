import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const DATA_URL = new URL('../data/monsters.json', import.meta.url).href;
const MODEL_BASE = new URL('../assets/models/', import.meta.url).href;

const SENSE = {
  sight: { title: '朝向扇形视野', subtitle: 'DIRECTIONAL VISION', badge: 'SIGHT / CONE VISION' },
  hearing: { title: '巨大圆形听觉', subtitle: 'OMNIDIRECTIONAL HEARING', badge: 'HEARING / NO VISION' },
  ghost: { title: '圆形感知 · 核心 / 攻击', subtitle: 'CORE SENSE · ATTACK AGGRO', badge: 'GHOST / WALL-PHASING' },
};

const els = {
  canvas: document.getElementById('monster-canvas'),
  stage: document.getElementById('monster-stage'),
  loading: document.getElementById('monster-loading'),
  error: document.getElementById('monster-error'),
  name: document.getElementById('monster-name'),
  subtitle: document.getElementById('monster-subtitle'),
  role: document.getElementById('monster-role'),
  description: document.getElementById('monster-description'),
  stats: document.getElementById('monster-stats'),
  traits: document.getElementById('monster-traits'),
  badge: document.getElementById('monster-badge'),
  tabs: document.getElementById('monster-tabs'),
  senseTitle: document.getElementById('monster-sense-title'),
  senseSubtitle: document.getElementById('monster-sense-subtitle'),
  senseFigure: document.getElementById('monster-sense-figure'),
  senseSvg: document.getElementById('monster-vision-svg'),
  senseCaption: document.getElementById('monster-vision-caption'),
  senseCopy: document.getElementById('monster-sense-copy'),
  counterplay: document.getElementById('monster-counterplay'),
  note: document.getElementById('monster-note'),
  animationBar: document.getElementById('monster-animations'),
};

const state = {
  ready: false,
  data: null,
  types: [],
  def: null,
  renderer: null,
  scene: null,
  camera: null,
  actor: null,
  model: null,
  gltf: null,
  mixer: null,
  actions: {},
  activeSlot: null,
  activeAction: null,
  loadSeq: 0,
  lastError: null,
  emberLight: null,
  spiritLight: null,
  lastFrameTime: 0,
  orbit: { azimuth: 0.62, polar: 1.28, radius: 4.7 },
  target: new THREE.Vector3(0, 0.92, 0),
  plinthY: 0,
  dragging: false,
  pointerX: 0,
  pointerY: 0,
  pointerId: null,
  viewerReady: false,
  disposed: false,
};

function getAi(def) {
  return def && def.ai ? def.ai : 'sight';
}
function senseMeta(def) {
  return SENSE[getAi(def)] || SENSE.sight;
}
function fmt(value, digits) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  const fixed = n.toFixed(digits == null ? 2 : digits);
  return fixed.replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
}
function fmtSeconds(value) {
  const n = Number(value);
  return Number.isFinite(n) ? (n.toFixed(1) + ' s') : '—';
}
function weightTrapFactor(weightLevel) {
  const level = Math.max(1, Math.round(Number(weightLevel) || 1));
  if (level <= 1) return 1.0;
  return Math.max(0.35, 1 - (level - 1) * 0.15);
}
function trapSeconds(def) {
  return (Number(def.bubbleTrapSeconds) || 2.0) * weightTrapFactor(def.weightLevel);
}
function showError(message) {
  state.lastError = message;
  if (els.loading) els.loading.hidden = true;
  if (els.error) { els.error.hidden = false; els.error.textContent = message; }
}
function disposeObject(root) {
  if (!root) return;
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  root.traverse(function (object) {
    if (object.geometry) geometries.add(object.geometry);
    const list = Array.isArray(object.material) ? object.material : (object.material ? [object.material] : []);
    for (const material of list) {
      if (!material) continue;
      materials.add(material);
      for (const key of Object.keys(material)) {
        const value = material[key];
        if (value && value.isTexture) textures.add(value);
      }
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const texture of textures) texture.dispose();
  for (const material of materials) material.dispose();
}
function disposeActor() {
  if (state.scene && state.actor) state.scene.remove(state.actor);
  disposeObject(state.actor);
  state.actor = null;
  state.model = null;
  state.gltf = null;
  state.mixer = null;
  state.actions = {};
  state.activeSlot = null;
  state.activeAction = null;
}
function clipFor(slot) {
  const name = state.def && state.def.animations ? state.def.animations[slot] : null;
  if (!name || !state.gltf) return null;
  return state.gltf.animations.find(function (clip) { return clip.name === name; }) ||
    state.gltf.animations.find(function (clip) { return clip.name.toLowerCase() === String(name).toLowerCase(); }) ||
    null;
}
function syncAnimButtons() {
  if (!els.animationBar) return;
  const buttons = els.animationBar.querySelectorAll('.mon-anim-btn');
  for (const button of buttons) {
    const active = button.dataset.slot === state.activeSlot;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
}
function applyAction(slot, immediate) {
  const clip = clipFor(slot);
  if (!clip || !state.mixer) return false;
  const oneShot = slot === 'capture' || slot === 'dispel';
  if (state.actions[slot] && state.activeAction === state.actions[slot] && !oneShot) return true;
  let action = state.actions[slot];
  if (!action) {
    action = state.mixer.clipAction(clip);
    state.actions[slot] = action;
  }
  action.reset();
  action.enabled = true;
  if (oneShot) {
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
  } else {
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = false;
  }
  action.timeScale = slot === 'chase' ? 1.1 : (slot === 'capture' ? 1.25 : 1.0);
  if (immediate) {
    action.play();
  } else {
    action.fadeIn(0.18).play();
    if (state.activeAction && state.activeAction !== action) state.activeAction.fadeOut(0.18);
  }
  state.activeAction = action;
  state.activeSlot = slot;
  syncAnimButtons();
  return true;
}
function buildAnimButtons(def) {
  if (!els.animationBar) return;
  els.animationBar.innerHTML = '';
  const animations = def.animations || {};
  const labels = def.animationLabels || {};
  for (const slot of Object.keys(animations)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mon-anim-btn';
    button.dataset.slot = slot;
    button.textContent = labels[slot] || slot;
    els.animationBar.append(button);
  }
  syncAnimButtons();
}
function buildTypeTabs() {
  if (!els.tabs) return;
  els.tabs.innerHTML = '';
  const counts = {};
  for (const spawn of (state.data && state.data.spawns) || []) counts[spawn.type] = (counts[spawn.type] || 0) + 1;
  for (const def of state.types) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mon-tab';
    button.dataset.type = def.id;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', state.def && state.def.id === def.id ? 'true' : 'false');
    const name = document.createElement('span');
    name.textContent = def.name || def.id;
    const count = document.createElement('small');
    count.textContent = '×' + (counts[def.id] || 1);
    button.append(name, count);
    els.tabs.append(button);
  }
  updateTypeTabs();
}
function updateTypeTabs() {
  if (!els.tabs) return;
  const buttons = els.tabs.querySelectorAll('.mon-tab');
  for (const button of buttons) {
    const active = !!state.def && button.dataset.type === state.def.id;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  }
}

function buildStats(def) {
  const ai = getAi(def);
  const vision = def.vision || {};
  const hearing = def.hearing || {};
  const ghost = def.ghost || {};
  const chase = def.chase || {};
  const stats = [];
  function push(label, value) { stats.push([label, value]); }
  if (ai === 'sight') {
    const half = Number(vision.halfAngleDeg) || 35;
    push('视野距离', (Number(vision.rangeM) || 14) + ' m');
    push('视野角度', (half * 2) + '°');
    push('追击速度', fmt(Number(chase.chaseSpeedMps) || 3.55) + ' m/s');
    push('捕获距离', fmt(Number(chase.captureRangeM) || 1.9) + ' m');
    push('视野记忆', fmtSeconds(def.sightMemorySeconds == null ? 2 : def.sightMemorySeconds));
    push('重量等级', def.weightLabel || ((def.weightLevel || 1) + ' 级'));
    push('水泡禁锢', fmtSeconds(trapSeconds(def)));
  } else if (ai === 'hearing') {
    push('视觉', '无（蒙眼）');
    push('听觉半径', (Number(hearing.rangeM) || 80) + ' m');
    push('冲刺速度', fmt(Number(chase.chaseSpeedMps) || 8) + ' m/s');
    push('抓捕距离', fmt(Number(chase.captureRangeM) || 1.8) + ' m');
    push('静默脱离', fmtSeconds(hearing.graceSeconds == null ? 0.5 : hearing.graceSeconds));
    push('重量等级', def.weightLabel || ((def.weightLevel || 1) + ' 级'));
    push('水泡禁锢', fmtSeconds(trapSeconds(def)));
  } else if (ai === 'ghost') {
    push('感知半径', (Number(ghost.detectionRangeM) || 17.33) + ' m');
    push('常态速度', fmt(Number(ghost.baseSpeedMps) || 2.6) + ' m/s');
    push('索敌速度', fmt(Number(ghost.aggroSpeedMps) || 1.7) + ' m/s');
    push('攻击激怒', fmtSeconds(ghost.attackAggroSeconds == null ? 8 : ghost.attackAggroSeconds));
    push('光照驱散', fmtSeconds(ghost.lightExposureSeconds == null ? 2 : ghost.lightExposureSeconds));
    push('重生延迟', fmtSeconds(ghost.lightRespawnSeconds == null ? 5 : ghost.lightRespawnSeconds));
    push('重量等级', def.weightLabel || ((def.weightLevel || 1) + ' 级'));
    push('水泡禁锢', fmtSeconds(trapSeconds(def)));
  } else {
    push('追击速度', fmt(Number(chase.chaseSpeedMps) || 3.55) + ' m/s');
    push('重量等级', def.weightLabel || ((def.weightLevel || 1) + ' 级'));
    push('水泡禁锢', fmtSeconds(trapSeconds(def)));
  }
  return stats;
}
function buildSenseCopy(def) {
  const ai = getAi(def);
  if (ai === 'hearing') {
    const hearing = def.hearing || {};
    const range = Number(hearing.rangeM) || 80;
    const grace = Number(hearing.graceSeconds == null ? 0.5 : hearing.graceSeconds);
    return '<strong>' + range + ' m</strong>' +
      '<span>以自身为圆心的巨大听觉范围，没有方向</span>' +
      '<span class="mon-sense-chip hear">无视觉 · 双眼绷带完全蒙住</span>' +
      '<span class="mon-copy-label">最后一声后静默 <b>' + fmtSeconds(grace) + '</b> 才失去锁定；这期间再听见声音会继续追来。</span>' +
      '<span class="mon-copy-label">声音不会被墙体或门阻隔；它循声冲来时仍会用寻路绕开墙与关闭的门。</span>';
  }
  if (ai === 'ghost') {
    const ghost = def.ghost || {};
    const detection = Number(ghost.detectionRangeM) || 17.33;
    const base = Number(ghost.baseSpeedMps) || 2.6;
    const aggro = Number(ghost.aggroSpeedMps) || 1.7;
    const exposure = Number(ghost.lightExposureSeconds) || 2;
    const respawn = Number(ghost.lightRespawnSeconds) || 5;
    return '<strong>' + detection + ' m</strong>' +
      '<span>携带余烬核心并进入范围时，被它锁定</span>' +
      '<span class="mon-sense-chip ghost">被攻击后也会在范围内索敌</span>' +
      '<span class="mon-copy-label">常态游荡速度 <b>' + fmt(base) + ' m/s</b>（等于玩家步行）；索敌时只会以 <b>' + fmt(aggro) + ' m/s</b> 缓慢飘近。</span>' +
      '<span class="mon-copy-label">无视墙与门；接触只造成<b>致盲与减速</b>，不造成伤害。手电筒照满 <b>' + fmtSeconds(exposure) + '</b> 驱散，' + fmtSeconds(respawn) + ' 后在随机位置重生。</span>';
  }
  const vision = def.vision || {};
  const half = Number(vision.halfAngleDeg) || 35;
  const range = Number(vision.rangeM) || 14;
  const memory = def.sightMemorySeconds == null ? 2 : Number(def.sightMemorySeconds);
  return '<strong>' + (half * 2) + '° · ' + range + ' m</strong>' +
    '<span>朝向中轴左右各 <b>' + half + '°</b> 的扇形视野</span>' +
    '<span class="mon-sense-chip">视野扇形直接显示在局内地面</span>' +
    '<span class="mon-copy-label">离开视野后仍会锁定 <b>' + fmtSeconds(memory) + '</b>；这期间再次看到你会继续追击。</span>' +
    '<span class="mon-copy-label">视线会被墙体、关闭的门与高大障碍挡住；贴近后挥击可捕获玩家。</span>';
}
function senseCaption(def) {
  const ai = getAi(def);
  if (ai === 'hearing') return '蒙眼者没有视觉；局内不会绘制听觉圆环，脚步声、开门声、拾取与攻击声才是它的线索。';
  if (ai === 'ghost') return '感知圆环只在档案里示意；局内需要靠核心的携带状态与光照来管理它的注意力。';
  return '视野扇形直接显示在局内地面；声音与视线是两套不同的规则。';
}
function renderInfo(def) {
  document.title = def.name + ' · 怪物档案 · 灰幕回廊';
  const meta = senseMeta(def);
  if (els.name) els.name.textContent = def.name || '';
  if (els.subtitle) els.subtitle.textContent = def.subtitle || '';
  if (els.role) els.role.textContent = def.role || '怪物';
  if (els.description) els.description.textContent = def.description || '';
  if (els.counterplay) els.counterplay.textContent = def.counterplay || '';
  if (els.badge) els.badge.textContent = 'LIVE GLB · ' + meta.badge;
  if (els.stats) {
    els.stats.innerHTML = buildStats(def).map(function (pair) {
      return '<div class="mon-stat"><span>' + pair[0] + '</span><strong>' + pair[1] + '</strong></div>';
    }).join('');
  }
  if (els.traits) {
    els.traits.innerHTML = (def.traits || []).map(function (trait) {
      return '<div class="mon-trait"><strong>' + (trait.name || '') + '</strong><p>' + (trait.description || '') + '</p></div>';
    }).join('');
  }
  if (els.note) {
    els.note.textContent = '对局配置：共 5 只怪物，开局在全图可通行的格子中随机出现，且至少远离出生/复活点 30 m——3 台示警机器人、1 只希盲、1 只希夷。模型、骨骼、动作与贴图均为本作内部自制，使用本地 Blender 4.5 制作，未使用外部生成服务。';
  }
  renderSense(def);
  buildAnimButtons(def);
  updateTypeTabs();
}
function renderSense(def) {
  const meta = senseMeta(def);
  if (els.senseTitle) els.senseTitle.textContent = meta.title;
  if (els.senseSubtitle) els.senseSubtitle.textContent = meta.subtitle;
  if (els.senseFigure) els.senseFigure.setAttribute('aria-label', meta.title + ' 示意图');
  if (els.senseCaption) els.senseCaption.textContent = senseCaption(def);
  if (els.senseCopy) els.senseCopy.innerHTML = buildSenseCopy(def);
  if (!els.senseSvg) return;
  const ai = getAi(def);
  if (ai === 'hearing') renderHearingSvg(def);
  else if (ai === 'ghost') renderGhostSvg(def);
  else renderSightSvg(def);
}
function renderSightSvg(def) {
  const vision = def.vision || {};
  const halfDeg = Number(vision.halfAngleDeg) || 35;
  const range = Number(vision.rangeM) || 14;
  const cx = 150, cy = 172, r = 122;
  const half = THREE.MathUtils.degToRad(halfDeg);
  const a0 = -Math.PI / 2 - half, a1 = -Math.PI / 2 + half;
  const x0 = (cx + Math.cos(a0) * r).toFixed(1), y0 = (cy + Math.sin(a0) * r).toFixed(1);
  const x1 = (cx + Math.cos(a1) * r).toFixed(1), y1 = (cy + Math.sin(a1) * r).toFixed(1);
  const xm = (cx + Math.cos(-Math.PI / 2) * r).toFixed(1), ym = (cy + Math.sin(-Math.PI / 2) * r).toFixed(1);
  const parts = [];
  parts.push('<defs>');
  parts.push('<radialGradient id="mon-vision-fill" cx="50%" cy="100%" r="100%"><stop offset="0%" stop-color="#ffd28c" stop-opacity=".48"/><stop offset="70%" stop-color="#ff9b57" stop-opacity=".2"/><stop offset="100%" stop-color="#ff7c39" stop-opacity="0"/></radialGradient>');
  parts.push('<radialGradient id="mon-ground-fill" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#364554" stop-opacity=".45"/><stop offset="100%" stop-color="#0b1017" stop-opacity="0"/></radialGradient>');
  parts.push('</defs>');
  parts.push('<ellipse cx="150" cy="174" rx="126" ry="34" fill="url(#mon-ground-fill)"/>');
  parts.push('<circle cx="150" cy="' + cy + '" r="98" fill="none" stroke="rgba(255,181,111,.18)" stroke-width="1" stroke-dasharray="3 6"/>');
  parts.push('<circle cx="150" cy="' + cy + '" r="64" fill="none" stroke="rgba(255,181,111,.16)" stroke-width="1" stroke-dasharray="2 6"/>');
  parts.push('<path d="M ' + cx + ' ' + cy + ' L ' + x0 + ' ' + y0 + ' A ' + r + ' ' + r + ' 0 0 1 ' + x1 + ' ' + y1 + ' Z" fill="url(#mon-vision-fill)" stroke="rgba(255,190,133,.62)" stroke-width="1.5"/>');
  parts.push('<path d="M ' + cx + ' ' + cy + ' L ' + x0 + ' ' + y0 + '" fill="none" stroke="rgba(255,205,151,.38)" stroke-width="1" stroke-dasharray="4 5"/>');
  parts.push('<path d="M ' + cx + ' ' + cy + ' L ' + x1 + ' ' + y1 + '" fill="none" stroke="rgba(255,205,151,.38)" stroke-width="1" stroke-dasharray="4 5"/>');
  parts.push('<path d="M ' + cx + ' ' + cy + ' L ' + xm + ' ' + ym + '" fill="none" stroke="rgba(255,231,199,.52)" stroke-width="1" stroke-dasharray="2 5"/>');
  parts.push('<text x="150" y="24" text-anchor="middle" fill="#ffe4c9" font-size="11" letter-spacing="1.5" font-family="Microsoft YaHei UI, sans-serif">' + (halfDeg * 2) + '° 朝向扇形</text>');
  parts.push('<text x="' + (cx + Math.cos(a0) * (r + 12)).toFixed(1) + '" y="' + (cy + Math.sin(a0) * (r + 12)).toFixed(1) + '" text-anchor="middle" fill="#ffd497" font-size="10" font-family="Microsoft YaHei UI, sans-serif">' + halfDeg + '°</text>');
  parts.push('<text x="' + (cx + Math.cos(a1) * (r + 12)).toFixed(1) + '" y="' + (cy + Math.sin(a1) * (r + 12)).toFixed(1) + '" text-anchor="middle" fill="#ffd497" font-size="10" font-family="Microsoft YaHei UI, sans-serif">' + halfDeg + '°</text>');
  parts.push('<text x="134" y="' + (cy - 96) + '" text-anchor="end" fill="#cfd8e2" font-size="9" font-family="Microsoft YaHei UI, sans-serif">' + range + ' m</text>');
  parts.push('<rect x="139" y="153" width="22" height="27" rx="4" fill="#101b27" stroke="#ffb56f" stroke-width="1.6"/>');
  parts.push('<circle cx="150" cy="162" r="4" fill="#ffb56f"/>');
  parts.push('<path d="M 143 172 L 150 183 L 157 172" fill="none" stroke="#ffb56f" stroke-width="1.6" stroke-linejoin="round"/>');
  parts.push('<text x="168" y="173" fill="#d4c7bb" font-size="9" font-family="Microsoft YaHei UI, sans-serif">怪物朝向</text>');
  els.senseSvg.innerHTML = parts.join('');
  els.senseSvg.setAttribute('aria-label', '以怪物朝向为中轴的 ' + (halfDeg * 2) + ' 度扇形视野，最远 ' + range + ' 米');
}
function renderHearingSvg(def) {
  const hearing = def.hearing || {};
  const range = Number(hearing.rangeM) || 80;
  const grace = Number(hearing.graceSeconds == null ? 0.5 : hearing.graceSeconds);
  const cx = 150, cy = 104, r = 84;
  const parts = [];
  parts.push('<defs>');
  parts.push('<radialGradient id="mon-hear-fill" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#e9c1cd" stop-opacity=".3"/><stop offset="65%" stop-color="#b65c75" stop-opacity=".12"/><stop offset="100%" stop-color="#b65c75" stop-opacity="0"/></radialGradient>');
  parts.push('</defs>');
  parts.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="url(#mon-hear-fill)" stroke="rgba(233,193,205,.6)" stroke-width="1.6"/>');
  parts.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + (r * 0.68).toFixed(1) + '" fill="none" stroke="rgba(233,193,205,.25)" stroke-width="1" stroke-dasharray="3 6"/>');
  parts.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + (r * 0.36).toFixed(1) + '" fill="none" stroke="rgba(233,193,205,.22)" stroke-width="1" stroke-dasharray="2 6"/>');
  parts.push('<rect x="186" y="56" width="11" height="56" rx="1" fill="#12161d" stroke="rgba(233,193,205,.3)"/>');
  parts.push('<path d="M 186 68 L 197 68 M 186 80 L 197 80 M 186 92 L 197 92 M 191 56 L 191 112" stroke="rgba(233,193,205,.16)" stroke-width="1"/>');
  parts.push('<text x="150" y="16" text-anchor="middle" fill="#ffe4e7" font-size="11" letter-spacing="1.5" font-family="Microsoft YaHei UI, sans-serif">' + range + ' m 圆形听觉</text>');
  parts.push('<circle cx="' + cx + '" cy="' + (cy - 18) + '" r="11" fill="#1d1318" stroke="#e9c1cd" stroke-width="1.5"/>');
  parts.push('<path d="M 142 ' + (cy - 22) + ' L 158 ' + (cy - 14) + ' M 142 ' + (cy - 14) + ' L 158 ' + (cy - 22) + '" stroke="#e9c1cd" stroke-width="1.2"/>');
  parts.push('<path d="M 137 ' + (cy - 4) + ' Q 150 ' + (cy - 12) + ' 163 ' + (cy - 4) + ' L 168 ' + (cy + 30) + ' L 132 ' + (cy + 30) + ' Z" fill="#2b1c24" stroke="rgba(233,193,205,.55)" stroke-width="1"/>');
  parts.push('<text x="150" y="' + (cy + 46) + '" text-anchor="middle" fill="#e9c1cd" font-size="9" font-family="Microsoft YaHei UI, sans-serif">无视觉 · 蒙眼</text>');
  const sources = [
    { x: 79, y: 62, label: '脚步', tx: 54, ty: 48 },
    { x: 216, y: 80, label: '开门', tx: 230, ty: 54 },
    { x: 202, y: 151, label: '拾取 / 攻击', tx: 226, ty: 174 }
  ];
  for (const src of sources) {
    for (let k = 1; k <= 3; k++) {
      parts.push('<circle cx="' + src.x + '" cy="' + src.y + '" r="' + (k * 6) + '" fill="none" stroke="rgba(233,193,205,' + (0.34 - k * 0.07).toFixed(2) + ')" stroke-width="1"/>');
    }
    parts.push('<circle cx="' + src.x + '" cy="' + src.y + '" r="3" fill="#ffd6df"/>');
    parts.push('<text x="' + src.tx + '" y="' + src.ty + '" text-anchor="middle" fill="#d7b3bf" font-size="8.5" font-family="Microsoft YaHei UI, sans-serif">' + src.label + '</text>');
  }
  parts.push('<text x="150" y="204" text-anchor="middle" fill="#cfc6c1" font-size="8.5" font-family="Microsoft YaHei UI, sans-serif">声音不被墙体与门阻隔 · 静默 ' + grace + ' s 脱离</text>');
  els.senseSvg.innerHTML = parts.join('');
  els.senseSvg.setAttribute('aria-label', '以希盲为圆心，半径 ' + range + ' 米的圆形听觉范围；无视觉，声音不被墙体或门阻隔，静默 ' + grace + ' 秒后脱离。');
}
function renderGhostSvg(def) {
  const ghost = def.ghost || {};
  const detection = Number(ghost.detectionRangeM) || 17.33;
  const exposure = Number(ghost.lightExposureSeconds) || 2;
  const respawn = Number(ghost.lightRespawnSeconds) || 5;
  const cx = 148, cy = 106, r = 85;
  const parts = [];
  parts.push('<defs>');
  parts.push('<radialGradient id="mon-ghost-fill" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#9fdcff" stop-opacity=".28"/><stop offset="65%" stop-color="#437b9d" stop-opacity=".14"/><stop offset="100%" stop-color="#37657c" stop-opacity="0"/></radialGradient>');
  parts.push('</defs>');
  parts.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="url(#mon-ghost-fill)" stroke="rgba(159,220,255,.58)" stroke-width="1.6" stroke-dasharray="7 6"/>');
  parts.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + (r * 0.58).toFixed(1) + '" fill="none" stroke="rgba(159,220,255,.2)" stroke-width="1" stroke-dasharray="2 6"/>');
  parts.push('<rect x="190" y="32" width="12" height="148" rx="1" fill="#11161e" stroke="rgba(159,220,255,.32)"/>');
  parts.push('<path d="M 190 48 L 202 48 M 190 64 L 202 64 M 190 80 L 202 80 M 190 96 L 202 96 M 190 112 L 202 112 M 190 128 L 202 128 M 190 144 L 202 144 M 190 160 L 202 160" stroke="rgba(159,220,255,.14)" stroke-width="1"/>');
  parts.push('<path d="M 151 118 C 172 134, 190 130, 214 120" fill="none" stroke="#b8e7ff" stroke-width="1.2" stroke-dasharray="4 5"/>');
  parts.push('<path d="M 132 100 Q 132 62 150 58 Q 168 62 168 100 L 164 142 Q 150 156 136 142 Z" fill="#122a36" stroke="rgba(159,220,255,.65)" stroke-width="1.2"/>');
  parts.push('<ellipse cx="150" cy="86" rx="11" ry="15" fill="#d7e9e4" stroke="rgba(159,220,255,.7)" stroke-width="1"/>');
  parts.push('<path d="M 142 84 L 147 86 M 153 86 L 158 84" stroke="#78efff" stroke-width="1.6"/>');
  parts.push('<path d="M 140 102 Q 150 110 160 102" fill="none" stroke="rgba(159,220,255,.55)" stroke-width="1.2"/>');
  parts.push('<path d="M 138 143 Q 130 154 137 158 M 150 146 Q 144 160 150 168 M 162 143 Q 170 154 163 158" fill="none" stroke="rgba(159,220,255,.5)" stroke-width="1.2" stroke-linecap="round"/>');
  parts.push('<circle cx="224" cy="116" r="5" fill="#d9c7ba"/>');
  parts.push('<path d="M 218 123 Q 224 119 230 123 L 231 143 L 217 143 Z" fill="#2a2e38" stroke="rgba(159,220,255,.5)" stroke-width="1"/>');
  parts.push('<path d="M 235 130 L 240 136 L 235 142 L 230 136 Z" fill="#9fdcff" stroke="#e0f7ff" stroke-width="1"/>');
  parts.push('<text x="224" y="158" text-anchor="middle" fill="#c6ecff" font-size="8.5" font-family="Microsoft YaHei UI, sans-serif">携带核心</text>');
  parts.push('<circle cx="82" cy="62" r="8" fill="#10212b" stroke="#9fdcff" stroke-width="1.2"/>');
  parts.push('<path d="M 77 63 Q 82 52 87 63" fill="none" stroke="#9fdcff" stroke-width="1.2"/>');
  parts.push('<path d="M 82 70 L 82 80" fill="none" stroke="rgba(159,220,255,.45)" stroke-width="1" stroke-dasharray="2 4"/>');
  parts.push('<text x="82" y="48" text-anchor="middle" fill="#c6ecff" font-size="8.5" font-family="Microsoft YaHei UI, sans-serif">被攻击</text>');
  parts.push('<text x="150" y="16" text-anchor="middle" fill="#dff5ff" font-size="11" letter-spacing="1.5" font-family="Microsoft YaHei UI, sans-serif">' + detection + ' m 圆形感知</text>');
  parts.push('<text x="150" y="204" text-anchor="middle" fill="#cfc6c1" font-size="8.5" font-family="Microsoft YaHei UI, sans-serif">无视墙体 · 接触致盲 · 光照 ' + exposure + ' s 驱散 / ' + respawn + ' s 重生</text>');
  els.senseSvg.innerHTML = parts.join('');
  els.senseSvg.setAttribute('aria-label', '以希夷为圆心，半径 ' + detection + ' 米的核心感知范围。携带核心或被攻击时索敌；无视墙体，接触致盲，手电筒照 ' + exposure + ' 秒驱散，' + respawn + ' 秒后重生。');
}
// Viewer and boot code are appended below.
function initViewer() {
  if (state.viewerReady) return true;
  const canvas = els.canvas;
  if (!canvas || !els.stage) return false;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  state.renderer = renderer;

  const scene = new THREE.Scene();
  scene.background = null;
  scene.fog = new THREE.FogExp2(0x070a0f, 0.045);
  state.scene = scene;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.72;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80);
  state.camera = camera;
  updateCamera();

  const hemi = new THREE.HemisphereLight(0x9cbbf0, 0x201712, 0.85);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffe4c0, 2.6);
  key.position.set(3.8, 6.2, 4.5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 18;
  key.shadow.camera.left = -3.2;
  key.shadow.camera.right = 3.2;
  key.shadow.camera.top = 3.2;
  key.shadow.camera.bottom = -3.2;
  key.shadow.bias = -0.0004;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x7cb9ff, 1.45);
  rim.position.set(-4.2, 2.6, -4.4);
  scene.add(rim);
  const ember = new THREE.PointLight(0xff924f, 6, 9, 2);
  ember.position.set(0.4, 0.45, -1.1);
  scene.add(ember);
  state.emberLight = ember;
  const spirit = new THREE.PointLight(0x7de1ff, 0, 7.5, 2);
  spirit.position.set(-0.6, 1.55, -0.9);
  scene.add(spirit);
  state.spiritLight = spirit;

  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(1.55, 1.7, 0.16, 56),
    new THREE.MeshStandardMaterial({ color: 0x121820, roughness: 0.72, metalness: 0.35 })
  );
  plinth.position.y = -0.09;
  plinth.receiveShadow = true;
  scene.add(plinth);
  state.plinthY = -0.09;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.55, 0.026, 8, 96),
    new THREE.MeshBasicMaterial({ color: 0x8a6a45, transparent: true, opacity: 0.8 })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -0.005;
  scene.add(ring);

  const resize = function () {
    const w = els.stage.clientWidth;
    const h = els.stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(els.stage);
  else window.addEventListener('resize', resize);

  bindOrbit(canvas);
  state.viewerReady = true;
  renderer.setAnimationLoop(animate);
  return true;
}
function updateCamera() {
  if (!state.camera) return;
  const orbit = state.orbit;
  const target = state.target;
  state.camera.position.set(
    target.x + orbit.radius * Math.sin(orbit.polar) * Math.sin(orbit.azimuth),
    target.y + orbit.radius * Math.cos(orbit.polar),
    target.z + orbit.radius * Math.sin(orbit.polar) * Math.cos(orbit.azimuth)
  );
  state.camera.lookAt(target);
}
function bindOrbit(canvas) {
  canvas.addEventListener('pointerdown', function (event) {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    state.dragging = true;
    state.pointerX = event.clientX;
    state.pointerY = event.clientY;
    state.pointerId = event.pointerId;
    if (canvas.setPointerCapture) canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', function (event) {
    if (!state.dragging || (state.pointerId != null && event.pointerId !== state.pointerId)) return;
    const dx = event.clientX - state.pointerX;
    const dy = event.clientY - state.pointerY;
    state.pointerX = event.clientX;
    state.pointerY = event.clientY;
    state.orbit.azimuth -= dx * 0.008;
    state.orbit.polar = Math.max(0.72, Math.min(1.55, state.orbit.polar - dy * 0.006));
    updateCamera();
  });
  const release = function (event) {
    if (state.pointerId != null && event.pointerId !== state.pointerId) return;
    state.dragging = false;
    state.pointerId = null;
    if (canvas.releasePointerCapture) canvas.releasePointerCapture(event.pointerId);
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('wheel', function (event) {
    event.preventDefault();
    state.orbit.radius = Math.max(2.6, Math.min(7.0, state.orbit.radius + event.deltaY * 0.0026));
    updateCamera();
  }, { passive: false });
  canvas.addEventListener('dblclick', function () {
    state.orbit.azimuth = 0.62;
    state.orbit.polar = 1.28;
    state.orbit.radius = 4.9;
    updateCamera();
  });
}
function animate(now) {
  if (!state.renderer || state.disposed) return;
  const stamp = typeof now === 'number' ? now : performance.now();
  const dt = state.lastFrameTime ? Math.min(0.05, (stamp - state.lastFrameTime) / 1000) : 0.016;
  state.lastFrameTime = stamp;
  if (state.mixer) state.mixer.update(dt);
  state.renderer.render(state.scene, state.camera);
}
async function loadModel(def, seq) {
  const url = new URL(def.model || 'RobotExpressive.glb', MODEL_BASE).href;
  const gltf = await new GLTFLoader().loadAsync(url);
  if (seq !== state.loadSeq) {
    disposeObject(gltf.scene);
    return false;
  }
  const ai = getAi(def);
  const ghost = ai === 'ghost';
  const root = new THREE.Group();
  root.name = 'MonsterArchiveActor';
  const model = gltf.scene;
  model.name = 'MonsterArchiveModel';
  let box = new THREE.Box3().setFromObject(model);
  let height = box.max.y - box.min.y;
  if (!(height > 0.001)) height = 1;
  const scale = (Number(def.heightM) || 1.68) / height;
  model.scale.multiplyScalar(scale);
  model.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  const lift = ghost ? 0.28 : 0;
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= box.min.y;
  model.position.y += lift;
  model.traverse(function (object) {
    if (object.isMesh || object.isSkinnedMesh) {
      object.castShadow = !ghost;
      object.receiveShadow = !ghost;
      object.frustumCulled = false;
      const mats = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of mats) {
        if (!material) continue;
        if (material.map) material.map.anisotropy = Math.min(8, state.renderer.capabilities.getMaxAnisotropy());
        if (material.emissiveMap) material.emissiveMap.anisotropy = Math.min(8, state.renderer.capabilities.getMaxAnisotropy());
      }
    }
  });
  root.add(model);
  state.scene.add(root);
  state.actor = root;
  state.model = model;
  state.gltf = gltf;
  state.actions = {};
  state.activeSlot = null;
  state.activeAction = null;
  state.mixer = new THREE.AnimationMixer(model);
  state.mixer.addEventListener('finished', function (event) {
    if ((state.activeSlot === 'capture' || state.activeSlot === 'dispel') && state.activeAction === event.action) {
      applyAction('idle', true);
    }
  });
  if (state.emberLight) state.emberLight.intensity = ghost ? 1.6 : 6.0;
  if (state.spiritLight) state.spiritLight.intensity = ghost ? 7.0 : 0;
  state.target.y = Math.max(0.90, height * 0.5 + lift * 0.4);
  state.orbit.azimuth = 0.62;
  state.orbit.polar = 1.28;
  state.orbit.radius = ghost ? 5.0 : (ai === 'hearing' ? 5.2 : 4.7);
  updateCamera();
  applyAction('idle', true);
  return true;
}
async function switchType(typeId) {
  const def = state.types.find(function (type) { return type.id === typeId; });
  if (!def) return false;
  if (state.ready && state.def && state.def.id === def.id && state.model) return true;
  state.def = def;
  state.loadSeq += 1;
  const seq = state.loadSeq;
  state.ready = false;
  state.lastError = null;
  if (els.error) els.error.hidden = true;
  if (els.loading) {
    els.loading.hidden = false;
    els.loading.textContent = '正在读取 ' + (def.name || '怪物') + ' 的模型与动作…';
  }
  disposeActor();
  renderInfo(def);
  try { history.replaceState(null, '', '#' + def.id); } catch (error) {}
  try {
    const ok = await loadModel(def, seq);
    if (seq !== state.loadSeq) return false;
    if (ok) {
      state.ready = true;
      if (els.loading) els.loading.hidden = true;
    }
    return ok;
  } catch (error) {
    if (seq !== state.loadSeq) return false;
    console.error('[ashen] monster archive model failed', error);
    showError('怪物模型载入失败：' + (error && error.message ? error.message : String(error)));
    return false;
  }
}
async function init() {
  const response = await fetch(DATA_URL);
  if (!response.ok) throw new Error('怪物档案读取失败：HTTP ' + response.status);
  const data = await response.json();
  state.data = data;
  state.types = Object.values(data.types || {});
  if (!state.types.length) throw new Error('怪物档案为空');
  initViewer();
  buildTypeTabs();
  const rawHash = decodeURIComponent((location.hash || '').replace(/^#/, ''));
  const first = state.types.find(function (type) { return type.id === rawHash; }) || state.types[0];
  await switchType(first.id);
}
function modelStats() {
  const out = { meshes: 0, skinnedMeshes: 0, bones: 0, materials: 0, transparentMaterials: 0, triangles: 0, textures: 0 };
  if (!state.model) return out;
  const materials = new Set();
  const textures = new Set();
  state.model.traverse(function (object) {
    if (object.isMesh || object.isSkinnedMesh) {
      out.meshes += 1;
      if (object.isSkinnedMesh) out.skinnedMeshes += 1;
      const geometry = object.geometry;
      if (geometry) {
        if (geometry.index) out.triangles += Math.floor(geometry.index.count / 3);
        else if (geometry.attributes.position) out.triangles += Math.floor(geometry.attributes.position.count / 3);
      }
      const list = Array.isArray(object.material) ? object.material : (object.material ? [object.material] : []);
      for (const material of list) if (material) materials.add(material);
    }
    if (object.isBone) out.bones += 1;
  });
  for (const material of materials) {
    out.materials += 1;
    if (material.transparent) out.transparentMaterials += 1;
    for (const key of Object.keys(material)) {
      const value = material[key];
      if (value && value.isTexture) textures.add(value);
    }
  }
  out.textures = textures.size;
  return out;
}
window.__monsterArchive = {
  get ready() { return state.ready; },
  get data() { return state.data; },
  listTypes() {
    return state.types.map(function (type) { return { id: type.id, name: type.name, ai: getAi(type), model: type.model }; });
  },
  getInfo() {
    const def = state.def;
    return {
      ready: state.ready,
      loading: !!(els.loading && !els.loading.hidden),
      typeId: def ? def.id : null,
      name: def ? def.name : null,
      ai: def ? getAi(def) : null,
      modelLoaded: !!state.model,
      modelUrl: def ? def.model : null,
      activeSlot: state.activeSlot,
      animationNames: def ? Object.keys(def.animations || {}) : [],
      animationLabels: def ? def.animationLabels || {} : {},
      animationClipNames: state.gltf ? state.gltf.animations.map(function (clip) { return clip.name; }) : [],
      traitCount: def ? (def.traits || []).length : 0,
      weightLevel: def ? def.weightLevel : null,
      bubbleTrapSeconds: def ? (def.bubbleTrapSeconds == null ? null : def.bubbleTrapSeconds) : null,
      bubbleTrapActualSeconds: def ? trapSeconds(def) : null,
      visionRangeM: def && def.vision ? def.vision.rangeM : null,
      visionHalfAngleDeg: def && def.vision ? def.vision.halfAngleDeg : null,
      sightMemoryS: def ? def.sightMemorySeconds : null,
      hearingRangeM: def && def.hearing ? def.hearing.rangeM : null,
      hearingGraceS: def && def.hearing ? def.hearing.graceSeconds : null,
      detectionRangeM: def && def.ghost ? def.ghost.detectionRangeM : null,
      baseSpeedMps: def && def.ghost ? def.ghost.baseSpeedMps : null,
      aggroSpeedMps: def && def.ghost ? def.ghost.aggroSpeedMps : null,
      lightExposureSeconds: def && def.ghost ? def.ghost.lightExposureSeconds : null,
      lightRespawnSeconds: def && def.ghost ? def.ghost.lightRespawnSeconds : null,
      senseTitle: def ? senseMeta(def).title : null,
      senseSubtitle: def ? senseMeta(def).subtitle : null,
      modelStats: modelStats(),
      error: state.lastError,
    };
  },
  getSenseText() {
    return {
      title: els.senseTitle ? els.senseTitle.textContent : '',
      copy: els.senseCopy ? els.senseCopy.textContent : '',
      caption: els.senseCaption ? els.senseCaption.textContent : '',
      svg: els.senseSvg ? els.senseSvg.innerHTML : '',
    };
  },
  setType(typeId) { return switchType(typeId); },
  setAnimation(slot) { return applyAction(slot); },
};
els.tabs?.addEventListener('click', function (event) {
  const button = event.target.closest ? event.target.closest('.mon-tab') : null;
  if (!button || !button.dataset.type) return;
  switchType(button.dataset.type);
});
els.animationBar?.addEventListener('click', function (event) {
  const button = event.target.closest ? event.target.closest('.mon-anim-btn') : null;
  if (!button || !button.dataset.slot) return;
  if (state.ready) applyAction(button.dataset.slot);
});
window.addEventListener('hashchange', function () {
  const rawHash = decodeURIComponent((location.hash || '').replace(/^#/, ''));
  if (!rawHash) return;
  if (state.types.some(function (type) { return type.id === rawHash; })) switchType(rawHash);
});
init().catch(function (error) {
  console.error('[ashen] monster archive failed', error);
  showError('怪物档案载入失败：' + (error && error.message ? error.message : String(error)));
});
