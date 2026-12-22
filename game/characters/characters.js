import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { saveCharacterPreset, loadCharacterPreset, getSelectedCharacter, setSelectedCharacter, characterOverlayKey } from './presetStore.js';

const CHARACTERS = {
  dania: {
    name: '达妮娅',
    sub: 'Dania · Tripo v4.1 HQ · 5 部位',
    fallback: 'D',
    url: new URL('../../tools/dania-tripo/export/DaniaTripo_Game_v4_1_HQ.glb', import.meta.url).href,
  },
  blonde: {
    name: '金发礼帽',
    sub: '通用基础骨骼 · 金发礼帽少女',
    fallback: '金',
    url: new URL('../assets/models/characters/blonde.glb', import.meta.url).href,
  },
  mint: {
    name: '薄荷发少女',
    sub: '通用基础骨骼 · 薄荷发红衣少女',
    fallback: '薄',
    url: new URL('../assets/models/characters/mint.glb', import.meta.url).href,
  },
  ram: {
    name: '羊角警员',
    sub: '通用基础骨骼 · 羊角警员',
    fallback: '羊',
    url: new URL('../assets/models/characters/ram.glb', import.meta.url).href,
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
const BRUSH_MIN = 6;
const BRUSH_MAX = 120;
const HISTORY_LIMIT = 24;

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
  toolBrush: document.getElementById('tool-brush'),
  toolEraser: document.getElementById('tool-eraser'),
  undoPaint: document.getElementById('undo-paint'),
  redoPaint: document.getElementById('redo-paint'),
  partReadout: document.getElementById('part-readout'),
  brushCursor: document.getElementById('brush-cursor'),
  stage: document.querySelector('.char-stage'),
  resetPaint: document.getElementById('reset-paint'),
  exitCustom: document.getElementById('exit-custom'),
  savePreset: document.getElementById('save-preset'),
  confirmCharacter: document.getElementById('confirm-character'),
  selectedCharacterNote: document.getElementById('selected-character-note'),
  avatars: {
    dania: { img: document.getElementById('avatar-dania'), fallback: document.getElementById('avatar-dania-fallback') },
    robot: { img: document.getElementById('avatar-robot'), fallback: document.getElementById('avatar-robot-fallback') },
    blonde: { img: document.getElementById('avatar-blonde'), fallback: document.getElementById('avatar-blonde-fallback') },
    mint: { img: document.getElementById('avatar-mint'), fallback: document.getElementById('avatar-mint-fallback') },
    ram: { img: document.getElementById('avatar-ram'), fallback: document.getElementById('avatar-ram-fallback') },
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
  tool: 'brush',
  stroke: null,
  lastHoverAt: 0,
  lastHoverPick: null,
  animationPaused: false,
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
  presetDirty: false,
  savingPreset: false,
  restoringPreset: false,
  selectedCharacter: 'dania',
  initialized: false,
};

for (const id of Object.keys(CHARACTERS)) {
  state.characters[id] = {
    id,
    meta: CHARACTERS[id],
    loaded: false,
    loading: false,
    loadPromise: null,
    error: null,
    root: null,
    bbox: null,
    size: null,
    center: null,
    mixer: null,
    idle: null,
    records: new Map(),
    history: { undo: [], redo: [] },
    paintMaps: new Map(),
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

/* ---------- saved preset (overlays) and game-character selection ---------- */
function loadImageFromDataUrl(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法解码预设涂装图片'));
    img.src = dataUrl;
  });
}
function canvasHasVisiblePixels(canvas) {
  if (!canvas) return false;
  try {
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] !== 0) return true;
    }
  } catch (error) { return false; }
  return false;
}
function collectPresetOverlays(c) {
  const overlays = [];
  for (const rec of c.records.values()) {
    if (!rec.overlayCanvas || !canvasHasVisiblePixels(rec.overlayCanvas)) continue;
    overlays.push({
      key: characterOverlayKey(rec.meshName, rec.index),
      meshName: rec.meshName,
      materialIndex: rec.index,
      partLabel: rec.partLabel,
      partGroup: rec.partGroup,
      dataUrl: rec.overlayCanvas.toDataURL('image/png'),
    });
  }
  return overlays;
}
async function applyOverlayImageToRecord(rec, dataUrl) {
  const img = await loadImageFromDataUrl(dataUrl);
  ensurePaintSurface(rec);
  const ctx = rec.overlayCtx;
  ctx.save();
  ctx.clearRect(0, 0, rec.overlayCanvas.width, rec.overlayCanvas.height);
  ctx.drawImage(img, 0, 0, rec.overlayCanvas.width, rec.overlayCanvas.height);
  ctx.restore();
  updateCompositeRect(rec, { x: 0, y: 0, w: rec.overlayCanvas.width, h: rec.overlayCanvas.height });
}
async function applySavedPreset(id) {
  const c = state.characters[id];
  if (!c || !c.loaded) return false;
  const preset = await loadCharacterPreset(id);
  if (c.history) { c.history.undo.length = 0; c.history.redo.length = 0; }
  if (!preset || !Array.isArray(preset.overlays) || !preset.overlays.length) {
    if (state.activeId === id) syncHistoryUi();
    return false;
  }
  for (const overlay of preset.overlays) {
    const key = overlay.key || characterOverlayKey(overlay.meshName, overlay.materialIndex);
    const rec = Array.from(c.records.values()).find((r) => (r.key === key) || characterOverlayKey(r.meshName, r.index) === key);
    if (!rec || !overlay.dataUrl) continue;
    try { await applyOverlayImageToRecord(rec, overlay.dataUrl); }
    catch (error) { console.warn('[characters] saved overlay decode failed', key, error); }
  }
  state.presetDirty = false;
  if (state.activeId === id) syncHistoryUi();
  return true;
}
function refreshActionUi() {
  if (!els.savePreset || !els.confirmCharacter) return;
  els.savePreset.hidden = !state.customizing;
  els.confirmCharacter.hidden = state.customizing;
  els.savePreset.disabled = state.savingPreset || state.restoringPreset;
  els.confirmCharacter.disabled = state.customizing || state.restoringPreset || !(state.characters[state.activeId]?.loaded);
  els.savePreset.setAttribute('aria-busy', state.savingPreset ? 'true' : 'false');
  if (els.selectedCharacterNote) {
    const selectedName = (CHARACTERS[state.selectedCharacter] || CHARACTERS.dania).name;
    els.selectedCharacterNote.textContent = state.customizing
      ? (state.presetDirty ? '有未保存的修改 · 点击“保存”替换上一次保存的预设' : '修改后点击“保存”；退出未保存的修改会还原')
      : '当前进入游戏角色：' + selectedName;
  }
}
function refreshSelectedUi() {
  const id = state.selectedCharacter;
  for (const card of els.cards || []) {
    card.classList.toggle('is-game-character', card.dataset.character === id);
    card.setAttribute('aria-current', card.dataset.character === id ? 'true' : 'false');
  }
  refreshActionUi();
}
async function saveActivePreset() {
  if (!state.customizing) { showToast('请先双击角色进入编辑界面'); return false; }
  const c = state.characters[state.activeId];
  if (!c || !c.loaded || state.savingPreset || state.restoringPreset) return false;
  state.savingPreset = true;
  refreshActionUi();
  const overlays = collectPresetOverlays(c);
  const ok = await saveCharacterPreset(state.activeId, overlays);
  state.savingPreset = false;
  if (!ok) {
    showToast('保存失败：浏览器未允许保存预设，请稍后重试', 2600);
    refreshActionUi();
    return false;
  }
  state.presetDirty = false;
  try { renderThumbnail(state.activeId); } catch (error) { console.warn('[characters] thumbnail after save failed', error); }
  refreshActionUi();
  showToast('已保存 ' + c.meta.name + ' 预设（已替换上一次保存，游戏将读取最新涂装）', 2600);
  return true;
}
function confirmCharacterSelection() {
  if (state.customizing || state.restoringPreset || state.presetDirty) return false;
  const c = state.characters[state.activeId];
  if (!c || !c.loaded) { showToast('角色仍在加载，请稍候'); return false; }
  state.selectedCharacter = state.activeId;
  setSelectedCharacter(state.activeId);
  refreshSelectedUi();
  showToast('选择确定 · 进入游戏的控制角色：' + c.meta.name, 2200);
  return true;
}
function markPresetDirty() {
  if (!state.customizing) return;
  if (!state.presetDirty) {
    state.presetDirty = true;
    refreshActionUi();
  }
}

