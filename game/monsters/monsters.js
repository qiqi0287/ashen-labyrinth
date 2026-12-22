import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const DATA_URL = new URL('../data/monsters.json', import.meta.url).href;
const MODEL_BASE = new URL('../assets/models/', import.meta.url).href;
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
  visionSvg: document.getElementById('monster-vision-svg'),
  visionCaption: document.getElementById('monster-vision-caption'),
  visionAngle: document.getElementById('monster-vision-angle'),
  visionHalf: document.getElementById('monster-vision-half'),
  visionRange: document.getElementById('monster-vision-range'),
  counterplay: document.getElementById('monster-counterplay'),
  note: document.getElementById('monster-note'),
  animationBar: document.getElementById('monster-animations'),
  buttons: Array.from(document.querySelectorAll('.mon-anim-btn')),
};

const state = {
  ready: false,
  info: null,
  def: null,
  renderer: null,
  scene: null,
  camera: null,
  lastFrameTime: 0,
  mixer: null,
  actions: {},
  activeSlot: null,
  activeAction: null,
  model: null,
  orbit: { azimuth: 0.62, polar: 1.28, radius: 4.7 },
  target: new THREE.Vector3(0, 0.92, 0),
  dragging: false,
  pointerX: 0,
  pointerY: 0,
  pointerId: null,
  disposed: false,
};

function showError(message) {
  if (els.loading) els.loading.hidden = true;
  if (els.error) { els.error.hidden = false; els.error.textContent = message; }
}

function clipFor(slot) {
  const name = state.def && state.def.animations ? state.def.animations[slot] : null;
  if (!name || !state.gltf) return null;
  return state.gltf.animations.find((clip) => clip.name === name) || state.gltf.animations.find((clip) => clip.name.toLowerCase() === String(name).toLowerCase()) || null;
}

