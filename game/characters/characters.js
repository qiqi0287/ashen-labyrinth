import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const CHARACTERS = {
  dania: {
    name: '达妮娅',
    sub: 'Dania · Tripo v3 LOD3',
    fallback: 'D',
    url: new URL('../../tools/dania-tripo/export/DaniaTripo_Game_v3_LOD3.glb', import.meta.url).href,
  },
  robot: {
    name: '示例机器人',
    sub: 'RobotExpressive · CC0 1.0',
    fallback: 'R',
    url: new URL('../assets/models/RobotExpressive.glb', import.meta.url).href,
  },
};
const PALETTE = ['#ff9960', '#ffd36e', '#e9c1cd', '#9ad7ff', '#9be59a', '#c9b3ff', '#ffffff', '#1b1f28', '#b43a3a', '#5b3a2a'];
const PAINT_SIZE = 1024;
const THUMB_SIZE = 256;

const app = document.getElementById('char-app');
const els = {
  wrap: document.getElementById('char-canvas-wrap'),
  loading: document.getElementById('char-loading'),
  loadingText: document.getElementById('char-loading-text'),
  error: document.getElementById('char-error'),
  toast: document.getElementById('char-toast'),
  previewName: document.getElementById('preview-name'),
  previewSub: document.getElementById('preview-sub'),
  stageHint: document.getElementById('stage-hint'),
  topHint: document.getElementById('char-top-hint'),
  avatarList: document.getElementById('avatar-list'),
  cards: Array.from(document.querySelectorAll('.avatar-card')),
  listPanel: document.getElementById('character-list-panel'),
  customPanel: document.getElementById('custom-panel'),
  customName: document.getElementById('custom-name'),
  palette: document.getElementById('palette-presets'),
  colorInput: document.getElementById('paint-color'),
  brushInput: document.getElementById('brush-size'),
  brushOutput: document.getElementById('brush-size-out'),
  brushPreview: document.getElementById('brush-preview'),
  resetPaint: document.getElementById('reset-paint'),
  exitCustom: document.getElementById('exit-custom'),
  avatars: {
    dania: { img: document.getElementById('avatar-dania'), fallback: document.getElementById('avatar-dania-fallback') },
    robot: { img: document.getElementById('avatar-robot'), fallback: document.getElementById('avatar-robot-fallback') },
  },
};

const state = {
  renderer: null,
  scene: null,
  camera: null,
  gltfLoader: new GLTFLoader(),
  characters: {},
  activeId: 'dania',
  customizing: false,
  pointerMode: null,
  pointerId: null,
  lastX: 0,
  lastY: 0,
  lastOrbitTime: 0,
  paintColor: '#ff9960',
  brushSize: 28,
  raycaster: new THREE.Raycaster(),
  pointer: new THREE.Vector2(),
  orbit: {
    yaw: 0.25,
    pitch: 0.08,
    dist: 3.4,
    minDist: 1.0,
    maxDist: 9,
    baseDist: 3.4,
    target: new THREE.Vector3(0, 0.95, 0),
  },
  stage: null,
  thumbRT: null,
  thumbCamera: null,
  lastPaint: null,
  initialized: false,
};

for (const id of Object.keys(CHARACTERS)) {
  state.characters[id] = {
    id,
    meta: CHARACTERS[id],
    loaded: false,
    error: null,
    root: null,
    bbox: null,
    size: null,
    center: null,
    mixer: null,
    idle: null,
    records: new Map(),
  };
}

function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
function clamp01(v) { return clamp(v, 0, 1); }
function isWhite(c) { return c.r > 0.995 && c.g > 0.995 && c.b > 0.995; }
function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function showToast(text, duration = 1800) {
  if (!els.toast) return;
  els.toast.textContent = text;
  els.toast.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => els.toast.classList.remove('show'), duration);
}
function showError(text) {
  if (!els.error) return;
  els.error.textContent = text;
  els.error.hidden = false;
  if (els.loading) els.loading.hidden = true;
}