function inferPart(mesh) {
  const userData = mesh.userData || {};
  if (userData.paint_label || userData.paint_group) {
    return { group: userData.paint_group || mesh.name || 'part', label: userData.paint_label || mesh.name || '部件' };
  }
  const raw = (mesh.name || '').split('.')[0];
  const rules = [
    [/head/i, '头部'], [/torso/i, '躯干'], [/shoulder/i, '肩部'], [/upperarm/i, '上臂'], [/lowerarm/i, '前臂'],
    [/arm/i, '手臂'], [/hand/i, '手部'], [/lowerleg/i, '小腿'], [/leg/i, '腿部'], [/foot/i, '脚部'],
    [/hair/i, '头发'], [/face/i, '面部五官'], [/body/i, '身体'], [/cloth/i, '衣服'], [/weapon/i, '法杖'], [/staff/i, '法杖'],
  ];
  for (const [re, label] of rules) if (re.test(raw)) return { group: raw || 'part', label };
  return { group: raw || 'part', label: raw || '部件' };
}

function makePaintRecord(mesh, material, index, part) {
  return {
    mesh,
    index,
    key: mesh.uuid + ':' + index,
    partGroup: part.group,
    partLabel: part.label,
    meshName: mesh.name || '',
    materialName: material.name || '',
    material,
    originalMap: material.map || null,
    originalColor: material.color ? material.color.clone() : new THREE.Color(0xffffff),
    baseCanvas: null,
    baseCtx: null,
    overlayCanvas: null,
    overlayCtx: null,
    compositeCanvas: null,
    compositeCtx: null,
    canvas: null,
    ctx: null,
    texture: null,
    lastMapping: null,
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
    const part = inferPart(object);
    const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
    const cloned = sourceMaterials.map((src, index) => {
      const mat = src.clone();
      mat.side = THREE.DoubleSide;
      if (mat.map) mat.map.anisotropy = Math.min(8, state.renderer.capabilities.getMaxAnisotropy());
      mat.needsUpdate = true;
      records.set(object.uuid + ':' + index, makePaintRecord(object, mat, index, part));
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
  const c = state.characters[id];
  if (!meta || !c) throw new Error('未知角色：' + id);
  if (c.loaded) return true;
  if (c.loadPromise) return c.loadPromise;
  c.loading = true;
  c.error = null;
  c.loadPromise = (async () => {
    try {
      const gltf = await new Promise((resolve, reject) => {
        state.gltfLoader.load(meta.url, resolve, (event) => {
          if (id === state.activeId && event.total) {
            const pct = Math.round(clamp(event.loaded / event.total, 0, 1) * 100);
            if (els.loadingText) els.loadingText.textContent = '正在加载' + meta.name + '… ' + pct + '%';
          }
        }, (error) => reject(error));
      });
      setupCharacter(id, gltf);
      await applySavedPreset(id);
      try { renderThumbnail(id); } catch (error) { console.warn('[characters] thumbnail after preset failed', error); }
      if (state.activeId === id && !state.customizing) applyActiveUi(false);
      return true;
    } catch (error) {
      c.error = error && error.message ? error.message : String(error);
      if (state.activeId === id) showError(meta.name + ' 加载失败：' + c.error);
      throw error;
    } finally {
      c.loading = false;
      c.loadPromise = null;
    }
  })();
  return c.loadPromise;
}
async function ensureCharacterLoaded(id) {
  const c = state.characters[id];
  if (!c) return false;
  if (c.loaded) return true;
  try {
    await loadCharacter(id);
    return true;
  } catch (error) {
    return false;
  }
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
  if (!state.customizing) {
    hideBrushCursor();
    setPartReadout(null);
  }
  syncHistoryUi();
  refreshSelectedUi();
}

async function selectCharacter(id) {
  if (!CHARACTERS[id]) return;
  if (state.customizing || state.restoringPreset) return;
  state.activeId = id;
  applyActiveUi(true);
  if (!state.characters[id].loaded) await ensureCharacterLoaded(id);
}

function enterCustomize(id) {
  if (state.restoringPreset) {
    showToast('正在还原上次保存的预设，请稍候');
    return;
  }
  if (id) {
    state.activeId = id;
    applyActiveUi(false);
  }
  const c = state.characters[state.activeId];
  if (!c || !c.loaded) {
    showToast('模型仍在加载，请稍候再试');
    return;
  }
  state.presetDirty = false;
  state.customizing = true;
  state.tool = 'brush';
  state.stroke = null;
  state.lastPaint = null;
  els.listPanel.hidden = true;
  els.customPanel.hidden = false;
  app.classList.add('is-painting');
  els.topHint.textContent = '左键上色/擦除 · 右键拖动旋转视角 · 右下角保存预设';
  c.root.visible = true;
  fitCamera(c);
  state.orbit.yaw = 0;
  state.orbit.pitch = 0.06;
  state.lastOrbitTime = performance.now();
  setPartReadout(null);
  hideBrushCursor();
  syncPaintUi();
  syncHistoryUi();
  applyToolHints();
  refreshActionUi();
}

async function exitCustomize() {
  if (!state.customizing) return;
  finishStroke();
  const id = state.activeId;
  const dirty = state.presetDirty;
  state.customizing = false;
  state.pointerMode = null;
  state.pointerId = null;
  state.lastPaint = null;
  hideBrushCursor();
  setPartReadout(null);
  app.classList.remove('is-painting');
  els.listPanel.hidden = false;
  els.customPanel.hidden = true;
  els.topHint.textContent = '单击头像选择角色 · 双击头像进入角色界面 · 保存预设后选择确定';
  els.stageHint.textContent = '拖动旋转视角 · 滚轮缩放';
  state.renderer?.domElement.classList.remove('orbiting');
  state.restoringPreset = dirty;
  applyActiveUi(false);
  if (dirty) {
    resetPaints(id);
    await applySavedPreset(id);
    state.restoringPreset = false;
    state.presetDirty = false;
    try { renderThumbnail(id); } catch (error) { console.warn('[characters] restore thumbnail failed', error); }
    applyActiveUi(false);
    showToast('未保存的修改已还原 · 仅保留已保存的预设', 2200);
  } else {
    refreshActionUi();
  }
}
function startOrbit(event) {
  state.pointerMode = 'orbit';
  state.pointerId = event.pointerId;
  state.lastX = event.clientX;
  state.lastY = event.clientY;
  state.lastOrbitTime = performance.now();
  state.renderer.domElement.classList.add('orbiting');
  hideBrushCursor();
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

function makeCanvas(size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function ensurePaintSurface(rec) {
  if (rec.texture) return;
  const size = PAINT_SIZE;
  const baseCanvas = makeCanvas(size);
  const baseCtx = baseCanvas.getContext('2d');
  let drewMap = false;
  if (rec.originalMap && rec.originalMap.image) {
    try {
      baseCtx.drawImage(rec.originalMap.image, 0, 0, size, size);
      drewMap = true;
    } catch {
      drewMap = false;
    }
  }
  if (!drewMap) {
    baseCtx.fillStyle = '#' + rec.originalColor.getHexString();
    baseCtx.fillRect(0, 0, size, size);
  } else if (!isWhite(rec.originalColor)) {
    baseCtx.save();
    baseCtx.globalCompositeOperation = 'multiply';
    baseCtx.fillStyle = '#' + rec.originalColor.getHexString();
    baseCtx.fillRect(0, 0, size, size);
    baseCtx.restore();
  }
  const overlayCanvas = makeCanvas(size);
  const overlayCtx = overlayCanvas.getContext('2d');
  const compositeCanvas = makeCanvas(size);
  const compositeCtx = compositeCanvas.getContext('2d');
  compositeCtx.drawImage(baseCanvas, 0, 0);
  const texture = new THREE.CanvasTexture(compositeCanvas);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(4, state.renderer.capabilities.getMaxAnisotropy());
  rec.material.map = texture;
  if (rec.material.color) rec.material.color.set(0xffffff);
  rec.material.needsUpdate = true;
  rec.baseCanvas = baseCanvas;
  rec.baseCtx = baseCtx;
  rec.overlayCanvas = overlayCanvas;
  rec.overlayCtx = overlayCtx;
  rec.compositeCanvas = compositeCanvas;
  rec.compositeCtx = compositeCtx;
  rec.canvas = compositeCanvas;
  rec.ctx = compositeCtx;
  rec.texture = texture;
  rec.lastMapping = null;
}

function updateCompositeRect(rec, rect) {
  if (!rec.texture || !rec.compositeCtx) return;
  const W = rec.compositeCanvas.width;
  const H = rec.compositeCanvas.height;
  const x = Math.max(0, Math.floor(rect.x));
  const y = Math.max(0, Math.floor(rect.y));
  const w = Math.min(W - x, Math.ceil(rect.w));
  const h = Math.min(H - y, Math.ceil(rect.h));
  if (w <= 0 || h <= 0) return;
  const ctx = rec.compositeCtx;
  ctx.clearRect(x, y, w, h);
  ctx.drawImage(rec.baseCanvas, x, y, w, h, x, y, w, h);
  ctx.drawImage(rec.overlayCanvas, x, y, w, h, x, y, w, h);
  rec.texture.needsUpdate = true;
}

function unionRectPx(a, b) {
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x + a.w, b.x + b.w);
  const y1 = Math.max(a.y + a.h, b.y + b.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function clampRectPx(rect, width, height) {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(width, Math.ceil(rect.x + rect.w));
  const y1 = Math.min(height, Math.ceil(rect.y + rect.h));
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function getBrushMap(pick) {
  const rec = pick.rec;
  const mesh = rec.mesh;
  const geometry = mesh.geometry;
  const uvAttr = geometry && geometry.attributes ? geometry.attributes.uv : null;
  const face = pick.hit && pick.hit.face;
  const canvasRect = state.renderer.domElement.getBoundingClientRect();
  const fallback = () => {
    if (rec.lastMapping) return rec.lastMapping;
    const scale = PAINT_SIZE / Math.max(1, Math.min(canvasRect.width, canvasRect.height));
    return { a: scale, b: 0, c: 0, d: scale };
  };
  if (!uvAttr || !face || !mesh.getVertexPosition) return fallback();
  try {
    const ids = [face.a, face.b, face.c];
    const screen = [];
    const uvs = [];
    const v = new THREE.Vector3();
    for (const id of ids) {
      mesh.getVertexPosition(id, v);
      v.applyMatrix4(mesh.matrixWorld).project(state.camera);
      screen.push({ x: v.x * canvasRect.width / 2, y: -v.y * canvasRect.height / 2 });
      uvs.push({ x: uvAttr.getX(id), y: uvAttr.getY(id) });
    }
    const du1 = uvs[1].x - uvs[0].x;
    const dv1 = uvs[1].y - uvs[0].y;
    const du2 = uvs[2].x - uvs[0].x;
    const dv2 = uvs[2].y - uvs[0].y;
    const e1x = screen[1].x - screen[0].x;
    const e1y = screen[1].y - screen[0].y;
    const e2x = screen[2].x - screen[0].x;
    const e2y = screen[2].y - screen[0].y;
    const detE = e1x * e2y - e2x * e1y;
    if (!Number.isFinite(detE) || Math.abs(detE) < 0.02) return fallback();
    const invE00 = e2y / detE;
    const invE01 = -e2x / detE;
    const invE10 = -e1y / detE;
    const invE11 = e1x / detE;
    const m00 = du1 * invE00 + du2 * invE10;
    const m01 = du1 * invE01 + du2 * invE11;
    const m10 = dv1 * invE00 + dv2 * invE10;
    const m11 = dv1 * invE01 + dv2 * invE11;
    const map = { a: PAINT_SIZE * m00, b: PAINT_SIZE * m10, c: PAINT_SIZE * m01, d: PAINT_SIZE * m11 };
    const sx = Math.hypot(map.a, map.c);
    const sy = Math.hypot(map.b, map.d);
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || sx < 0.01 || sy < 0.01 || sx > 200 || sy > 200) return fallback();
    rec.lastMapping = map;
    return map;
  } catch (error) {
    return fallback();
  }
}

function getStrokeTouch(rec) {
  if (!state.stroke) state.stroke = { touches: new Map() };
  let touch = state.stroke.touches.get(rec);
  if (!touch) {
    touch = { rec, rect: null, before: null };
    state.stroke.touches.set(rec, touch);
  }
  return touch;
}

function expandTouchBefore(touch, rect) {
  const overlayCtx = touch.rec.overlayCtx;
  if (!overlayCtx) return rect;
  let union = rect;
  if (touch.rect) union = unionRectPx(touch.rect, rect);
  if (touch.rect && touch.rect.x === union.x && touch.rect.y === union.y && touch.rect.w === union.w && touch.rect.h === union.h) return union;
  const next = new ImageData(union.w, union.h);
  try {
    next.data.set(overlayCtx.getImageData(union.x, union.y, union.w, union.h).data);
  } catch (error) {
    return union;
  }
  if (touch.before && touch.rect) {
    const prev = touch.before;
    const dx = touch.rect.x - union.x;
    const dy = touch.rect.y - union.y;
    const rowBytes = touch.rect.w * 4;
    for (let row = 0; row < touch.rect.h; row++) {
      const srcStart = row * rowBytes;
      const dstStart = ((dy + row) * union.w + dx) * 4;
      next.data.set(prev.data.subarray(srcStart, srcStart + rowBytes), dstStart);
    }
  }
  touch.rect = union;
  touch.before = next;
  return union;
}

function stampBrush(rec, uv, map) {
  if (!rec.overlayCtx || !rec.overlayCanvas) return;
  const W = rec.overlayCanvas.width;
  const H = rec.overlayCanvas.height;
  const cx = clamp01(uv.x) * W;
  const cy = clamp01(uv.y) * H;
  const R = Math.max(1, state.brushSize * 0.5);
  const ex = Math.hypot(map.a, map.c) * R;
  const ey = Math.hypot(map.b, map.d) * R;
  if (!Number.isFinite(ex) || !Number.isFinite(ey) || ex <= 0 || ey <= 0) return;
  const rect = clampRectPx({ x: cx - ex - 2, y: cy - ey - 2, w: ex * 2 + 4, h: ey * 2 + 4 }, W, H);
  if (!rect) return;
  const touch = getStrokeTouch(rec);
  expandTouchBefore(touch, rect);
  const ctx = rec.overlayCtx;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.transform(map.a, map.b, map.c, map.d, 0, 0);
  if (state.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    const erase = ctx.createRadialGradient(0, 0, R * 0.55, 0, 0, R);
    erase.addColorStop(0, 'rgba(0,0,0,1)');
    erase.addColorStop(0.74, 'rgba(0,0,0,0.93)');
    erase.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = erase;
  } else {
    ctx.globalCompositeOperation = 'source-over';
    const rgb = hexToRgb(state.paintColor);
    const color = rgb.r + ',' + rgb.g + ',' + rgb.b;
    const brush = ctx.createRadialGradient(0, 0, R * 0.55, 0, 0, R);
    brush.addColorStop(0, 'rgba(' + color + ',1)');
    brush.addColorStop(0.74, 'rgba(' + color + ',0.93)');
    brush.addColorStop(1, 'rgba(' + color + ',0)');
    ctx.fillStyle = brush;
  }
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  updateCompositeRect(rec, rect);
}

function beginStroke() {
  state.stroke = { touches: new Map() };
  state.lastPaint = null;
}

function paintFromHit(pick, clientX, clientY) {
  if (!pick || !pick.rec || !pick.hit || !pick.hit.uv) return false;
  const rec = pick.rec;
  if (state.tool === 'eraser' && !rec.overlayCanvas) {
    setPartReadout(rec);
    return false;
  }
  ensurePaintSurface(rec);
  const uv = pick.hit.uv;
  const map = getBrushMap(pick);
  const radius = Math.max(1, state.brushSize * 0.5);
  const last = state.lastPaint;
  if (last && last.rec === rec) {
    const distance = Math.hypot(clientX - last.x, clientY - last.y);
    const steps = Math.max(1, Math.min(180, Math.ceil(distance / Math.max(1.25, radius * 0.35))));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      stampBrush(rec, { x: last.u + (uv.x - last.u) * t, y: last.v + (uv.y - last.v) * t }, map);
    }
  } else {
    stampBrush(rec, uv, map);
  }
  state.lastPaint = { rec, u: uv.x, v: uv.y, x: clientX, y: clientY };
  setPartReadout(rec);
  return true;
}

function finishStroke() {
  const stroke = state.stroke;
  state.stroke = null;
  if (!stroke) return;
  const c = state.characters[state.activeId];
  if (!c || !c.history) return;
  const changes = [];
  for (const [rec, touch] of stroke.touches) {
    if (!touch.rect || !rec.overlayCtx) continue;
    let after;
    try {
      after = rec.overlayCtx.getImageData(touch.rect.x, touch.rect.y, touch.rect.w, touch.rect.h).data;
    } catch (error) {
      continue;
    }
    const beforeData = touch.before ? touch.before.data : null;
    if (!beforeData) continue;
    let changed = false;
    for (let i = 0; i < after.length; i += 4) {
      if (after[i] !== beforeData[i] || after[i + 1] !== beforeData[i + 1] || after[i + 2] !== beforeData[i + 2] || after[i + 3] !== beforeData[i + 3]) {
        changed = true;
        break;
      }
    }
    if (!changed) continue;
    changes.push({
      rec,
      x: touch.rect.x,
      y: touch.rect.y,
      w: touch.rect.w,
      h: touch.rect.h,
      before: beforeData,
      after,
    });
  }
  if (!changes.length) {
    syncHistoryUi();
    return;
  }
  c.history.undo.push(changes);
  if (c.history.undo.length > HISTORY_LIMIT) c.history.undo.shift();
  c.history.redo.length = 0;
  syncHistoryUi();
  markPresetDirty();
}

function applyHistoryPatch(rec, rect, bytes) {
  if (!rec.overlayCtx) return;
  try {
    rec.overlayCtx.putImageData(new ImageData(new Uint8ClampedArray(bytes), rect.w, rect.h), rect.x, rect.y);
    updateCompositeRect(rec, rect);
  } catch (error) {}
}

function undoPaint() {
  const c = state.characters[state.activeId];
  if (!c || !c.history || !c.history.undo.length) return false;
  const action = c.history.undo.pop();
  for (const change of action) applyHistoryPatch(change.rec, change, change.before);
  c.history.redo.push(action);
  state.lastPaint = null;
  syncHistoryUi();
  markPresetDirty();
  return true;
}

function redoPaint() {
  const c = state.characters[state.activeId];
  if (!c || !c.history || !c.history.redo.length) return false;
  const action = c.history.redo.pop();
  for (const change of action) applyHistoryPatch(change.rec, change, change.after);
  c.history.undo.push(action);
  state.lastPaint = null;
  syncHistoryUi();
  markPresetDirty();
  return true;
}

function syncHistoryUi() {
  const c = state.characters[state.activeId];
  const undoCount = c && c.history ? c.history.undo.length : 0;
  const redoCount = c && c.history ? c.history.redo.length : 0;
  if (els.undoPaint) {
    els.undoPaint.disabled = undoCount === 0;
    els.undoPaint.title = '撤回 (Ctrl+Z)' + (undoCount ? ' · ' + undoCount + ' 步' : '');
  }
  if (els.redoPaint) {
    els.redoPaint.disabled = redoCount === 0;
    els.redoPaint.title = '恢复 (Ctrl+Y)' + (redoCount ? ' · ' + redoCount + ' 步' : '');
  }
}

function resetPaints(id) {
  const c = state.characters[id || state.activeId];
  if (!c) return;
  state.stroke = null;
  state.lastPaint = null;
  if (c.history) {
    c.history.undo.length = 0;
    c.history.redo.length = 0;
  }
  for (const rec of c.records.values()) {
    rec.lastMapping = null;
    if (!rec.texture) continue;
    rec.material.map = rec.originalMap || null;
    if (rec.material.color && rec.originalColor) rec.material.color.copy(rec.originalColor);
    rec.material.needsUpdate = true;
    rec.texture.dispose();
    rec.texture = null;
    rec.canvas = null;
    rec.ctx = null;
    rec.baseCanvas = null;
    rec.baseCtx = null;
    rec.overlayCanvas = null;
    rec.overlayCtx = null;
    rec.compositeCanvas = null;
    rec.compositeCtx = null;
  }
  syncPaintUi();
  syncHistoryUi();
}

function setPartReadout(rec) {
  if (els.partReadout) els.partReadout.textContent = rec ? (rec.partLabel || rec.meshName || '部件') : '—';
  if (els.brushCursor) els.brushCursor.classList.toggle('is-over-part', !!rec);
}

function hideBrushCursor() {
  if (els.brushCursor) els.brushCursor.hidden = true;
}

function updateBrushCursor(event) {
  if (!els.brushCursor || !els.stage) return;
  if (!state.customizing || !event || event.pointerType === 'touch') {
    hideBrushCursor();
    return;
  }
  if (state.pointerMode === 'orbit') {
    hideBrushCursor();
    return;
  }
  const rect = els.stage.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  if (x < 0 || y < 0 || x > rect.width || y > rect.height) {
    hideBrushCursor();
    return;
  }
  els.brushCursor.hidden = false;
  els.brushCursor.style.left = x.toFixed(1) + 'px';
  els.brushCursor.style.top = y.toFixed(1) + 'px';
  els.brushCursor.style.width = state.brushSize + 'px';
  els.brushCursor.style.height = state.brushSize + 'px';
  els.brushCursor.classList.toggle('eraser', state.tool === 'eraser');
}

function applyToolHints() {
  if (!state.customizing) return;
  els.stageHint.textContent = state.tool === 'eraser'
    ? '橡皮擦只擦除圆心所在部位的涂色 · 右键拖动旋转视角'
    : '圆圈 = 笔刷粗细；只上色到圆心所在部位 · 右键拖动旋转视角';
}

function syncPaintUi() {
  if (els.colorInput) els.colorInput.value = state.paintColor;
  if (els.brushInput) {
    els.brushInput.min = String(BRUSH_MIN);
    els.brushInput.max = String(BRUSH_MAX);
    els.brushInput.value = String(state.brushSize);
  }
  if (els.brushOutput) els.brushOutput.textContent = state.brushSize + ' px';
  if (els.brushPreview) {
    els.brushPreview.style.background = state.paintColor;
    els.brushPreview.style.opacity = state.tool === 'eraser' ? '0.35' : '1';
  }
  if (els.brushCursor) {
    els.brushCursor.style.width = state.brushSize + 'px';
    els.brushCursor.style.height = state.brushSize + 'px';
    els.brushCursor.classList.toggle('eraser', state.tool === 'eraser');
  }
  if (els.toolBrush) {
    const active = state.tool === 'brush';
    els.toolBrush.classList.toggle('is-active', active);
    els.toolBrush.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
  if (els.toolEraser) {
    const active = state.tool === 'eraser';
    els.toolEraser.classList.toggle('is-active', active);
    els.toolEraser.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
  if (els.palette) {
    for (const swatch of els.palette.querySelectorAll('.palette-swatch')) {
      swatch.classList.toggle('selected', swatch.dataset.color.toLowerCase() === state.paintColor.toLowerCase());
    }
  }
  syncHistoryUi();
}

function setTool(tool) {
  state.tool = tool === 'eraser' ? 'eraser' : 'brush';
  state.lastPaint = null;
  syncPaintUi();
  applyToolHints();
}

function setBrushSize(value) {
  const next = Number(value);
  if (!Number.isFinite(next)) return;
  state.brushSize = clamp(next, BRUSH_MIN, BRUSH_MAX);
  syncPaintUi();
}

function updateHoverPick(event, force) {
  if (!state.customizing || !event || event.pointerType === 'touch' || state.pointerMode === 'orbit') return null;
  const now = performance.now();
  if (!force && now - state.lastHoverAt < 70) return state.lastHoverPick;
  state.lastHoverAt = now;
  const pick = raycastCharacterAt(event.clientX, event.clientY);
  state.lastHoverPick = pick;
  setPartReadout(pick ? pick.rec : null);
  return pick;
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

function isOverStage(clientX, clientY) {
  if (!els.stage) return false;
  const rect = els.stage.getBoundingClientRect();
  return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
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
      beginStroke();
      try { canvas.setPointerCapture(event.pointerId); } catch {}
      paintFromHit(pick, event.clientX, event.clientY);
      updateBrushCursor(event);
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
  if (state.customizing) updateBrushCursor(event);
  if (state.pointerId == null) {
    if (state.customizing) updateHoverPick(event, false);
    return;
  }
  if (event.pointerId !== state.pointerId) return;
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
    if (!isOverStage(event.clientX, event.clientY)) {
      state.lastPaint = null;
      setPartReadout(null);
      event.preventDefault();
      return;
    }
    const pick = raycastCharacterAt(event.clientX, event.clientY);
    if (pick) paintFromHit(pick, event.clientX, event.clientY);
    else {
      state.lastPaint = null;
      setPartReadout(null);
    }
    event.preventDefault();
  }
}

function onPointerUp(event) {
  if (state.pointerId == null || event.pointerId !== state.pointerId) return;
  const mode = state.pointerMode;
  if (mode === 'paint') finishStroke();
  state.pointerId = null;
  state.pointerMode = null;
  state.lastPaint = null;
  state.lastOrbitTime = performance.now();
  state.renderer.domElement.classList.remove('orbiting');
  try { state.renderer.domElement.releasePointerCapture(event.pointerId); } catch {}
  if (state.customizing) {
    updateBrushCursor(event);
    updateHoverPick(event, true);
  } else {
    hideBrushCursor();
  }
}

function onPointerLeave(event) {
  hideBrushCursor();
  if (state.pointerMode !== 'paint') {
    setPartReadout(null);
    state.lastHoverPick = null;
  }
}

function bindUi() {
  els.cards.forEach((card) => {
    card.addEventListener('click', () => selectCharacter(card.dataset.character));
    card.addEventListener('dblclick', async (event) => {
      event.preventDefault();
      const id = card.dataset.character;
      if (!state.characters[id] || !state.characters[id].loaded) {
        showToast('正在加载' + (CHARACTERS[id]?.name || '角色') + '…', 1500);
        if (!(await ensureCharacterLoaded(id))) return;
      }
      enterCustomize(id);
    });
  });
  els.exitCustom?.addEventListener('click', exitCustomize);
  els.resetPaint?.addEventListener('click', () => {
    resetPaints(state.activeId);
    markPresetDirty();
    showToast('已恢复原预设；点击“保存”后覆盖已保存的角色预设', 2200);
  });
  els.savePreset?.addEventListener('click', saveActivePreset);
  els.confirmCharacter?.addEventListener('click', confirmCharacterSelection);
  els.colorInput?.addEventListener('input', () => setPaintColor(els.colorInput.value));
  els.toolBrush?.addEventListener('click', () => setTool('brush'));
  els.toolEraser?.addEventListener('click', () => setTool('eraser'));
  els.undoPaint?.addEventListener('click', () => { undoPaint(); });
  els.redoPaint?.addEventListener('click', () => { redoPaint(); });
  els.brushInput?.addEventListener('input', () => setBrushSize(els.brushInput.value));
  window.addEventListener('keydown', (event) => {
    if (event.code === 'Escape' && state.customizing) {
      event.preventDefault();
      exitCustomize();
      return;
    }
    if (!state.customizing) return;
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyS') {
      event.preventDefault();
      saveActivePreset();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyZ') {
      event.preventDefault();
      if (event.shiftKey) redoPaint(); else undoPaint();
    } else if ((event.ctrlKey || event.metaKey) && event.code === 'KeyY') {
      event.preventDefault();
      redoPaint();
    }
  });

  const canvas = state.renderer.domElement;
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('pointerenter', (event) => {
    if (!state.customizing) return;
    updateBrushCursor(event);
    updateHoverPick(event, true);
  });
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
    finishStroke();
    state.pointerMode = null;
    state.pointerId = null;
    state.lastPaint = null;
    hideBrushCursor();
    state.renderer?.domElement.classList.remove('orbiting');
    applyToolHints();
  });
}

let lastFrame = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  const c = state.characters[state.activeId];
  if (!state.animationPaused) {
    for (const key of Object.keys(state.characters)) {
      const ch = state.characters[key];
      if (ch.mixer && ch.loaded) ch.mixer.update(dt);
    }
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
  state.selectedCharacter = getSelectedCharacter();
  refreshSelectedUi();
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
  const selectedId = state.selectedCharacter;
  if (selectedId && state.characters[selectedId] && !state.characters[selectedId].loaded) {
    ensureCharacterLoaded(selectedId).catch(() => {});
  }
  state.initialized = true;
  window.__charactersReady = true;
}

window.__characters = {
  selectCharacter,
  enterCustomize,
  exitCustomize,
  savePreset: saveActivePreset,
  confirmCharacter: confirmCharacterSelection,
  getSelectedCharacter() { return state.selectedCharacter; },
  getCharactersState() { return Object.fromEntries(Object.entries(state.characters).map(([id, c]) => [id, { loaded: !!c.loaded, loading: !!c.loading, error: c.error || null, name: c.meta ? c.meta.name : id }])); },
  async ensureCharacterLoaded(id) { return ensureCharacterLoaded(id); },
  async savedPresetInfo(id = state.activeId) {
    const preset = await loadCharacterPreset(id);
    return preset ? { id: preset.id, savedAt: preset.savedAt, overlays: preset.overlays.map((o) => ({ key: o.key, meshName: o.meshName, materialIndex: o.materialIndex, partLabel: o.partLabel, bytes: o.dataUrl.length })) } : null;
  },
  resetPaint: () => resetPaints(state.activeId),
  setPaused(paused) { state.animationPaused = !!paused; return state.animationPaused; },
  setTool,
  setBrushSize,
  undo: undoPaint,
  redo: redoPaint,
  paintAt(clientX, clientY) {
    if (!state.customizing) return false;
    const pick = raycastCharacterAt(clientX, clientY);
    if (!pick) return false;
    beginStroke();
    paintFromHit(pick, clientX, clientY);
    finishStroke();
    return true;
  },
  pickAt(clientX, clientY) {
    const pick = raycastCharacterAt(clientX, clientY);
    if (!pick || !pick.rec) return null;
    const rec = pick.rec;
    return {
      partLabel: rec.partLabel,
      partGroup: rec.partGroup,
      meshName: rec.meshName,
      materialName: rec.materialName,
      materialIndex: rec.index,
      uv: pick.hit && pick.hit.uv ? [pick.hit.uv.x, pick.hit.uv.y] : null,
    };
  },
  records() {
    const c = state.characters[state.activeId];
    if (!c) return [];
    return Array.from(c.records.values()).map((rec) => ({
      key: rec.key,
      partLabel: rec.partLabel,
      partGroup: rec.partGroup,
      meshName: rec.meshName,
      materialName: rec.materialName,
      materialIndex: rec.index,
      hasTexture: !!rec.texture,
      hasOverlay: !!rec.overlayCanvas,
    }));
  },
  sampleAt(clientX, clientY) {
    const pick = raycastCharacterAt(clientX, clientY);
    if (!pick || !pick.rec || !pick.hit || !pick.hit.uv) return null;
    const rec = pick.rec;
    const px = clamp(Math.floor(pick.hit.uv.x * PAINT_SIZE), 0, PAINT_SIZE - 1);
    const py = clamp(Math.floor(pick.hit.uv.y * PAINT_SIZE), 0, PAINT_SIZE - 1);
    const overlay = rec.overlayCtx ? Array.from(rec.overlayCtx.getImageData(px, py, 1, 1).data) : [0, 0, 0, 0];
    const composite = rec.compositeCtx ? Array.from(rec.compositeCtx.getImageData(px, py, 1, 1).data) : null;
    return {
      partLabel: rec.partLabel,
      partGroup: rec.partGroup,
      meshName: rec.meshName,
      materialName: rec.materialName,
      uv: [pick.hit.uv.x, pick.hit.uv.y],
      overlay,
      composite,
    };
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
      tool: state.tool,
      animationPaused: state.animationPaused,
      undoDepth: c && c.history ? c.history.undo.length : 0,
      redoDepth: c && c.history ? c.history.redo.length : 0,
      paintedMaterials: c ? Array.from(c.records.values()).filter((rec) => !!rec.texture).length : 0,
      canvasCount: c ? Array.from(c.records.values()).filter((rec) => !!rec.canvas).length : 0,
      partReadout: els.partReadout ? els.partReadout.textContent : null,
      cursorHidden: els.brushCursor ? els.brushCursor.hidden : null,
      cursorSize: els.brushCursor ? els.brushCursor.style.width : null,
      presetDirty: state.presetDirty,
      savingPreset: state.savingPreset,
      restoringPreset: state.restoringPreset,
      selectedCharacter: state.selectedCharacter,
    };
  },
  getCharacterMeta(id) { return CHARACTERS[id] || null; },
};

init().catch((error) => {
  console.error(error);
  showError('角色预览初始化失败：' + (error && error.message ? error.message : String(error)));
});