function applyAction(slot, immediate = false) {
  const clip = clipFor(slot);
  if (!clip || !state.mixer) return false;
  const once = slot === 'capture';
  if (state.actions[slot] && state.activeAction === state.actions[slot] && !once) return true;
  let action = state.actions[slot];
  if (!action) {
    action = state.mixer.clipAction(clip);
    state.actions[slot] = action;
  }
  action.reset();
  action.enabled = true;
  if (once) {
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
  for (const btn of els.buttons) {
    const active = btn.dataset.slot === slot;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
  return true;
}

function renderInfo(def) {
  const vision = def.vision || {};
  const chase = def.chase || {};
  const totalAngle = Number(vision.halfAngleDeg || 35) * 2;
  document.title = def.name + ' · 怪物档案 · 灰幕回廊';
  if (els.name) els.name.textContent = def.name;
  if (els.subtitle) els.subtitle.textContent = def.subtitle || '';
  if (els.role) els.role.textContent = def.role || '怪物';
  if (els.description) els.description.textContent = def.description || '';
  if (els.counterplay) els.counterplay.textContent = def.counterplay || '';
  const stats = [
    ['视野距离', (vision.rangeM ?? 14) + ' m'],
    ['视野角度', totalAngle + '°'],
    ['追击速度', (chase.chaseSpeedMps ?? 3.55) + ' m/s'],
    ['捕获距离', (chase.captureRangeM ?? 1.9) + ' m'],
    ['重量等级', def.weightLabel || ((def.weightLevel || 1) + ' 级')],
    ['水泡禁锢', (def.bubbleTrapSeconds ?? 2.0) + ' s'],
  ];
  if (els.stats) {
    els.stats.innerHTML = stats.map(([label, value]) => '<div class="mon-stat"><span>' + label + '</span><strong>' + value + '</strong></div>').join('');
  }
  if (els.traits) {
    els.traits.innerHTML = (def.traits || []).map((trait) => '<div class="mon-trait"><strong>' + (trait.name || '') + '</strong><p>' + (trait.description || '') + '</p></div>').join('');
  }
  if (els.visionAngle) els.visionAngle.textContent = totalAngle + '°';
  if (els.visionHalf) els.visionHalf.textContent = String(vision.halfAngleDeg ?? 35) + '°';
  if (els.visionRange) els.visionRange.textContent = (vision.rangeM ?? 14) + ' m';
  if (els.visionCaption) els.visionCaption.textContent = vision.visibleByDefault ? '当前演示阶段：视野扇形直接显示在局内地面' : '视野扇形当前隐藏';
  if (els.note) els.note.textContent = '临时模型说明：当前怪物由 CC0 的 RobotExpressive 示例机器人临时担任，仅用于验证怪物系统；后续怪物会继续沿用本档案的字段结构（视野距离/角度、重量等级、特性与动作）。';
  renderVisionSvg(vision);
}

function renderVisionSvg(vision) {
  if (!els.visionSvg) return;
  const cx = 150, cy = 176, r = 126;
  const halfDeg = Number(vision.halfAngleDeg ?? 35);
  const half = THREE.MathUtils.degToRad(halfDeg);
  const a0 = -Math.PI / 2 - half, a1 = -Math.PI / 2 + half;
  const x0 = (cx + Math.cos(a0) * r).toFixed(1), y0 = (cy + Math.sin(a0) * r).toFixed(1);
  const x1 = (cx + Math.cos(a1) * r).toFixed(1), y1 = (cy + Math.sin(a1) * r).toFixed(1);
  const xm = (cx + Math.cos(-Math.PI / 2) * r).toFixed(1), ym = (cy + Math.sin(-Math.PI / 2) * r).toFixed(1);
  els.visionSvg.setAttribute('aria-label', '以怪物朝向为中轴的 ' + (halfDeg * 2) + ' 度扇形视野，最远 ' + (vision.rangeM ?? 14) + ' 米');
  els.visionSvg.innerHTML = [
    '<defs>',
    '<radialGradient id="mon-vision-fill" cx="50%" cy="100%" r="100%"><stop offset="0%" stop-color="#ffd28c" stop-opacity=".45"/><stop offset="70%" stop-color="#ff9b57" stop-opacity=".18"/><stop offset="100%" stop-color="#ff7c39" stop-opacity="0"/></radialGradient>',
    '<radialGradient id="mon-ground-fill" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#364554" stop-opacity=".45"/><stop offset="100%" stop-color="#0b1017" stop-opacity="0"/></radialGradient>',
    '</defs>',
    '<ellipse cx="150" cy="178" rx="126" ry="34" fill="url(#mon-ground-fill)"/>',
    '<circle cx="150" cy="176" r="98" fill="none" stroke="rgba(255,181,111,.18)" stroke-width="1" stroke-dasharray="3 6"/>',
    '<circle cx="150" cy="176" r="64" fill="none" stroke="rgba(255,181,111,.16)" stroke-width="1" stroke-dasharray="2 6"/>',
    '<path d="M ' + cx + ' ' + cy + ' L ' + x0 + ' ' + y0 + ' A ' + r + ' ' + r + ' 0 0 1 ' + x1 + ' ' + y1 + ' Z" fill="url(#mon-vision-fill)" stroke="rgba(255,190,133,.62)" stroke-width="1.5"/>',
    '<path d="M ' + cx + ' ' + cy + ' L ' + x0 + ' ' + y0 + '" fill="none" stroke="rgba(255,205,151,.38)" stroke-width="1" stroke-dasharray="4 5"/>',
    '<path d="M ' + cx + ' ' + cy + ' L ' + x1 + ' ' + y1 + '" fill="none" stroke="rgba(255,205,151,.38)" stroke-width="1" stroke-dasharray="4 5"/>',
    '<path d="M ' + cx + ' ' + cy + ' L ' + xm + ' ' + ym + '" fill="none" stroke="rgba(255,231,199,.52)" stroke-width="1" stroke-dasharray="2 5"/>',
    '<text x="150" y="24" text-anchor="middle" fill="#ffe4c9" font-size="11" letter-spacing="1.5" font-family="Microsoft YaHei UI, sans-serif">' + (halfDeg * 2) + '° 朝向扇形</text>',
    '<text x="' + (cx + (Math.cos(a0) * (r + 12))).toFixed(1) + '" y="' + (cy + Math.sin(a0) * (r + 12)).toFixed(1) + '" text-anchor="middle" fill="#ffd497" font-size="10" font-family="Microsoft YaHei UI, sans-serif">' + halfDeg + '°</text>',
    '<text x="' + (cx + (Math.cos(a1) * (r + 12))).toFixed(1) + '" y="' + (cy + Math.sin(a1) * (r + 12)).toFixed(1) + '" text-anchor="middle" fill="#ffd497" font-size="10" font-family="Microsoft YaHei UI, sans-serif">' + halfDeg + '°</text>',
    '<text x="134" y="' + (cy - 96) + '" text-anchor="end" fill="#cfd8e2" font-size="9" font-family="Microsoft YaHei UI, sans-serif">' + (vision.rangeM ?? 14) + ' m</text>',
    '<rect x="139" y="157" width="22" height="27" rx="4" fill="#101b27" stroke="#ffb56f" stroke-width="1.6"/>',
    '<circle cx="150" cy="166" r="4" fill="#ffb56f"/>',
    '<path d="M 143 176 L 150 187 L 157 176" fill="none" stroke="#ffb56f" stroke-width="1.6" stroke-linejoin="round"/>',
    '<text x="168" y="177" fill="#d4c7bb" font-size="9" font-family="Microsoft YaHei UI, sans-serif">怪物朝向</text>',
  ].join('');
}

async function setupViewer(def) {
  const canvas = els.canvas;
  if (!canvas || !els.stage) return;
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
  scene.fog = new THREE.FogExp2(0x070a0f, 0.06);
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

  // Low stone display plinth keeps the model grounded in the transparent stage.
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(1.55, 1.7, 0.16, 56),
    new THREE.MeshStandardMaterial({ color: 0x121820, roughness: 0.72, metalness: 0.35 })
  );
  plinth.position.y = -0.09;
  plinth.receiveShadow = true;
  scene.add(plinth);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.55, 0.026, 8, 96),
    new THREE.MeshBasicMaterial({ color: 0x8a6a45, transparent: true, opacity: 0.8 })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -0.005;
  scene.add(ring);

  const root = new THREE.Group();
  root.name = 'MonsterArchiveActor';
  scene.add(root);
  state.actor = root;

  const gltf = await new GLTFLoader().loadAsync(new URL(def.model || 'RobotExpressive.glb', MODEL_BASE).href);
  state.gltf = gltf;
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
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= box.min.y;
  model.traverse((object) => {
    if (object.isMesh || object.isSkinnedMesh) {
      object.castShadow = true;
      object.receiveShadow = true;
      object.frustumCulled = false;
      const mats = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of mats) {
        if (!material) continue;
        material.side = THREE.FrontSide;
        if (material.map) material.map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      }
    }
  });
  root.add(model);
  state.model = model;
  state.mixer = new THREE.AnimationMixer(model);
  state.mixer.addEventListener('finished', (event) => {
    if (state.activeSlot === 'capture' && state.activeAction === event.action) applyAction('idle');
  });
  applyAction('idle', true);

  const resize = () => {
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
  if (els.loading) els.loading.hidden = true;
  state.ready = true;
  renderer.setAnimationLoop(animate);
}