function setupRenderer() {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (error) {
    showError('无法创建 WebGL 上下文。请使用支持 WebGL 的桌面 Chrome / Edge，并检查硬件加速是否开启。');
    throw error;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.tabIndex = 0;
  renderer.domElement.setAttribute('aria-label', '角色三维预览画布');
  els.wrap.appendChild(renderer.domElement);
  state.renderer = renderer;
}

function setupScene() {
  const scene = new THREE.Scene();
  state.scene = scene;
  const pmrem = new THREE.PMREMGenerator(state.renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.62;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight(0xfff0df, 0x2a2a36, 1.15);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffdfc2, 2.7);
  key.position.set(3.6, 5.5, 4.5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x8fc7ff, 2.3);
  rim.position.set(-4.5, 2.7, -4.2);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffb56f, 0.95);
  fill.position.set(-1.2, 1.5, 4.2);
  scene.add(fill);

  const stage = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x12171d, roughness: 0.36, metalness: 0.65 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.3, 0.12, 72), baseMat);
  base.position.y = -0.06;
  stage.add(base);
  const top = new THREE.Mesh(new THREE.CircleGeometry(1.11, 72), new THREE.MeshStandardMaterial({ color: 0x0c1117, roughness: 0.5, metalness: 0.35 }));
  top.rotation.x = -Math.PI / 2;
  top.position.y = 0.002;
  stage.add(top);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xff9a5c, transparent: true, opacity: 0.72, toneMapped: false });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.014, 6, 100), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.025;
  stage.add(ring);
  const ringOuter = new THREE.Mesh(new THREE.TorusGeometry(1.27, 0.007, 6, 100), new THREE.MeshBasicMaterial({ color: 0x9bc7ff, transparent: true, opacity: 0.26, toneMapped: false }));
  ringOuter.rotation.x = Math.PI / 2;
  ringOuter.position.y = 0.03;
  stage.add(ringOuter);
  scene.add(stage);
  state.stage = stage;

  const camera = new THREE.PerspectiveCamera(34, Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight), 0.05, 80);
  camera.position.set(0.9, 1.55, 3.4);
  state.camera = camera;
}

function ensureUvs(mesh) {
  const geometry = mesh.geometry;
  if (!geometry || geometry.attributes.uv) return;
  const pos = geometry.attributes.position;
  if (!pos) return;
  geometry.computeBoundingBox();
  const bbox = geometry.boundingBox;
  const height = Math.max(1e-6, bbox.max.y - bbox.min.y);
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    uv[i * 2] = 0.5 + Math.atan2(z, x) / (Math.PI * 2);
    uv[i * 2 + 1] = 1 - (y - bbox.min.y) / height;
  }
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
}

function makePaintRecord(mesh, material, index) {
  return {
    mesh,
    index,
    material,
    originalMap: material.map || null,
    originalColor: material.color ? material.color.clone() : new THREE.Color(0xffffff),
    canvas: null,
    ctx: null,
    texture: null,
  };
}

function setupCharacter(id, gltf) {
  const c = state.characters[id];
  const sceneRoot = gltf.scene;
  sceneRoot.updateMatrixWorld(true);
  const root = new THREE.Group();
  root.name = 'character_' + id;
  root.add(sceneRoot);
  const records = new Map();
  sceneRoot.traverse((object) => {
    if (!object.isMesh) return;
    object.frustumCulled = false;
    ensureUvs(object);
    const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
    const cloned = sourceMaterials.map((src, index) => {
      const mat = src.clone();
      mat.side = THREE.DoubleSide;
      if (mat.map) mat.map.anisotropy = Math.min(8, state.renderer.capabilities.getMaxAnisotropy());
      mat.needsUpdate = true;
      records.set(object.uuid + ':' + index, makePaintRecord(object, mat, index));
      return mat;
    });
    object.material = Array.isArray(object.material) ? cloned : cloned[0];
  });
  root.updateMatrixWorld(true);
  let bbox = new THREE.Box3().setFromObject(root);
  const center0 = bbox.getCenter(new THREE.Vector3());
  sceneRoot.position.x -= center0.x;
  sceneRoot.position.z -= center0.z;
  sceneRoot.position.y -= bbox.min.y;
  root.updateMatrixWorld(true);
  bbox = new THREE.Box3().setFromObject(root);
  const size = bbox.getSize(new THREE.Vector3());
  const center = bbox.getCenter(new THREE.Vector3());
  state.scene.add(root);
  root.visible = false;

  const mixer = new THREE.AnimationMixer(sceneRoot);
  const clips = gltf.animations || [];
  const idleClip = clips.find((clip) => /idle/i.test(clip.name)) || clips[0] || null;
  let idle = null;
  if (idleClip) {
    const action = mixer.clipAction(idleClip);
    action.play();
    idle = action;
  }

  c.loaded = true;
  c.error = null;
  c.root = root;
  c.bbox = bbox;
  c.size = size;
  c.center = center;
  c.mixer = mixer;
  c.idle = idle;
  c.records = records;
  c.root.visible = id === state.activeId;

  if (id === state.activeId) {
    applyActiveUi(true);
  }
  try {
    renderThumbnail(id);
  } catch (error) {
    console.warn('[characters] thumbnail failed', error);
  }
  console.info('[characters] loaded', id, 'meshes', sceneRoot.getObjectsByProperty('isMesh', true).length, 'height', size.y.toFixed(3));
}

async function loadCharacter(id) {
  const meta = CHARACTERS[id];
  return new Promise((resolve, reject) => {
    state.gltfLoader.load(meta.url, (gltf) => {
      try {
        setupCharacter(id, gltf);
        resolve();
      } catch (error) {
        reject(error);
      }
    }, (event) => {
      if (id === state.activeId && event.total) {
        const pct = Math.round(clamp(event.loaded / event.total, 0, 1) * 100);
        if (els.loadingText) els.loadingText.textContent = '正在加载' + meta.name + '… ' + pct + '%';
      }
    }, (error) => reject(error));
  });
}

function fitCamera(c) {
  if (!c || !c.loaded || !state.camera) return;
  const size = c.size;
  const aspect = Math.max(0.2, state.camera.aspect || 1);
  const fov = THREE.MathUtils.degToRad(state.camera.fov);
  const fitH = (size.y * 0.5) / Math.tan(fov * 0.5);
  const fitW = (size.x * 0.5) / (Math.tan(fov * 0.5) * aspect);
  const fit = Math.max(fitH, fitW) * 1.18 + 0.35;
  state.orbit.baseDist = fit;
  state.orbit.dist = fit;
  state.orbit.minDist = Math.max(0.9, fit * 0.42);
  state.orbit.maxDist = fit * 2.2;
  state.orbit.target.set(c.center.x, c.center.y, c.center.z);
  state.orbit.yaw = 0.28;
  state.orbit.pitch = 0.08;
  state.lastOrbitTime = performance.now();
}