function updateCamera() {
  if (!state.camera) return;
  const { azimuth, polar, radius } = state.orbit;
  const t = state.target;
  state.camera.position.set(
    t.x + radius * Math.sin(polar) * Math.sin(azimuth),
    t.y + radius * Math.cos(polar),
    t.z + radius * Math.sin(polar) * Math.cos(azimuth)
  );
  state.camera.lookAt(t);
}

function bindOrbit(canvas) {
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    state.dragging = true;
    state.pointerX = event.clientX;
    state.pointerY = event.clientY;
    state.pointerId = event.pointerId;
    canvas.setPointerCapture?.(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!state.dragging || (state.pointerId != null && event.pointerId !== state.pointerId)) return;
    const dx = event.clientX - state.pointerX;
    const dy = event.clientY - state.pointerY;
    state.pointerX = event.clientX;
    state.pointerY = event.clientY;
    state.orbit.azimuth -= dx * 0.008;
    state.orbit.polar = Math.max(0.72, Math.min(1.55, state.orbit.polar - dy * 0.006));
    updateCamera();
  });
  const release = (event) => {
    if (state.pointerId != null && event.pointerId !== state.pointerId) return;
    state.dragging = false;
    state.pointerId = null;
    canvas.releasePointerCapture?.(event.pointerId);
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    state.orbit.radius = Math.max(2.6, Math.min(7.0, state.orbit.radius + event.deltaY * 0.0026));
    updateCamera();
  }, { passive: false });
  canvas.addEventListener('dblclick', () => {
    state.orbit.azimuth = 0.62;
    state.orbit.polar = 1.28;
    state.orbit.radius = 4.7;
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

async function init() {
  const response = await fetch(DATA_URL);
  if (!response.ok) throw new Error('怪物档案读取失败：HTTP ' + response.status);
  const data = await response.json();
  const types = Object.values(data.types || {});
  if (!types.length) throw new Error('怪物档案为空');
  const def = types[0];
  state.def = def;
  state.info = { typeId: def.id, name: def.name, vision: def.vision, traits: (def.traits || []).length, sources: [def.model] };
  renderInfo(def);
  await setupViewer(def);
  window.__monsterArchive = {
    get ready() { return state.ready; },
    getInfo() {
      return {
        ready: state.ready,
        typeId: state.def?.id || null,
        name: state.def?.name || null,
        modelLoaded: !!state.model,
        activeSlot: state.activeSlot,
        animationNames: Object.keys(state.actions),
        traitCount: (state.def?.traits || []).length,
        visionRangeM: state.def?.vision?.rangeM ?? null,
        visionHalfAngleDeg: state.def?.vision?.halfAngleDeg ?? null,
        weightLevel: state.def?.weightLevel ?? null,
        bubbleTrapSeconds: state.def?.bubbleTrapSeconds ?? null,
      };
    },
    setAnimation(slot) { return applyAction(slot); },
  };
}

for (const button of els.buttons) {
  button.addEventListener('click', () => { if (state.ready) applyAction(button.dataset.slot); });
}

init().catch((error) => {
  console.error('[ashen] monster archive failed', error);
  showError('怪物档案载入失败：' + (error && error.message ? error.message : String(error)));
});