function applyActiveUi(resetCamera) {
  const c = state.characters[state.activeId];
  for (const id of Object.keys(state.characters)) {
    const ch = state.characters[id];
    if (ch.root) ch.root.visible = ch.loaded && id === state.activeId;
  }
  for (const card of els.cards) {
    const active = card.dataset.character === state.activeId;
    card.classList.toggle('selected', active);
    card.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
  if (c) {
    els.previewName.textContent = c.meta.name;
    els.previewSub.textContent = c.meta.sub;
    els.customName.textContent = c.meta.name;
  }
  if (els.error) els.error.hidden = true;
  if (!c || !c.loaded) {
    if (els.loading && !c?.error) {
      els.loading.hidden = false;
      if (els.loadingText) els.loadingText.textContent = '正在加载' + (c ? c.meta.name : '') + '…';
    }
    if (c && c.error) showError('角色加载失败：' + c.error);
    return;
  }
  if (els.loading) els.loading.hidden = true;
  if (resetCamera) fitCamera(c);
}

function selectCharacter(id) {
  if (!CHARACTERS[id]) return;
  if (state.customizing) return;
  state.activeId = id;
  applyActiveUi(true);
}

function enterCustomize(id) {
  if (id) {
    state.activeId = id;
    applyActiveUi(false);
  }
  const c = state.characters[state.activeId];
  if (!c || !c.loaded) {
    showToast('模型仍在加载，请稍候再试');
    return;
  }
  state.customizing = true;
  els.listPanel.hidden = true;
  els.customPanel.hidden = false;
  app.classList.add('is-painting');
  els.topHint.textContent = '左键涂抹上色 · 右键拖动旋转视角 · 滚轮缩放';
  els.stageHint.textContent = '左键把颜色涂到角色表面 · 右键拖动旋转 · 滚轮缩放';
  c.root.visible = true;
  fitCamera(c);
  state.orbit.yaw = 0;
  state.orbit.pitch = 0.06;
  state.lastPaint = null;
  state.lastOrbitTime = performance.now();
  syncPaintUi();
  if (els.brushPreview) els.brushPreview.style.background = state.paintColor;
}

function exitCustomize() {
  if (!state.customizing) return;
  state.customizing = false;
  state.pointerMode = null;
  state.pointerId = null;
  state.lastPaint = null;
  app.classList.remove('is-painting');
  els.listPanel.hidden = false;
  els.customPanel.hidden = true;
  els.topHint.textContent = '单击头像选择角色 · 双击头像进入角色界面';
  els.stageHint.textContent = '拖动旋转视角 · 滚轮缩放';
  state.renderer?.domElement.classList.remove('orbiting');
  applyActiveUi(false);
}

function startOrbit(event) {
  state.pointerMode = 'orbit';
  state.pointerId = event.pointerId;
  state.lastX = event.clientX;
  state.lastY = event.clientY;
  state.lastOrbitTime = performance.now();
  state.renderer.domElement.classList.add('orbiting');
  try { state.renderer.domElement.setPointerCapture(event.pointerId); } catch {}
}

function raycastCharacterAt(clientX, clientY) {
  const c = state.characters[state.activeId];
  if (!c || !c.loaded) return null;
  const rect = state.renderer.domElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  state.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  state.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  state.camera.updateMatrixWorld();
  c.root.updateMatrixWorld(true);
  state.raycaster.setFromCamera(state.pointer, state.camera);
  const hits = state.raycaster.intersectObject(c.root, true);
  for (const hit of hits) {
    if (!hit.object.isMesh || !hit.uv) continue;
    const index = hit.face && hit.face.materialIndex != null ? hit.face.materialIndex : 0;
    const rec = c.records.get(hit.object.uuid + ':' + index);
    if (rec) return { hit, rec };
  }
  return null;
}

function ensurePaintSurface(rec) {
  if (rec.texture) return;
  const size = PAINT_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  let drewMap = false;
  if (rec.originalMap && rec.originalMap.image) {
    try {
      ctx.drawImage(rec.originalMap.image, 0, 0, size, size);
      drewMap = true;
    } catch {
      drewMap = false;
    }
  }
  if (!drewMap) {
    ctx.fillStyle = '#' + rec.originalColor.getHexString();
    ctx.fillRect(0, 0, size, size);
  } else if (!isWhite(rec.originalColor)) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = '#' + rec.originalColor.getHexString();
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(4, state.renderer.capabilities.getMaxAnisotropy());
  rec.material.map = texture;
  if (rec.material.color) rec.material.color.set(0xffffff);
  rec.material.needsUpdate = true;
  rec.canvas = canvas;
  rec.ctx = ctx;
  rec.texture = texture;
}

function paintBrush(rec, u, v, radiusScale) {
  ensurePaintSurface(rec);
  if (!rec.ctx || !rec.canvas) return;
  const x = clamp01(u) * rec.canvas.width;
  const y = clamp01(v) * rec.canvas.height;
  const radius = state.brushSize * (rec.canvas.width / 1024) * (radiusScale || 1);
  if (radius <= 0) return;
  const rgb = hexToRgb(state.paintColor);
  const color = rgb.r + ',' + rgb.g + ',' + rgb.b;
  const gradient = rec.ctx.createRadialGradient(x, y, radius * 0.55, x, y, radius);
  gradient.addColorStop(0, 'rgba(' + color + ',1)');
  gradient.addColorStop(0.74, 'rgba(' + color + ',0.93)');
  gradient.addColorStop(1, 'rgba(' + color + ',0)');
  rec.ctx.globalCompositeOperation = 'source-over';
  rec.ctx.fillStyle = gradient;
  rec.ctx.beginPath();
  rec.ctx.arc(x, y, radius, 0, Math.PI * 2);
  rec.ctx.fill();
  rec.texture.needsUpdate = true;
}

function paintFromHit(pick) {
  if (!pick) return;
  const rec = pick.rec;
  const uv = pick.hit.uv;
  if (!uv) return;
  if (state.lastPaint && state.lastPaint.rec === rec) {
    const from = state.lastPaint;
    const radius = state.brushSize * (rec.canvas ? rec.canvas.width : PAINT_SIZE) / 1024;
    const canvasSize = rec.canvas ? rec.canvas.width : PAINT_SIZE;
    const dx = (uv.x - from.u) * canvasSize;
    const dy = (uv.y - from.v) * canvasSize;
    const distance = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(distance / Math.max(1.5, radius * 0.38)));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      paintBrush(rec, from.u + (uv.x - from.u) * t, from.v + (uv.y - from.v) * t, 0.92);
    }
  } else {
    paintBrush(rec, uv.x, uv.y, 1);
  }
  state.lastPaint = { rec, u: uv.x, v: uv.y };
}

function resetPaints(id) {
  const c = state.characters[id || state.activeId];
  if (!c) return;
  for (const rec of c.records.values()) {
    if (!rec.texture) continue;
    rec.material.map = rec.originalMap || null;
    if (rec.material.color && rec.originalColor) rec.material.color.copy(rec.originalColor);
    rec.material.needsUpdate = true;
    rec.texture.dispose();
    rec.texture = null;
    rec.canvas = null;
    rec.ctx = null;
  }
  state.lastPaint = null;
}

function syncPaintUi() {
  if (els.colorInput) els.colorInput.value = state.paintColor;
  if (els.brushInput) els.brushInput.value = String(state.brushSize);
  if (els.brushOutput) els.brushOutput.textContent = String(state.brushSize);
  if (els.brushPreview) {
    els.brushPreview.style.background = state.paintColor;
    const size = clamp(0.75 + state.brushSize / 66, 0.85, 1.9);
    els.brushPreview.style.width = size.toFixed(2) + 'rem';
    els.brushPreview.style.height = size.toFixed(2) + 'rem';
  }
  if (els.palette) {
    for (const swatch of els.palette.querySelectorAll('.palette-swatch')) {
      swatch.classList.toggle('selected', swatch.dataset.color.toLowerCase() === state.paintColor.toLowerCase());
    }
  }
}

function setPaintColor(color) {
  state.paintColor = color;
  syncPaintUi();
}

function buildPalette() {
  if (!els.palette) return;
  for (const color of PALETTE) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'palette-swatch';
    button.dataset.color = color;
    button.style.background = color;
    button.title = color;
    button.setAttribute('aria-label', '选择颜色 ' + color);
    button.addEventListener('click', () => setPaintColor(color));
    els.palette.appendChild(button);
  }
  syncPaintUi();
}

function updateOrbitCamera() {
  const camera = state.camera;
  if (!camera) return;
  const o = state.orbit;
  const cosPitch = Math.cos(o.pitch);
  camera.position.set(
    o.target.x + Math.sin(o.yaw) * cosPitch * o.dist,
    o.target.y + Math.sin(o.pitch) * o.dist,
    o.target.z + Math.cos(o.yaw) * cosPitch * o.dist
  );
  camera.lookAt(o.target);
}

function setupThumbnailTarget() {
  if (!state.thumbRT) {
    const rt = new THREE.WebGLRenderTarget(THUMB_SIZE, THUMB_SIZE, { depthBuffer: true, stencilBuffer: false });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    state.thumbRT = rt;
    state.thumbCamera = new THREE.PerspectiveCamera(32, 1, 0.05, 60);
  }
}

function renderThumbnail(id) {
  const c = state.characters[id];
  if (!c || !c.loaded) return;
  setupThumbnailTarget();
  const visibility = {};
  for (const key of Object.keys(state.characters)) {
    const ch = state.characters[key];
    if (ch.root) { visibility[key] = ch.root.visible; ch.root.visible = key === id; }
  }
  const stageVisible = state.stage ? state.stage.visible : true;
  if (state.stage) state.stage.visible = false;
  const oldTarget = state.renderer.getRenderTarget();
  try {
    if (c.mixer) c.mixer.setTime(0.5);
    const size = c.size;
    const portraitHeight = Math.max(0.45, size.y * 0.48);
    const fitDim = Math.max(portraitHeight, size.x * 0.82);
    const targetY = c.bbox.max.y - portraitHeight * 0.52;
    const target = new THREE.Vector3(c.center.x, targetY, c.center.z);
    const camera = state.thumbCamera;
    const fov = THREE.MathUtils.degToRad(camera.fov);
    const dist = (fitDim * 0.5) / Math.tan(fov * 0.5) * 1.15;
    const yaw = 0.22;
    const pitch = 0.035;
    camera.aspect = 1;
    camera.updateProjectionMatrix();
    camera.position.set(
      target.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      target.y + Math.sin(pitch) * dist,
      target.z + Math.cos(yaw) * Math.cos(pitch) * dist
    );
    camera.lookAt(target);
    const renderer = state.renderer;
    renderer.setRenderTarget(state.thumbRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(state.scene, camera);
    const pixels = new Uint8Array(THUMB_SIZE * THUMB_SIZE * 4);
    renderer.readRenderTargetPixels(state.thumbRT, 0, 0, THUMB_SIZE, THUMB_SIZE, pixels);
    renderer.setRenderTarget(oldTarget || null);
    const canvas = document.createElement('canvas');
    canvas.width = THUMB_SIZE;
    canvas.height = THUMB_SIZE;
    const ctx = canvas.getContext('2d');
    const imageData = ctx.createImageData(THUMB_SIZE, THUMB_SIZE);
    for (let y = 0; y < THUMB_SIZE; y++) {
      const srcRow = (THUMB_SIZE - 1 - y) * THUMB_SIZE * 4;
      imageData.data.set(pixels.subarray(srcRow, srcRow + THUMB_SIZE * 4), y * THUMB_SIZE * 4);
    }
    ctx.putImageData(imageData, 0, 0);
    const url = canvas.toDataURL('image/png');
    const avatar = els.avatars[id];
    if (avatar && avatar.img) {
      avatar.img.src = url;
      avatar.img.hidden = false;
      if (avatar.fallback) avatar.fallback.hidden = true;
    }
  } finally {
    if (state.stage) state.stage.visible = stageVisible;
    for (const key of Object.keys(state.characters)) {
      const ch = state.characters[key];
      if (ch.root && key in visibility) ch.root.visible = visibility[key];
    }
    state.renderer.setRenderTarget(oldTarget || null);
    state.renderer.setClearColor(0x000000, 0);
  }
}

function onPointerDown(event) {
  const c = state.characters[state.activeId];
  if (!c || !c.loaded) return;
  const canvas = state.renderer.domElement;
  if (event.button === 0 && state.customizing) {
    const pick = raycastCharacterAt(event.clientX, event.clientY);
    if (pick) {
      state.pointerMode = 'paint';
      state.pointerId = event.pointerId;
      state.lastPaint = null;
      try { canvas.setPointerCapture(event.pointerId); } catch {}
      paintFromHit(pick);
      event.preventDefault();
      return;
    }
  }
  if (event.button === 0 || event.button === 2) {
    if (event.button === 2 && event.preventDefault) event.preventDefault();
    startOrbit(event);
  }
}

function onPointerMove(event) {
  if (state.pointerMode == null || event.pointerId !== state.pointerId) return;
  if (state.pointerMode === 'orbit') {
    const dx = event.clientX - state.lastX;
    const dy = event.clientY - state.lastY;
    state.lastX = event.clientX;
    state.lastY = event.clientY;
    state.orbit.yaw -= dx * 0.006;
    state.orbit.pitch = clamp(state.orbit.pitch + dy * 0.0045, -0.05, 1.15);
    state.lastOrbitTime = performance.now();
    event.preventDefault();
    return;
  }
  if (state.pointerMode === 'paint') {
    const pick = raycastCharacterAt(event.clientX, event.clientY);
    if (pick) paintFromHit(pick);
    else state.lastPaint = null;
    event.preventDefault();
  }
}

function onPointerUp(event) {
  if (event.pointerId !== state.pointerId) return;
  state.pointerId = null;
  state.pointerMode = null;
  state.lastPaint = null;
  state.lastOrbitTime = performance.now();
  state.renderer.domElement.classList.remove('orbiting');
  try { state.renderer.domElement.releasePointerCapture(event.pointerId); } catch {}
}

function bindUi() {
  els.cards.forEach((card) => {
    card.addEventListener('click', () => selectCharacter(card.dataset.character));
    card.addEventListener('dblclick', (event) => {
      event.preventDefault();
      enterCustomize(card.dataset.character);
    });
  });
  els.exitCustom?.addEventListener('click', exitCustomize);
  els.resetPaint?.addEventListener('click', () => {
    resetPaints(state.activeId);
    showToast('已还原原始贴图');
  });
  els.colorInput?.addEventListener('input', () => setPaintColor(els.colorInput.value));
  els.brushInput?.addEventListener('input', () => {
    const value = Number(els.brushInput.value);
    if (Number.isFinite(value)) state.brushSize = clamp(value, 8, 80);
    syncPaintUi();
  });
  window.addEventListener('keydown', (event) => {
    if (event.code === 'Escape' && state.customizing) {
      event.preventDefault();
      exitCustomize();
    }
  });

  const canvas = state.renderer.domElement;
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('lostpointercapture', (event) => {
    if (event.pointerId === state.pointerId) onPointerUp(event);
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    state.orbit.dist = clamp(state.orbit.dist * (1 + Math.sign(event.deltaY) * 0.07), state.orbit.minDist, state.orbit.maxDist);
    state.lastOrbitTime = performance.now();
  }, { passive: false });
  window.addEventListener('resize', () => {
    if (!state.renderer || !state.camera) return;
    state.renderer.setSize(window.innerWidth, window.innerHeight, false);
    state.camera.aspect = Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight);
    state.camera.updateProjectionMatrix();
    const c = state.characters[state.activeId];
    if (c && c.loaded) {
      const oldYaw = state.orbit.yaw;
      const oldPitch = state.orbit.pitch;
      fitCamera(c);
      state.orbit.yaw = oldYaw;
      state.orbit.pitch = oldPitch;
    }
  });
  window.addEventListener('blur', () => {
    state.pointerMode = null;
    state.pointerId = null;
    state.lastPaint = null;
    state.renderer?.domElement.classList.remove('orbiting');
  });
}

let lastFrame = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  const c = state.characters[state.activeId];
  for (const key of Object.keys(state.characters)) {
    const ch = state.characters[key];
    if (ch.mixer && ch.loaded) ch.mixer.update(dt);
  }
  if (!state.customizing && c && c.loaded && state.pointerMode == null && now - state.lastOrbitTime > 2200) {
    state.orbit.yaw += dt * 0.11;
  }
  updateOrbitCamera();
  if (state.renderer && state.scene && state.camera) state.renderer.render(state.scene, state.camera);
}

async function init() {
  setupRenderer();
  setupScene();
  buildPalette();
  bindUi();
  applyActiveUi(false);
  requestAnimationFrame(animate);
  try {
    await loadCharacter('dania');
    applyActiveUi(true);
  } catch (error) {
    const c = state.characters.dania;
    c.error = error && error.message ? error.message : String(error);
    if (state.activeId === 'dania') showError('达妮娅加载失败：' + c.error);
  }
  try {
    await loadCharacter('robot');
    if (state.activeId === 'robot') applyActiveUi(true);
  } catch (error) {
    const c = state.characters.robot;
    c.error = error && error.message ? error.message : String(error);
    if (state.activeId === 'robot') showError('机器人加载失败：' + c.error);
  }
  state.initialized = true;
  window.__charactersReady = true;
}

window.__characters = {
  selectCharacter,
  enterCustomize,
  exitCustomize,
  resetPaint: () => resetPaints(state.activeId),
  paintAt(clientX, clientY) {
    if (!state.customizing) return false;
    const pick = raycastCharacterAt(clientX, clientY);
    if (!pick) return false;
    paintFromHit(pick);
    return true;
  },
  get activeId() { return state.activeId; },
  get customizing() { return state.customizing; },
  get loaded() { return state.characters[state.activeId]?.loaded || false; },
  getState() {
    const c = state.characters[state.activeId];
    return {
      activeId: state.activeId,
      customizing: state.customizing,
      loaded: !!c?.loaded,
      paintColor: state.paintColor,
      brushSize: state.brushSize,
      paintedMaterials: c ? Array.from(c.records.values()).filter((rec) => !!rec.texture).length : 0,
      canvasCount: c ? Array.from(c.records.values()).filter((rec) => !!rec.canvas).length : 0,
    };
  },
  getCharacterMeta(id) { return CHARACTERS[id] || null; },
};

init().catch((error) => {
  console.error(error);
  showError('角色预览初始化失败：' + (error && error.message ? error.message : String(error)));
});
