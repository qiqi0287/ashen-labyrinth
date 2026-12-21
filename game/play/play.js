import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { setupEnvironment, updateEnvironment } from './environment.js';

/* 灰幕回廊 · 余烬试炼
 * 浏览器端 WebGL 小游戏：Dania LOD3 角色 + DaniaMaze_v2 迷宫。
 * 所有三维渲染（阴影、蒙皮、粒子等）都在运行游戏的这台主机上计算，不依赖服务器渲染。
 */

const MAZE_GLB_URL = new URL('../../tools/dania-maze/DaniaMaze_v2.glb', import.meta.url).href;
const LAYOUT_URL = new URL('../../tools/dania-maze/data/maze_layout_v2.json', import.meta.url).href;
const HERO_GLB_URL = new URL('../../tools/dania-tripo/export/DaniaTripo_Game_v3_LOD3.glb', import.meta.url).href;

// v3 gameplay world: the authored v2 maze is scaled 2x on X/Z and 1.4x on Y in-game.
// Corridors therefore keep a 5.5m clear width (2x of v2), walls become ~5m high,
// and every prop/landmark becomes proportionally larger. Player and character keep real scale.
const CELL_M = 6;
const MAZE_SCALE_XZ = 2;
const MAZE_SCALE_Y = 1.4;
const GRID_COLS = 32;
const GRID_ROWS = 32;
const MAZE_M = CELL_M * GRID_COLS;
const WALL_HALF = 0.5;
const PLAYER_RADIUS = 0.32;
const WALK_SPEED = 2.6;
const RUN_SPEED = 5.0;
const TIME_LIMIT = 300;               // seconds: enlarged map 2x line scale -> 5-minute window
const SHARD_SCORE = 100;
const DOOR_SCORE = 20;
const EXTRACTION_SCORE = 500;
const TIME_BONUS_PER_SECOND = 5;
const SHARD_PICK_RANGE = 3.4;
const SPAWN_CELL = [3, 3];
const SPAWN_B = [18, 18];
const SHARD_DEFS = [
  { cell: [11, 10], name: '匠坊院', detail: '打开匠坊院的铁门，在露天锻炉旁找到第一枚核心。' },
  { cell: [16, 7], name: '南侧回廊', detail: '穿过匠坊院东拱门，沿南侧回廊继续寻找。' },
  { cell: [16, 3], name: '撤离门前', detail: '回廊尽头还有最后一枚核心，取回后前往撤离门。' },
];
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const SUN_OFFSET = new THREE.Vector3(-30, 52, 24);
const FIRST_PERSON_EYE = 1.62;
const SETTINGS_KEY = 'ashen.settings';
const DEFAULT_SETTINGS = { defaultView: 'third', sensitivity: 1, quality: 'auto' };
function readSettings() {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }; }
  catch { return { ...DEFAULT_SETTINGS }; }
}
const settings = readSettings();
const ITEMS = {
  white_eye: {
    name: '白眼',
    description: '异色的瞳片，似乎能看穿灰幕的缝隙。暂无使用效果。',
    icon: '<svg class="slot-icon-eye" viewBox="0 0 64 44" aria-hidden="true"><path d="M3 22C13 6 51 6 61 22 51 38 13 38 3 22Z" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="32" cy="22" r="9" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="32" cy="22" r="3.6" fill="currentColor"/></svg>',
  },
};
const CHEST_LOOT = [{ id: 'white_eye', weight: 1, qty: 1 }];
const CHEST_INTERACT_RANGE = 2.7;
const CHEST_GLOW_SECONDS = 2.2;
const CHEST_DEFS = [
  { id: 'chest_bell', name: '钟楼院宝箱', zone: 'bell_court', pos_m: [21.0, 67.4] },
  { id: 'chest_workshop', name: '匠坊院宝箱', zone: 'workshop_court', pos_m: [35.8, 29.2] },
  { id: 'chest_quench', name: '淬火井院宝箱', zone: 'quench_court', pos_m: [76.4, 58.8] },
  { id: 'chest_muster', name: '堆场院宝箱', zone: 'muster_yard', pos_m: [71.0, 18.0] },
  { id: 'chest_high', name: '高台宝箱', zone: 'muster_yard', pos_m: [68.6, 18.45], elevated: true },
];
const PLATFORM_CONFIG = {
  center_m: [68.6, 18.45],
  size: 3.2,
  height: 2.2,
  stairs: { run: 2.64, width: 1.5, steps: 11 },
};

const $ = (id) => document.getElementById(id);
const ui = {
  stage: $('stage'), loader: $('loader'), loaderProgress: $('loader-progress'), loaderFill: $('loader-progress-fill'),
  loaderDetail: $('loader-detail'), loaderError: $('loader-error'), hud: $('hud'), objectiveTitle: $('objective-title'),
  objectiveDetail: $('objective-detail'), objectiveDistance: $('objective-distance'), shardDots: Array.from(document.querySelectorAll('#shard-dots i')),
  shardCounter: $('shard-counter'), weaponName: $('weapon-name'),
  doorCounter: $('door-counter'), scoreCounter: $('score-counter'), timer: $('timer'), prompt: $('prompt'), toast: $('toast'), pause: $('pause'),
  win: $('win'), winTime: $('win-time'), winShards: $('win-shards'), winDoors: $('win-doors'), winScore: $('win-score'),
  winCopy: $('win-copy'), resumeButton: $('resume-button'), replayButton: $('replay-button'),
  lose: $('lose'), loseCopy: $('lose-copy'), loseScore: $('lose-score'), loseShards: $('lose-shards'), loseDoors: $('lose-doors'), retryButton: $('retry-button'),
  hotbarLabel: $('hotbar-label'), hotbarSlots: Array.from(document.querySelectorAll('#hotbar .hotbar-slot')),
  backpack: $('backpack'), backpackHotbar: $('backpack-hotbar'), backpackItems: $('backpack-items'), backpackCloseButton: $('backpack-close'),
};

const state = {
  ready: false,
  mode: 'loading', // loading | playing | paused | inventory | extracting | won | lost
  elapsed: 0,
  viewMode: settings.defaultView === 'first' ? 'first' : 'third',
  fpPitch: 0,
  cameraSnap: true,
  inventory: Object.create(null),
  hotbar: [null, null, null, null],
  hotbarSelected: 0,
  chests: [],
  chestById: new Map(),
  solids: [],
  playerGroundY: 0,
  platform: null,
  score: 0,
  finalScore: 0,
  scoreApplied: false,
  layout: null,
  renderer: null,
  scene: null,
  camera: null,
  mazeScene: null,
  heroGltf: null,
  playerRoot: null,
  playerVisual: null,
  mixer: null,
  actions: {},
  locomotion: null,
  attacking: false,
  attackAction: null,
  attackEnd: 0,
  yaw: 0,
  pitch: 0.27,
  camDist: 5.2,
  camDistCurrent: 5.2,
  keys: new Set(),
  dragging: false,
  pointerId: null,
  lastPointerX: 0,
  lastPointerY: 0,
  pointerStartX: 0,
  pointerStartY: 0,
  pointerStartTime: 0,
  pointerMoved: false,
  doors: new Map(),
  shards: [],
  shardCount: 0,
  openedDoors: new Set(),
  nearestDoorId: null,
  promptText: '',
  toastTimer: 0,
  sun: null,
  sunTargetLast: new THREE.Vector3(999, 0, 999),
  victoryShown: false,
  extractionDoorId: null,
  extractionTimer: 0,
  facing: Math.PI,
  moving: false,
  running: false,
  lastHudUpdate: 0,
  pixelRatio: 1,
  frameTime: 0,
  frameCount: 0,
  lowFpsNoted: false,
  ash: null,
  ashTime: 0,
  spells: [],
  spellSign: 1,
  glowTexture: null,
  pickables: [],
  raycaster: null,
  pointerNdc: new THREE.Vector2(),
  environment: null,
};

/* ---------- small helpers ---------- */
function B(x, y, z = 0) {
  return new THREE.Vector3(x, z, -y);
}
function layoutPoint(centerM) {
  return B(centerM[0] * MAZE_SCALE_XZ, centerM[1] * MAZE_SCALE_XZ, centerM[2] || 0);
}
function cellCenter(cell) {
  return B((cell[0] + 0.5) * CELL_M, (cell[1] + 0.5) * CELL_M, 0);
}
function clamp(v, a, b) {
  return Math.min(b, Math.max(a, v));
}
function fmtTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
function setLoaderProgress(fraction, detail) {
  const pct = clamp(Math.round(fraction * 100), 0, 100);
  ui.loaderFill.style.width = pct + '%';
  ui.loaderProgress.setAttribute('aria-valuenow', String(pct));
  if (detail) ui.loaderDetail.textContent = detail;
}
function showToast(text, duration = 2200) {
  if (!text) return;
  ui.toast.textContent = text;
  ui.toast.classList.add('show');
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => ui.toast.classList.remove('show'), duration);
}
function setHidden(el, hidden) {
  el.hidden = !!hidden;
}
function angleDelta(from, to) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/* ---------- grid collision ---------- */
function segmentDistance(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / len2, 0, 1);
  const qx = x1 + dx * t, qy = y1 + dy * t;
  return Math.hypot(px - qx, py - qy);
}
/**
 * Circle-vs-walls test. World (Three.js) x/z is converted to the maze's Blender x/y.
 * Closed interior door edges are blockers until opened. Boundary evacuation gates are not
 * grid edges and are handled by the interaction/win check instead.
 */
function collidesAt(px, pz, radius = PLAYER_RADIUS, footY = null) {
  if (!state.layout) return true;
  const bx = px;
  const by = -pz;
  if (bx < radius + 0.03 || by < radius + 0.03 || bx > MAZE_M - radius - 0.03 || by > MAZE_M - radius - 0.03) return true;
  const reach = radius + WALL_HALF;
  const reach2 = reach * reach;
  const walls = state.layout.walls;

  // vertical walls: v[x][y] at X = 3x, Y in [3y, 3y+3]
  const vx0 = Math.max(0, Math.floor((bx - reach) / CELL_M) - 1);
  const vx1 = Math.min(GRID_COLS, Math.floor((bx + reach) / CELL_M) + 1);
  const vy0 = Math.max(0, Math.floor((by - reach) / CELL_M) - 1);
  const vy1 = Math.min(GRID_ROWS - 1, Math.floor((by + reach) / CELL_M) + 1);
  for (let x = vx0; x <= vx1; x++) {
    const row = walls.v[x];
    if (!row) continue;
    for (let y = vy0; y <= vy1; y++) {
      if (!row[y]) continue;
      const wx = x * CELL_M;
      const cy = clamp(by, y * CELL_M, (y + 1) * CELL_M);
      const dx = bx - wx, dy = by - cy;
      if (dx * dx + dy * dy < reach2) return true;
    }
  }

  // horizontal walls: h[x][y] at Y = 3y, X in [3x, 3x+3]
  const hx0 = Math.max(0, Math.floor((bx - reach) / CELL_M) - 1);
  const hx1 = Math.min(GRID_COLS - 1, Math.floor((bx + reach) / CELL_M) + 1);
  const hy0 = Math.max(0, Math.floor((by - reach) / CELL_M) - 1);
  const hy1 = Math.min(GRID_ROWS, Math.floor((by + reach) / CELL_M) + 1);
  for (let x = hx0; x <= hx1; x++) {
    const row = walls.h[x];
    if (!row) continue;
    for (let y = hy0; y <= hy1; y++) {
      if (!row[y]) continue;
      const wy = y * CELL_M;
      const cx = clamp(bx, x * CELL_M, (x + 1) * CELL_M);
      const dx = bx - cx, dy = by - wy;
      if (dx * dx + dy * dy < reach2) return true;
    }
  }

  // closed interactive interior doors
  for (const door of state.doors.values()) {
    if (!door.rec.closed_blocks_passage || door.open) continue;
    const edge = door.rec.edge;
    if (!edge || edge[0] === 'boundary') continue;
    const [type, ix, iy] = edge;
    const bx1 = type === 'v' ? ix * CELL_M : ix * CELL_M;
    const bx2 = type === 'v' ? ix * CELL_M : (ix + 1) * CELL_M;
    const by1 = type === 'v' ? iy * CELL_M : iy * CELL_M;
    const by2 = type === 'v' ? (iy + 1) * CELL_M : iy * CELL_M;
    if (segmentDistance(bx, by, bx1, by1, bx2, by2) < radius + 0.14 * MAZE_SCALE_XZ) return true;
  }

  // Solid buildings, room landmarks, crates and ruins (all except the wall grid).
  for (const solid of state.solids) {
    if (footY != null) {
      const lo = solid.yMin == null ? 0 : solid.yMin;
      const hi = solid.yMax == null ? 100 : solid.yMax;
      if (footY >= hi - 0.12) continue;
      if (footY + 1.7 < lo) continue;
    }
    if (solid.type === 'box') {
      const nx = clamp(px, solid.minX, solid.maxX);
      const nz = clamp(pz, solid.minZ, solid.maxZ);
      const dx = px - nx, dz = pz - nz;
      if (dx * dx + dz * dz < radius * radius) return true;
    } else if (solid.type === 'circle') {
      const dx = px - solid.x, dz = pz - solid.z;
      const rr = radius + solid.r;
      if (dx * dx + dz * dz < rr * rr) return true;
    }
  }
  return false;
}

function setupStaticColliders() {
  const layout = state.layout;
  if (!layout) return;
  const solids = [];
  const rectToBox = (rect, yMax) => ({
    type: 'box',
    minX: rect[0] * MAZE_SCALE_XZ,
    maxX: rect[2] * MAZE_SCALE_XZ,
    minZ: -rect[3] * MAZE_SCALE_XZ,
    maxZ: -rect[1] * MAZE_SCALE_XZ,
    yMin: 0,
    yMax,
  });
  for (const feature of layout.room_features || []) {
    if (feature.footprint_rect_m) solids.push({ ...rectToBox(feature.footprint_rect_m, (Number(feature.height_m) || 5) * MAZE_SCALE_Y), tag: 'room:' + feature.id });
  }
  for (const landmark of layout.landmarks || []) {
    if (landmark.footprint_rect_m) solids.push({ ...rectToBox(landmark.footprint_rect_m, (Number(landmark.height_m) || 10) * MAZE_SCALE_Y), tag: 'landmark:' + landmark.id });
  }
  const lootRadius = { supply_crate: 0.42, drop_pod: 0.68, ring_cache: 0.4, armory_locker: 0.62, plaza_cache: 0.48, hive_relic: 0.42, vault_seal_south: 0.62, vault_seal_north: 0.62, dead_end_cache: 0.42 };
  for (const point of (layout.loot && layout.loot.points) || []) {
    if (!point.pos_m) continue;
    solids.push({
      type: 'circle',
      x: point.pos_m[0] * MAZE_SCALE_XZ,
      z: -point.pos_m[1] * MAZE_SCALE_XZ,
      r: (lootRadius[point.kind] || 0.4) * MAZE_SCALE_XZ,
      yMin: 0,
      yMax: 2.2,
      tag: 'loot:' + point.id,
    });
  }
  for (const wall of (layout.ruin && layout.ruin.collapsed_walls) || []) {
    if (!wall.center_m) continue;
    const yaw = (Number(wall.yaw_deg) || 0) * Math.PI / 180;
    const halfL = (Number(wall.length_m) || 1.5) * 0.5 * MAZE_SCALE_XZ;
    const halfT = (Number(wall.thickness_m) || 0.45) * 0.5 * MAZE_SCALE_XZ;
    const sx = Math.abs(Math.cos(yaw)) * halfL + Math.abs(Math.sin(yaw)) * halfT;
    const sy = Math.abs(Math.sin(yaw)) * halfL + Math.abs(Math.cos(yaw)) * halfT;
    const cx = wall.center_m[0] * MAZE_SCALE_XZ;
    const cz = -wall.center_m[1] * MAZE_SCALE_XZ;
    solids.push({ type: 'box', minX: cx - sx, maxX: cx + sx, minZ: cz - sy, maxZ: cz + sy, yMin: 0, yMax: (Number(wall.nominal_top_m) || 2.3) * MAZE_SCALE_Y, tag: 'ruin:' + wall.id });
  }
  for (const debris of (layout.ruin && layout.ruin.debris_fields) || []) {
    if (!debris.center_m) continue;
    solids.push({
      type: 'circle',
      x: debris.center_m[0] * MAZE_SCALE_XZ,
      z: -debris.center_m[1] * MAZE_SCALE_XZ,
      r: (Number(debris.radius_m) || 0.4) * 0.55 * MAZE_SCALE_XZ,
      yMin: 0,
      yMax: 0.9,
      tag: 'debris:' + debris.id,
    });
  }
  state.solids = solids;
  console.info('[ashen] solid colliders', solids.length, '(buildings, landmarks, crate props, ruins)');
}


function doorEdgeBlockDistance(bx, by, edge) {
  if (!edge || edge[0] === 'boundary') return Infinity;
  const [type, ix, iy] = edge;
  if (type === 'v') return segmentDistance(bx, by, ix * CELL_M, iy * CELL_M, ix * CELL_M, (iy + 1) * CELL_M);
  return segmentDistance(bx, by, ix * CELL_M, iy * CELL_M, (ix + 1) * CELL_M, iy * CELL_M);
}

/* ---------- renderer / scene ---------- */
function onResize() {
  if (!state.renderer || !state.camera) return;
  state.renderer.setSize(window.innerWidth, window.innerHeight, false);
  state.camera.aspect = Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight);
  state.camera.updateProjectionMatrix();
}

function initRenderer() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const qualityCap = settings.quality === 'high' ? 2.0 : settings.quality === 'balanced' ? 1.0 : 1.5;
  state.pixelRatio = Math.min(window.devicePixelRatio || 1, qualityCap);
  renderer.setPixelRatio(state.pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.tabIndex = 0;
  renderer.domElement.setAttribute('aria-label', '灰幕回廊游戏画面');
  ui.stage.appendChild(renderer.domElement);
  state.renderer = renderer;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x111820);
  scene.fog = new THREE.Fog(0x111820, 62, 230);
  state.scene = scene;

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.28;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(52, 1, 0.08, 340);
  camera.position.set(9, 3.0, -2.5);
  state.camera = camera;

  const hemi = new THREE.HemisphereLight(0xd9e4ff, 0x433933, 1.15);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffd6b0, 2.35);
  sun.castShadow = true;
  const shadowSize = settings.quality === 'balanced' ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  const sc = sun.shadow.camera;
  sc.left = -38; sc.right = 38; sc.top = 38; sc.bottom = -38; sc.near = 1; sc.far = 180;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  state.sun = sun;

  const fill = new THREE.DirectionalLight(0x92b8ff, 0.42);
  fill.position.set(20, 35, 40);
  scene.add(fill);

  window.addEventListener('resize', onResize);
  onResize();
}

function positionSun(force = false) {
  if (!state.sun || !state.playerRoot) return;
  const p = state.playerRoot.position;
  if (!force && p.distanceToSquared(state.sunTargetLast) < 4) return;
  state.sunTargetLast.copy(p);
  state.sun.position.copy(p).add(SUN_OFFSET);
  state.sun.target.position.copy(p);
  state.sun.target.updateMatrixWorld();
}

async function loadAssets() {
  const loader = new GLTFLoader();
  let mazeProgress = 0, heroProgress = 0;
  const refresh = (detail) => {
    setLoaderProgress(0.04 + mazeProgress * 0.44 + heroProgress * 0.44, detail);
  };
  const loadGlb = (url, onProgress) => new Promise((resolve, reject) => {
    loader.load(url, resolve, (xhr) => {
      if (xhr.total) onProgress(clamp(xhr.loaded / xhr.total, 0, 1));
    }, reject);
  });
  refresh('读取布局与角色资产…');
  const layoutPromise = fetch(LAYOUT_URL).then((response) => {
    if (!response.ok) throw new Error('迷宫布局读取失败：HTTP ' + response.status);
    return response.json();
  });
  state.layout = await layoutPromise;
  state.mazeScene = state.mazeScene || null;
  refresh('迷宫与角色载入中…');

  // Download the two large GLBs one after another. This is more reliable on slow
  // connections / tunnels than two simultaneous 20-30 MB transfers.
  const maze = await loadGlb(MAZE_GLB_URL, (fraction) => {
    mazeProgress = fraction;
    refresh('加载灰幕回廊 · 扩域 · ' + Math.round(mazeProgress * 100) + '%');
  });
  mazeProgress = 1;
  refresh('迷宫就绪 · 正在加载达妮娅 LOD3…');
  const hero = await loadGlb(HERO_GLB_URL, (fraction) => {
    heroProgress = fraction;
    refresh('加载达妮娅 LOD3 · ' + Math.round(heroProgress * 100) + '%');
  });
  heroProgress = 1;
  setLoaderProgress(1, '完成');
  return { maze, hero };
}

function setupMaze(mazeGltf) {
  const root = mazeGltf.scene;
  root.scale.set(MAZE_SCALE_XZ, MAZE_SCALE_Y, MAZE_SCALE_XZ);
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      mat.side = THREE.DoubleSide;
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap']) {
        if (mat[key]) mat[key].anisotropy = Math.min(8, state.renderer.capabilities.getMaxAnisotropy());
      }
    }
  });
  state.scene.add(root);
  state.mazeScene = root;
}

function setupHero(heroGltf) {
  const root = new THREE.Group();
  root.name = 'DaniaController';
  const visual = heroGltf.scene;
  root.add(visual);
  root.position.copy(B(SPAWN_B[0], SPAWN_B[1], 0));
  root.rotation.y = Math.PI;
  state.facing = Math.PI;
  state.scene.add(root);
  state.playerRoot = root;
  state.playerVisual = visual;

  root.updateMatrixWorld(true);
  const bbox = new THREE.Box3().setFromObject(visual);
  if (!bbox.isEmpty() && Math.abs(bbox.min.y) > 0.04) visual.position.y -= bbox.min.y;
  visual.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    if (obj.isSkinnedMesh) obj.frustumCulled = false;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      mat.side = THREE.DoubleSide;
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap']) {
        if (mat[key]) mat[key].anisotropy = Math.min(8, state.renderer.capabilities.getMaxAnisotropy());
      }
    }
  });

  state.mixer = new THREE.AnimationMixer(visual);
  const anims = heroGltf.animations || [];
  const find = (needle) => anims.find((clip) => clip.name.toLowerCase().includes(needle.toLowerCase()));
  const byName = {
    idle: find('Idle'),
    walk: find('Walk'),
    run: find('Run'),
    attack: find('StaffAttack') || find('Cast'),
  };
  for (const [key, clip] of Object.entries(byName)) {
    if (!clip) continue;
    const action = state.mixer.clipAction(clip);
    action.enabled = true;
    if (key === 'attack') {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    } else {
      action.setLoop(THREE.LoopRepeat, Infinity);
    }
    state.actions[key] = action;
  }
  if (state.actions.idle) {
    state.actions.idle.reset().play();
    state.locomotion = 'idle';
  }
  console.info('[ashen] hero clips', anims.map((c) => c.name).join(', '));
}

function updateViewVisuals() {
  if (state.playerVisual) state.playerVisual.visible = state.viewMode !== 'first';
  document.body.classList.toggle('view-first', state.viewMode === 'first');
}

function toggleView(nextMode) {
  if (state.mode !== 'playing' && state.mode !== 'paused') return state.viewMode;
  state.viewMode = nextMode === 'first' || nextMode === 'third'
    ? nextMode
    : (state.viewMode === 'first' ? 'third' : 'first');
  if (state.viewMode === 'first') {
    state.fpPitch = 0;
    state.pitch = clamp(state.pitch, 0.055, 0.92);
  }
  state.cameraSnap = true;
  updateViewVisuals();
  showToast(state.viewMode === 'first' ? '第一人称视角' : '第三人称跟随视角', 1400);
  return state.viewMode;
}

/* ---------- animation control ---------- */
function playLocomotion(kind) {
  if (state.attacking) return;
  const next = state.actions[kind];
  if (!next) return;
  if (state.locomotion === kind && next.isRunning()) return;
  if (state.locomotion && state.locomotion !== kind) {
    const prev = state.actions[state.locomotion];
    if (prev) prev.fadeOut(0.16);
  }
  state.locomotion = kind;
  next.reset().fadeIn(0.16).play();
}

function startAttackAnimation() {
  if (state.attacking) return false;
  const attack = state.actions.attack;
  if (!attack) return false;
  state.attacking = true;
  const previous = state.locomotion ? state.actions[state.locomotion] : null;
  if (previous) previous.fadeOut(0.1);
  attack.reset().fadeIn(0.08).play();
  state.attackAction = attack;
  state.attackEnd = state.elapsed + Math.max(0.35, attack.getClip().duration - 0.16);
  return true;
}

function finishAttackIfDue() {
  if (!state.attacking || state.elapsed < state.attackEnd) return;
  state.attacking = false;
  if (state.attackAction) state.attackAction.fadeOut(0.2);
  state.attackAction = null;
  state.locomotion = null;
}

function makeGlowTexture() {
  if (state.glowTexture) return state.glowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255, 241, 214, 1)');
  gradient.addColorStop(0.28, 'rgba(255, 166, 88, 0.8)');
  gradient.addColorStop(1, 'rgba(255, 112, 44, 0)');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  state.glowTexture = texture;
  return texture;
}

/* Ch10 course knowledge: GPU particle field + procedural value-noise / FBM in the vertex shader. */
function createAshParticles() {
  const count = 760;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() * 2 - 1) * 10;
    positions[i * 3 + 1] = Math.random() * 8;
    positions[i * 3 + 2] = (Math.random() * 2 - 1) * 10;
    seeds[i * 4] = Math.random();
    seeds[i * 4 + 1] = Math.random();
    seeds[i * 4 + 2] = Math.random();
    seeds[i * 4 + 3] = Math.random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));

  const vertexShader = [
    'attribute vec4 aSeed;',
    'uniform float uTime;',
    'uniform float uSize;',
    'varying vec3 vColor;',
    'varying float vAlpha;',
    'float hash31(vec3 p) {',
    '  p = fract(p * 0.1031);',
    '  p += dot(p, p.yzx + 33.33);',
    '  return fract((p.x + p.y) * p.z);',
    '}',
    'float vnoise(vec3 p) {',
    '  vec3 i = floor(p);',
    '  vec3 f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));',
    '  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));',
    '  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));',
    '  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));',
    '  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));',
    '  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));',
    '  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));',
    '  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));',
    '  return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y), mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);',
    '}',
    'float fbm(vec3 p) {',
    '  float value = 0.0;',
    '  float amplitude = 0.5;',
    '  for (int i = 0; i < 3; i++) {',
    '    value += amplitude * vnoise(p);',
    '    p = p * 2.03 + vec3(11.7, 5.3, 7.1);',
    '    amplitude *= 0.5;',
    '  }',
    '  return value;',
    '}',
    'void main() {',
    '  vec3 p = position;',
    '  float seed = aSeed.w;',
    '  p.y = mod(p.y + uTime * (0.06 + seed * 0.16) + 100.0, 8.0) + 0.2;',
    '  float t = uTime * 0.04;',
    '  vec3 q = vec3(p.x * 0.18, p.y * 0.16 - t * 0.6, p.z * 0.18 + t * 0.22);',
    '  vec3 drift = vec3(fbm(q), fbm(q + vec3(3.7, 1.2, 8.1)), fbm(q + vec3(1.4, 6.4, 4.2))) - 0.5;',
    '  p += drift * vec3(5.2, 2.6, 5.2);',
    '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
    '  gl_Position = projectionMatrix * mv;',
    '  float dist = max(0.2, -mv.z);',
    '  gl_PointSize = clamp(uSize * (0.36 + aSeed.z * 1.0) / dist, 1.4, 16.0);',
    '  float warm = smoothstep(0.28, 0.98, seed);',
    '  vColor = mix(vec3(0.46, 0.52, 0.58), vec3(1.0, 0.58, 0.31), warm);',
    '  float groundFade = smoothstep(0.0, 0.8, p.y);',
    '  float skyFade = 1.0 - smoothstep(7.2, 8.2, p.y);',
    '  vAlpha = (0.26 + 0.68 * aSeed.x) * (0.38 + warm * 0.62) * groundFade * skyFade;',
    '}',
  ].join('\n');
  const fragmentShader = [
    'varying vec3 vColor;',
    'varying float vAlpha;',
    'void main() {',
    '  vec2 uv = gl_PointCoord - 0.5;',
    '  float d = length(uv);',
    '  if (d > 0.5) discard;',
    '  float glow = smoothstep(0.5, 0.05, d);',
    '  gl_FragColor = vec4(vColor, vAlpha * glow);',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}',
  ].join('\n');
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSize: { value: 62 } },
    vertexShader, fragmentShader,
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 3;
  points.position.set(state.playerRoot.position.x, 0, state.playerRoot.position.z);
  state.scene.add(points);
  state.ash = points;
}

function updateAsh(dt) {
  if (!state.ash) return;
  state.ashTime += dt;
  state.ash.material.uniforms.uTime.value = state.ashTime;
  if (state.playerRoot) state.ash.position.set(state.playerRoot.position.x, 0, state.playerRoot.position.z);
}

/* Ch11 course knowledge: cubic Bezier projectile arc (THREE.CubicBezierCurve3 + TubeGeometry). */
function castEmberSpell() {
  if (!state.ready || state.mode !== 'playing' || state.attacking) return false;
  if (!startAttackAnimation()) return false;
  const root = state.playerRoot;
  const forward = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
  const right = new THREE.Vector3(Math.cos(state.yaw), 0, -Math.sin(state.yaw));
  const start = new THREE.Vector3(root.position.x, 1.28, root.position.z).addScaledVector(forward, 0.32).addScaledVector(right, 0.26);
  let maxDist = 7.5;
  for (let d = 1.0; d <= 7.5; d += 0.35) {
    if (collidesAt(root.position.x + forward.x * d, root.position.z + forward.z * d, 0.02)) {
      maxDist = Math.max(1.2, d - 0.45);
      break;
    }
  }
  const end = new THREE.Vector3(root.position.x + forward.x * maxDist, 0.24, root.position.z + forward.z * maxDist);
  state.spellSign *= -1;
  const bend = state.spellSign * 1.85;
  const c1 = new THREE.Vector3().lerpVectors(start, end, 0.24).addScaledVector(right, bend).setY(start.y + 2.0);
  const c2 = new THREE.Vector3().lerpVectors(start, end, 0.66).addScaledVector(right, bend * 0.35).setY(end.y + 1.55);
  const curve = new THREE.CubicBezierCurve3(start, c1, c2, end);
  const tubeGeometry = new THREE.TubeGeometry(curve, 40, 0.038, 6, false);
  const tubeMaterial = new THREE.MeshBasicMaterial({
    color: 0xffb56f, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending,
    depthWrite: false, toneMapped: false,
  });
  const tube = new THREE.Mesh(tubeGeometry, tubeMaterial);
  tube.renderOrder = 6;
  state.scene.add(tube);

  const orbMaterial = new THREE.MeshBasicMaterial({ color: 0xfff0d4, transparent: true, toneMapped: false });
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), orbMaterial);
  orb.renderOrder = 8;
  state.scene.add(orb);

  const spriteMaterial = new THREE.SpriteMaterial({
    map: makeGlowTexture(), color: 0xffc27f, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, depthTest: true, toneMapped: false,
  });
  const sprite = new THREE.Sprite(spriteMaterial);
  sprite.scale.setScalar(0.95);
  sprite.renderOrder = 7;
  state.scene.add(sprite);

  const ringMaterial = new THREE.MeshBasicMaterial({
    color: 0xffc27f, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.36, 36), ringMaterial);
  ring.rotation.x = -Math.PI / 2;
  ring.position.copy(end);
  ring.position.y = 0.05;
  ring.renderOrder = 6;
  state.scene.add(ring);

  state.spells.push({
    curve, tube, orb, sprite, ring, tubeMaterial, orbMaterial, spriteMaterial, ringMaterial,
    age: 0, duration: 0.72,
  });
  return true;
}

function updateSpells(dt) {
  for (let i = state.spells.length - 1; i >= 0; i--) {
    const spell = state.spells[i];
    spell.age += dt;
    const t = clamp(spell.age / spell.duration, 0, 1);
    const point = spell.curve.getPoint(t);
    spell.orb.position.copy(point);
    spell.sprite.position.copy(point);
    const scale = 0.9 + Math.sin(t * Math.PI) * 0.85;
    spell.sprite.scale.setScalar(scale);
    spell.tubeMaterial.opacity = (1 - t) * 0.9;
    spell.orbMaterial.opacity = 1 - t * t;
    spell.spriteMaterial.opacity = 1 - t * t * 0.86;
    if (spell.ring) {
      const ringScale = 0.7 + t * 2.8;
      spell.ring.scale.setScalar(ringScale);
      spell.ringMaterial.opacity = (1 - t) * 0.85;
    }
    if (t >= 1) {
      state.scene.remove(spell.tube, spell.orb, spell.sprite, spell.ring);
      spell.tube.geometry.dispose();
      spell.orb.geometry.dispose();
      spell.ring.geometry.dispose();
      spell.tubeMaterial.dispose();
      spell.orbMaterial.dispose();
      spell.spriteMaterial.dispose();
      spell.ringMaterial.dispose();
      state.spells.splice(i, 1);
    }
  }
}

/* ---------- doors ---------- */
function doorDuration(rec) {
  return Math.max(0.25, Number(rec.motion && rec.motion.duration_s) || 0.8);
}

function applyDoorPose(door) {
  const t = door.raw;
  const eased = t * t * (3 - 2 * t);
  for (const leaf of door.leaves) {
    const rotation = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, leaf.deltaRad * eased);
    leaf.node.quaternion.copy(leaf.qClosed).multiply(rotation);
  }
}

function setupDoors(mazeScene) {
  const records = new Map(state.layout.interactive_doors.map((rec) => [rec.id, rec]));
  for (const rec of state.layout.interactive_doors) {
    state.doors.set(rec.id, {
      rec,
      leaves: [],
      open: false,
      raw: 0,
      target: 0,
      duration: doorDuration(rec),
    });
  }
  mazeScene.updateMatrixWorld(true);
  mazeScene.traverse((obj) => {
    const data = obj.userData;
    if (!data || !data.door_id || !records.has(data.door_id)) return;
    const door = state.doors.get(data.door_id);
    const leafSide = data.leaf_side;
    let leafDef = (door.rec.leaves || []).find((leaf) => leaf.side === leafSide);
    if (!leafDef && (door.rec.leaves || []).length === 1) leafDef = door.rec.leaves[0];
    if (!leafDef || door.leaves.some((leaf) => leaf.node === obj)) return;
    const deltaDeg = Number(data.open_delta_deg != null ? data.open_delta_deg : leafDef.open_delta_deg);
    door.leaves.push({
      node: obj,
      side: leafDef.side,
      qClosed: obj.quaternion.clone(),
      deltaRad: THREE.MathUtils.degToRad(deltaDeg),
    });
  });
  // fallback by node names if extras are missing
  for (const door of state.doors.values()) {
    for (const leafDef of door.rec.leaves || []) {
      if (door.leaves.some((leaf) => leaf.side === leafDef.side)) continue;
      const node = mazeScene.getObjectByName(leafDef.node);
      if (!node) continue;
      door.leaves.push({
        node,
        side: leafDef.side,
        qClosed: node.quaternion.clone(),
        deltaRad: THREE.MathUtils.degToRad(leafDef.open_delta_deg),
      });
    }
  }
  let foundLeaves = 0;
  const missing = [];
  for (const door of state.doors.values()) {
    foundLeaves += door.leaves.length;
    if (door.leaves.length < (door.rec.leaves || []).length) missing.push(door.rec.id);
    applyDoorPose(door);
  }
  console.info('[ashen] door leaves', foundLeaves, '/ 32', 'missing', missing);
}

function setDoorOpen(id, open, options = {}) {
  const door = state.doors.get(id);
  if (!door) return false;
  open = !!open;
  if (open && !options.force && door.rec.group === 'phase3_evac' && state.shardCount < SHARD_DEFS.length) return false;
  if (door.open === open) return false;
  door.open = open;
  door.target = open ? 1 : 0;
  if (open && door.rec.group !== 'phase3_evac' && !state.openedDoors.has(id)) {
    state.openedDoors.add(id);
    addScore(DOOR_SCORE);
    updateHud();
  }
  return true;
}

function updateDoors(dt) {
  for (const door of state.doors.values()) {
    if (door.raw === door.target) continue;
    const dir = Math.sign(door.target - door.raw);
    door.raw = clamp(door.raw + dir * dt / door.duration, 0, 1);
    applyDoorPose(door);
  }
}

function doorInRange(door) {
  if (!door || !state.playerRoot) return false;
  const interaction = door.rec.interaction;
  if (!interaction || !interaction.center_m) return false;
  const center = layoutPoint(interaction.center_m);
  const distance = Math.hypot(state.playerRoot.position.x - center.x, state.playerRoot.position.z - center.z);
  const threshold = (Math.max(1.8, Number(interaction.radius_m) || 1.6) + 0.35) * MAZE_SCALE_XZ;
  return distance <= threshold;
}

function doorInteractionDistance(door) {
  if (!door || !state.playerRoot) return Infinity;
  const interaction = door.rec.interaction;
  if (!interaction || !interaction.center_m) return Infinity;
  const center = layoutPoint(interaction.center_m);
  return Math.hypot(state.playerRoot.position.x - center.x, state.playerRoot.position.z - center.z);
}

function findNearestDoor() {
  if (!state.playerRoot) return null;
  let best = null;
  let bestDistance = Infinity;
  const px = state.playerRoot.position.x;
  const pz = state.playerRoot.position.z;
  for (const door of state.doors.values()) {
    const interaction = door.rec.interaction;
    if (!interaction || !interaction.center_m) continue;
    const center = layoutPoint(interaction.center_m);
    const distance = Math.hypot(px - center.x, pz - center.z);
    const threshold = (Math.max(1.8, Number(interaction.radius_m) || 1.6) + 0.35) * MAZE_SCALE_XZ;
    if (distance <= threshold && distance < bestDistance) {
      best = door;
      bestDistance = distance;
    }
  }
  state.nearestDoorId = best ? best.rec.id : null;
  return best;
}

function doorPrompt(door) {
  const rec = door.rec;
  if (rec.group === 'phase3_evac') {
    if (state.shardCount < SHARD_DEFS.length) {
      return { text: 'E / 点击 · 撤离门被灰幕封锁：还需 ' + (SHARD_DEFS.length - state.shardCount) + ' 枚余烬核心', locked: true };
    }
    return { text: 'E / 点击 · 通过撤离门离开灰幕回廊', locked: false };
  }
  return { text: 'E / 点击 · ' + (door.open ? '关闭 ' : '开启 ') + rec.name_zh, locked: false };
}

function nearestShardInPickRange() {
  if (!state.playerRoot) return null;
  let best = null, bestDistance = Infinity;
  for (const shard of state.shards) {
    if (shard.collected) continue;
    const distance = Math.hypot(state.playerRoot.position.x - shard.position.x, state.playerRoot.position.z - shard.position.z);
    if (distance <= SHARD_PICK_RANGE && distance < bestDistance) { best = shard; bestDistance = distance; }
  }
  return best;
}

function pickInteractionTarget() {
  const door = findNearestDoor();
  const doorDistance = door ? doorInteractionDistance(door) : Infinity;
  const chestResult = findNearestChest();
  const chest = chestResult ? chestResult.chest : null;
  const chestDistance = chestResult ? chestResult.distance : Infinity;
  if (chest && chestDistance <= doorDistance) return { type: 'chest', chest };
  if (door) return { type: 'door', door };
  return null;
}

function updatePrompt() {
  if (state.mode !== 'playing') {
    ui.prompt.hidden = true;
    return;
  }
  const target = pickInteractionTarget();
  if (target) {
    const prompt = target.type === 'chest'
      ? { text: 'E / 点击 · 开启宝箱', locked: false }
      : doorPrompt(target.door);
    state.promptText = prompt.text;
    if (ui.prompt.textContent !== prompt.text) ui.prompt.textContent = prompt.text;
    ui.prompt.classList.toggle('locked', prompt.locked);
    ui.prompt.hidden = false;
    return;
  }
  const shard = nearestShardInPickRange();
  if (shard) {
    const text = '点击核心 / 靠近 · 拾取 ' + shard.def.name + '的余烬核心';
    state.promptText = text;
    if (ui.prompt.textContent !== text) ui.prompt.textContent = text;
    ui.prompt.classList.remove('locked');
    ui.prompt.hidden = false;
    return;
  }
  ui.prompt.hidden = true;
  state.promptText = '';
}

function interactWithDoor(door) {
  if (!door || state.mode !== 'playing') return;
  if (door.rec.group === 'phase3_evac') {
    if (state.shardCount < SHARD_DEFS.length) {
      showToast('撤离门尚未开启：还需 ' + (SHARD_DEFS.length - state.shardCount) + ' 枚余烬核心');
      return;
    }
    beginExtraction(door);
    return;
  }
  const opening = !door.open;
  if (!opening) {
    const edge = door.rec.edge;
    const bx = state.playerRoot.position.x;
    const by = -state.playerRoot.position.z;
    if (edge && edge[0] !== 'boundary' && doorEdgeBlockDistance(bx, by, edge) < PLAYER_RADIUS + 0.55) {
      showToast('门口有人，暂时无法关闭');
      return;
    }
  }
  if (setDoorOpen(door.rec.id, opening)) {
    showToast((opening ? '开启 · ' : '关闭 · ') + door.rec.name_zh);
  }
}

function interact() {
  if (state.mode !== 'playing') return;
  const target = pickInteractionTarget();
  if (!target) return;
  if (target.type === 'chest') openChest(target.chest);
  else interactWithDoor(target.door);
}

/* ---------- objective / shards ---------- */
function setupShards() {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffa257,
    emissive: 0xff7a2b,
    emissiveIntensity: 2.25,
    roughness: 0.32,
    metalness: 0.18,
  });
  const beamMaterial = new THREE.MeshBasicMaterial({
    color: 0xffb56f,
    transparent: true,
    opacity: 0.17,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const ringMaterial = new THREE.MeshBasicMaterial({ color: 0xffd39e, transparent: true, opacity: 0.8, depthWrite: false });
  // Larger invisible hit sphere for mouse picking (colorWrite=false draws nothing).
  const hitGeometry = new THREE.SphereGeometry(0.44, 8, 6);
  const hitMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
  SHARD_DEFS.forEach((def, index) => {
    const group = new THREE.Group();
    group.name = 'EmberCore_' + (index + 1);
    const base = cellCenter(def.cell);
    group.position.copy(base);
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.21, 0), material);
    crystal.scale.y = 1.55;
    crystal.position.y = 1.25;
    crystal.castShadow = true;
    group.add(crystal);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.018, 6, 28), ringMaterial);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.25;
    group.add(ring);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.22, 8.5, 8, 1, true), beamMaterial);
    beam.position.y = 4.25;
    beam.renderOrder = 4;
    group.add(beam);
    const hit = new THREE.Mesh(hitGeometry, hitMaterial);
    hit.position.y = 1.25;
    hit.userData.ashenShardIndex = index;
    group.add(hit);
    state.scene.add(group);
    state.shards.push({
      def,
      index,
      group,
      crystal,
      ring,
      beam,
      hit,
      position: base,
      collected: false,
    });
  });
}

/* ---------- treasure chests ---------- */
let chestMaterials = null;
let chestGoldTexture = null;
let chestRayTexture = null;

function makeChestTextures() {
  if (chestGoldTexture) return;
  const gold = document.createElement('canvas');
  gold.width = 256; gold.height = 256;
  const gctx = gold.getContext('2d');
  const rg = gctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  rg.addColorStop(0, 'rgba(255,246,208,1)');
  rg.addColorStop(0.18, 'rgba(255,207,108,.95)');
  rg.addColorStop(0.48, 'rgba(255,158,54,.42)');
  rg.addColorStop(1, 'rgba(255,120,20,0)');
  gctx.fillStyle = rg; gctx.fillRect(0, 0, 256, 256);
  // radial rays around the base
  gctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    gctx.save(); gctx.translate(128, 128); gctx.rotate(a);
    const len = i % 2 ? 88 : 120;
    const line = gctx.createLinearGradient(14, 0, len, 0);
    line.addColorStop(0, 'rgba(255,236,170,.8)'); line.addColorStop(1, 'rgba(255,171,64,0)');
    gctx.strokeStyle = line; gctx.lineWidth = i % 3 === 0 ? 6 : 3;
    gctx.beginPath(); gctx.moveTo(18, 0); gctx.lineTo(len, 0); gctx.stroke();
    gctx.restore();
  }
  chestGoldTexture = new THREE.CanvasTexture(gold);
  chestGoldTexture.colorSpace = THREE.SRGBColorSpace;

  const ray = document.createElement('canvas');
  ray.width = 64; ray.height = 256;
  const rctx = ray.getContext('2d');
  const vertical = rctx.createLinearGradient(0, 256, 0, 0);
  vertical.addColorStop(0, 'rgba(255,229,154,.92)');
  vertical.addColorStop(0.32, 'rgba(255,186,82,.5)');
  vertical.addColorStop(1, 'rgba(255,147,45,0)');
  rctx.fillStyle = vertical; rctx.fillRect(0, 0, 64, 256);
  rctx.globalCompositeOperation = 'destination-in';
  const side = rctx.createLinearGradient(0, 0, 64, 0);
  side.addColorStop(0, 'rgba(0,0,0,0)'); side.addColorStop(0.5, 'rgba(0,0,0,1)'); side.addColorStop(1, 'rgba(0,0,0,0)');
  rctx.fillStyle = side; rctx.fillRect(0, 0, 64, 256);
  chestRayTexture = new THREE.CanvasTexture(ray);
  chestRayTexture.colorSpace = THREE.SRGBColorSpace;
}

function makeChestMaterials() {
  if (chestMaterials) return chestMaterials;
  chestMaterials = {
    wood: new THREE.MeshStandardMaterial({ color: 0x4a2a16, roughness: 0.68, metalness: 0.04 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x26160c, roughness: 0.8, metalness: 0.02 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xc79a4a, roughness: 0.34, metalness: 0.82, emissive: 0x2a1704, emissiveIntensity: 0.3 }),
    goldDark: new THREE.MeshStandardMaterial({ color: 0x7f5a2b, roughness: 0.48, metalness: 0.72 }),
    innerGlow: new THREE.MeshBasicMaterial({ color: 0xffc35a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
  };
  return chestMaterials;
}

function createChestModel() {
  makeChestTextures();
  const m = makeChestMaterials();
  const group = new THREE.Group();
  const hitMeshes = [];
  const addMesh = (parent, geometry, material, x, y, z, hit = true) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    if (hit) hitMeshes.push(mesh);
    return mesh;
  };
  // feet and body
  for (const fx of [-0.48, 0.48]) for (const fz of [-0.3, 0.3]) {
    addMesh(group, new THREE.BoxGeometry(0.14, 0.1, 0.14), m.goldDark, fx, 0.05, fz);
  }
  addMesh(group, new THREE.BoxGeometry(1.16, 0.46, 0.74), m.woodDark, 0, 0.31, 0);
  addMesh(group, new THREE.BoxGeometry(1.22, 0.1, 0.8), m.goldDark, 0, 0.53, 0);
  addMesh(group, new THREE.BoxGeometry(1.18, 0.07, 0.78), m.wood, 0, 0.08, 0);
  // front/back planks
  for (const z of [-0.383, 0.383]) {
    addMesh(group, new THREE.BoxGeometry(1.0, 0.32, 0.025), m.wood, 0, 0.3, z);
  }
  // vertical metal straps and corner caps
  for (const x of [-0.47, 0.47]) {
    addMesh(group, new THREE.BoxGeometry(0.075, 0.52, 0.8), m.gold, x, 0.31, 0);
    addMesh(group, new THREE.BoxGeometry(0.09, 0.11, 0.84), m.gold, x, 0.53, 0);
  }
  // lock plate and keyhole (front +Z)
  addMesh(group, new THREE.BoxGeometry(0.2, 0.2, 0.045), m.gold, 0, 0.32, 0.4);
  addMesh(group, new THREE.BoxGeometry(0.045, 0.095, 0.02), m.woodDark, 0, 0.32, 0.43);
  addMesh(group, new THREE.CylinderGeometry(0.035, 0.035, 0.03, 10), m.woodDark, 0, 0.36, 0.43).rotation.x = Math.PI / 2;
  // inner golden glow slab (hidden until opened)
  const innerGlow = addMesh(group, new THREE.BoxGeometry(1.02, 0.025, 0.62), m.innerGlow, 0, 0.49, 0, false);
  innerGlow.castShadow = false; innerGlow.receiveShadow = false; innerGlow.visible = false;

  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.58, -0.39);
  group.add(lidPivot);
  addMesh(lidPivot, new THREE.BoxGeometry(1.22, 0.17, 0.8), m.wood, 0, 0.085, 0.39);
  addMesh(lidPivot, new THREE.BoxGeometry(1.27, 0.065, 0.84), m.goldDark, 0, 0.18, 0.39);
  for (const x of [-0.47, 0.47]) {
    addMesh(lidPivot, new THREE.BoxGeometry(0.075, 0.21, 0.83), m.gold, x, 0.09, 0.39);
  }
  addMesh(lidPivot, new THREE.BoxGeometry(0.2, 0.045, 0.83), m.gold, 0, 0.215, 0.39);
  // lower gold hinge caps
  for (const x of [-0.47, 0.47]) addMesh(group, new THREE.BoxGeometry(0.1, 0.1, 0.1), m.goldDark, x, 0.6, -0.34);

  // Gold glow effect from the chest base
  const glow = new THREE.Group();
  glow.position.y = 0.02;
  glow.visible = false;
  group.add(glow);
  const groundMat = new THREE.MeshBasicMaterial({ map: chestGoldTexture, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.renderOrder = 3;
  glow.add(ground);
  const beamMat = new THREE.MeshBasicMaterial({ map: chestRayTexture, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const beams = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 2.9), beamMat);
    beam.position.set(Math.sin(a) * 0.26, 1.46, Math.cos(a) * 0.26);
    beam.rotation.y = a;
    beam.renderOrder = 4;
    beams.add(beam);
  }
  glow.add(beams);
  const light = new THREE.PointLight(0xffbf5a, 0, 11, 2);
  light.position.y = 0.55;
  group.add(light);

  return { group, lidPivot, hitMeshes, innerGlow, glow, ground, groundMat, beamMat, beams, light };
}

/* ---------- raised platform + stairs ---------- */
function setupPlatform() {
  const base = layoutPoint(PLATFORM_CONFIG.center_m);
  const half = PLATFORM_CONFIG.size * 0.5;
  const height = PLATFORM_CONFIG.height;
  const stairs = PLATFORM_CONFIG.stairs;
  const platform = {
    x: base.x,
    z: base.z,
    half,
    height,
    stairs: {
      run: stairs.run,
      width: stairs.width,
      steps: stairs.steps,
      xMin: base.x - half - stairs.run,
      xMax: base.x - half,
    },
  };
  state.platform = platform;

  const group = new THREE.Group();
  group.name = 'HighPlatform';
  group.position.set(base.x, 0, base.z);
  state.scene.add(group);

  const stone = new THREE.MeshStandardMaterial({ color: 0x5e5952, roughness: 0.92, metalness: 0.04 });
  const stoneDark = new THREE.MeshStandardMaterial({ color: 0x34302d, roughness: 0.94, metalness: 0.04 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x4b2d1b, roughness: 0.74, metalness: 0.03 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x9b7a42, roughness: 0.36, metalness: 0.8, emissive: 0x2b1a05, emissiveIntensity: 0.3 });
  const ember = new THREE.MeshBasicMaterial({ color: 0xffb56f, toneMapped: false });
  const add = (geo, mat, x, y, z) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  // Solid stone dais
  add(new THREE.BoxGeometry(3.0, height - 0.18, 3.0), stoneDark, 0, (height - 0.18) * 0.5, 0);
  add(new THREE.BoxGeometry(3.2, 0.18, 3.2), stone, 0, height - 0.09, 0);
  // Ember trim around the top edge
  const trimY = height + 0.004;
  add(new THREE.BoxGeometry(3.22, 0.025, 0.08), ember, 0, trimY, 1.56);
  add(new THREE.BoxGeometry(3.22, 0.025, 0.08), ember, 0, trimY, -1.56);
  add(new THREE.BoxGeometry(0.08, 0.025, 3.22), ember, 1.56, trimY, 0);
  add(new THREE.BoxGeometry(0.08, 0.025, 3.22), ember, -1.56, trimY, 0);
  // Step blocks, rising toward +X (platform is to the east)
  const stepRun = stairs.run / stairs.steps;
  const stepRise = height / stairs.steps;
  const stepWidth = stairs.width;
  const xMin = -half - stairs.run;
  for (let i = 0; i < stairs.steps; i++) {
    const top = (i + 1) * stepRise;
    const cx = xMin + (i + 0.5) * stepRun;
    add(new THREE.BoxGeometry(stepRun + 0.008, top, stepWidth), i % 3 === 0 ? stone : stoneDark, cx, top * 0.5, 0);
    if (i % 2 === 0) add(new THREE.BoxGeometry(stepRun + 0.012, 0.022, stepWidth + 0.02), metal, cx, top + 0.012, 0);
  }
  // Rails on the platform (all sides except the stair gap on -X)
  const railMat = metal;
  const post = (x, z, h = 0.95) => add(new THREE.BoxGeometry(0.07, h, 0.07), railMat, x, height + h * 0.5, z);
  const beam = (x1, y1, z1, x2, y2, z2, t = 0.055) => {
    const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2);
    const dir = b.clone().sub(a);
    const len = dir.length();
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(t, t, len, 6), railMat);
    mesh.position.copy(a).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(Y_AXIS, dir.clone().normalize());
    mesh.castShadow = true;
    group.add(mesh);
  };
  for (const [x, z] of [[-1.52, -1.52], [1.52, -1.52], [-1.52, 1.52], [1.52, 1.52], [0, -1.52], [0, 1.52], [1.52, 0]]) post(x, z);
  // Stair-side posts stay at the top only, leaving the middle gap open
  post(-1.52, -1.52); post(-1.52, 1.52);
  for (const y of [height + 0.52, height + 0.92]) {
    beam(-1.52, y, -1.52, 1.52, y, -1.52);
    beam(-1.52, y, 1.52, 1.52, y, 1.52);
    beam(1.52, y, -1.52, 1.52, y, 1.52);
  }
  // Stair hand rails: two sloped rails
  const railBottomY = stepRise * 0.55 + 0.92;
  const railTopY = height + 0.92;
  for (const z of [-stepWidth * 0.5 - 0.02, stepWidth * 0.5 + 0.02]) {
    beam(xMin, railBottomY, z, -half, railTopY, z, 0.045);
    beam(xMin, railBottomY - 0.78, z, -half, railTopY - 0.78, z, 0.035);
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const px = xMin + ( -half - xMin) * t;
      const yBase = railBottomY - 0.78 + (railTopY - railBottomY) * t;
      beam(px, yBase, z, px, yBase + 0.78, z, 0.035);
    }
  }
  // A small ember brazier at the top east corner
  add(new THREE.CylinderGeometry(0.16, 0.2, 0.1, 14), metal, 1.15, height + 0.33, -1.15);
  add(new THREE.CylinderGeometry(0.03, 0.035, 0.62, 8), metal, 1.15, height + 0.27, -1.15);
  const emberOrb = add(new THREE.SphereGeometry(0.11, 12, 8), ember, 1.15, height + 0.54, -1.15);
  emberOrb.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.userData.noPick = true; } });
  const brazierLight = new THREE.PointLight(0xffb15c, 2.2, 7.5, 2);
  brazierLight.position.set(1.15, height + 0.65, -1.15);
  group.add(brazierLight);
  state.platformLight = brazierLight;
  const glowGeo = new THREE.PlaneGeometry(1.8, 1.8);
  const glowMat = new THREE.MeshBasicMaterial({ map: chestGoldTexture, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const halo = new THREE.Mesh(glowGeo, glowMat);
  halo.rotation.x = -Math.PI / 2;
  halo.position.set(1.15, height + 0.02, -1.15);
  group.add(halo);
  console.info('[ashen] high platform + stairs at', base.x.toFixed(2), base.z.toFixed(2), 'height', height);
}

function groundHeightAt(px, pz) {
  const p = state.platform;
  if (!p) return 0;
  if (px >= p.x - p.half && px <= p.x + p.half && pz >= p.z - p.half && pz <= p.z + p.half) return p.height;
  const s = p.stairs;
  if (px >= s.xMin && px <= s.xMax && pz >= p.z - s.width * 0.5 && pz <= p.z + s.width * 0.5) {
    return p.height * clamp((px - s.xMin) / s.run, 0, 1);
  }
  return 0;
}

function setupChests() {
  makeChestTextures();
  for (const def of CHEST_DEFS) {
    const base = layoutPoint(def.pos_m);
    const zone = (state.layout.zones || []).find((z) => z.id === def.zone);
    const center = zone ? layoutPoint(zone.center_m) : base;
    const yaw = Math.atan2(center.x - base.x, center.z - base.z);
    const baseY = def.elevated && state.platform ? state.platform.height : 0;
    const model = createChestModel();
    model.group.position.set(base.x, baseY, base.z);
    model.group.rotation.y = yaw;
    model.group.name = def.id;
    state.scene.add(model.group);
    const chest = {
      id: def.id,
      name: def.name,
      def,
      group: model.group,
      lidPivot: model.lidPivot,
      hitMeshes: model.hitMeshes,
      innerGlow: model.innerGlow,
      glow: { group: model.glow, ground: model.ground, groundMat: model.groundMat, beamMat: model.beamMat, beams: model.beams, light: model.light },
      opened: false,
      age: 0,
      lootGiven: false,
      collected: false,
    };
    state.chests.push(chest);
    state.chestById.set(chest.id, chest);
    state.solids.push({ type: 'circle', x: base.x, z: base.z, r: 0.78, yMin: baseY, yMax: baseY + 1.3, tag: 'chest:' + chest.id });
    for (const mesh of chest.hitMeshes) mesh.userData.ashenChestId = chest.id;
  }
  console.info('[ashen] chests', state.chests.length);
}

function rollChestLoot(chest) {
  const total = CHEST_LOOT.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = Math.random() * total;
  for (const entry of CHEST_LOOT) {
    roll -= entry.weight;
    if (roll <= 0) return { id: entry.id, name: ITEMS[entry.id].name, qty: entry.qty || 1 };
  }
  return { id: CHEST_LOOT[0].id, name: ITEMS[CHEST_LOOT[0].id].name, qty: 1 };
}

function chestInRange(chest) {
  if (!chest || !state.playerRoot) return false;
  const pos = chest.group.position;
  const player = state.playerRoot.position;
  if (Math.abs(player.y - pos.y) > 1.9) return false;
  return Math.hypot(player.x - pos.x, player.z - pos.z) <= CHEST_INTERACT_RANGE;
}

function findNearestChest() {
  if (!state.playerRoot) return null;
  let best = null, bestDist = Infinity;
  for (const chest of state.chests) {
    if (chest.opened) continue;
    const pos = chest.group.position;
    const d = Math.hypot(state.playerRoot.position.x - pos.x, state.playerRoot.position.z - pos.z);
    if (d <= CHEST_INTERACT_RANGE && Math.abs(state.playerRoot.position.y - pos.y) <= 1.9 && d < bestDist) {
      best = chest; bestDist = d;
    }
  }
  return best ? { chest: best, distance: bestDist } : null;
}

function openChest(chest) {
  if (!chest || chest.opened) return false;
  chest.opened = true;
  chest.age = 0;
  chest.lootGiven = false;
  chest.innerGlow.visible = true;
  chest.glow.group.visible = true;
  chest.glow.groundMat.opacity = 0;
  chest.glow.beamMat.opacity = 0;
  chest.glow.light.intensity = 0;
  chest.glow.beams.children.forEach((beam) => { beam.material = chest.glow.beamMat; });
  return true;
}

function updateChests(dt) {
  for (const chest of state.chests) {
    if (!chest.opened) continue;
    chest.age += dt;
    const lidT = Math.min(1, chest.age / 0.55);
    const lidEase = lidT * lidT * (3 - 2 * lidT);
    chest.lidPivot.rotation.x = -1.18 * lidEase;
    const t = chest.age;
    if (t < CHEST_GLOW_SECONDS + 0.15) {
      const grow = Math.min(1, t / 0.32);
      const fade = 1 - clamp((t - 1.0) / 1.15, 0, 1);
      const intensity = grow * fade;
      const groundScale = 0.6 + grow * 1.05;
      chest.glow.ground.scale.setScalar(groundScale);
      chest.glow.groundMat.opacity = 0.92 * intensity;
      chest.glow.beamMat.opacity = 0.72 * intensity;
      chest.glow.beams.scale.set(0.8 + 0.35 * grow, 0.5 + 0.65 * grow, 0.8 + 0.35 * grow);
      chest.glow.light.intensity = 8.5 * intensity;
      chest.glow.group.visible = true;
      chest.innerGlow.material.opacity = 0.85;
    } else {
      chest.glow.group.visible = false;
      chest.glow.light.intensity = 0;
      chest.innerGlow.visible = false;
    }
    if (!chest.lootGiven && chest.age >= 0.28) {
      chest.lootGiven = true;
      const loot = rollChestLoot(chest);
      giveItem(loot.id, loot.qty);
      showToast('宝箱开启 · 获得 ' + loot.name + ' ×' + loot.qty + '（按 B 打开背包）', 2600);
    }
  }
}

function setupPicking() {
  state.raycaster = new THREE.Raycaster();
  const meshes = new Set();
  state.mazeScene.traverse((obj) => { if (obj.isMesh) meshes.add(obj); });
  // Label door leaf meshes so a ray hit can be mapped back to its door record.
  for (const door of state.doors.values()) {
    for (const leaf of door.leaves) {
      leaf.node.traverse((obj) => {
        if (!obj.isMesh) return;
        obj.userData.ashenDoorId = door.rec.id;
        meshes.add(obj);
      });
    }
  }
  for (const shard of state.shards) if (shard.hit) meshes.add(shard.hit);
  for (const chest of state.chests) for (const mesh of chest.hitMeshes) meshes.add(mesh);
  state.pickables = Array.from(meshes);
}

/**
 * Textbook 3.9 picking: convert the click (HTML pixel coordinates) to NDC, cast a ray
 * from the camera, and use the nearest hit to map back to a shard or door. Walls and
 * props are part of the raycast set, so pick-through-wall is not possible.
 */
function handlePick(clientX, clientY) {
  if (state.mode !== 'playing' || !state.raycaster) return false;
  const rect = state.renderer.domElement.getBoundingClientRect();
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return false;
  state.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  state.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  state.raycaster.setFromCamera(state.pointerNdc, state.camera);
  const hits = state.raycaster.intersectObjects(state.pickables, false);
  if (!hits.length) return false;
  const obj = hits[0].object;
  const shardIndex = obj.userData.ashenShardIndex;
  if (shardIndex != null) {
    const shard = state.shards[shardIndex];
    if (!shard || shard.collected) return false;
    const distance = Math.hypot(state.playerRoot.position.x - shard.position.x, state.playerRoot.position.z - shard.position.z);
    if (distance > SHARD_PICK_RANGE) {
      showToast('距离太远，靠近核心后再点击拾取');
      return false;
    }
    collectShard(shard);
    return true;
  }
  const chestId = obj.userData.ashenChestId;
  if (chestId) {
    const chest = state.chestById.get(chestId);
    if (!chest || chest.opened) return false;
    if (!chestInRange(chest)) {
      showToast('距离太远，靠近宝箱后再打开');
      return false;
    }
    openChest(chest);
    return true;
  }
  const doorId = obj.userData.ashenDoorId;
  if (doorId) {
    const door = state.doors.get(doorId);
    if (!door) return false;
    if (!doorInRange(door)) {
      showToast('距离太远，靠近门后再操作');
      return false;
    }
    interactWithDoor(door);
    return true;
  }
  return false;
}

function collectShard(shard) {
  if (!shard || shard.collected) return;
  shard.collected = true;
  shard.group.visible = false;
  state.shardCount += 1;
  addScore(SHARD_SCORE);
  updateHud();
  const remaining = SHARD_DEFS.length - state.shardCount;
  showToast('取得余烬核心 · ' + shard.def.name + '（+' + SHARD_SCORE + ' 分 · ' + state.shardCount + ' / ' + SHARD_DEFS.length + '）' + (remaining ? '' : ' · 撤离门已解除封锁'), 2800);
}

function updateShards(dt, time) {
  for (const shard of state.shards) {
    if (shard.collected) continue;
    shard.crystal.rotation.y += dt * 1.35;
    shard.crystal.position.y = 1.25 + Math.sin(time * 2.2 + shard.index * 1.7) * 0.07;
    shard.ring.rotation.z += dt * 0.8;
    if (!state.playerRoot) continue;
    const dx = state.playerRoot.position.x - shard.position.x;
    const dz = state.playerRoot.position.z - shard.position.z;
    if (dx * dx + dz * dz < 1.45 * 1.45) collectShard(shard);
  }
}

function nearestEvacGate() {
  if (!state.layout || !state.playerRoot) return null;
  let best = null, bestDist = Infinity;
  for (const rec of state.layout.interactive_doors) {
    if (rec.group !== 'phase3_evac') continue;
    const center = rec.interaction && rec.interaction.center_m ? layoutPoint(rec.interaction.center_m) : layoutPoint(rec.portal.center_m);
    const dist = Math.hypot(state.playerRoot.position.x - center.x, state.playerRoot.position.z - center.z);
    if (dist < bestDist) { best = { rec, center, dist }; bestDist = dist; }
  }
  return best;
}

function nextObjectiveTarget() {
  if (!state.playerRoot) return null;
  if (state.shardCount < SHARD_DEFS.length) {
    const shard = state.shards.find((item) => !item.collected);
    if (shard) {
      const distance = Math.hypot(state.playerRoot.position.x - shard.position.x, state.playerRoot.position.z - shard.position.z);
      return { position: shard.position, label: '下一枚核心 · ' + Math.round(distance) + ' m', title: shard.def.name };
    }
  }
  const gate = nearestEvacGate();
  if (gate) return { position: gate.center, label: gate.rec.name_zh + ' · ' + Math.round(gate.dist) + ' m', title: gate.rec.name_zh };
  return null;
}

function updateObjectiveUi() {
  const total = SHARD_DEFS.length;
  let title = '搜集余烬核心';
  let detail = '';
  let nextIndex = state.shards.findIndex((item) => !item.collected);
  if (state.shardCount >= total) {
    title = '撤离灰幕回廊';
    detail = '核心已集齐，撤离门的封锁已经解除。前往最近的撤离门并按 E 或点击完成撤离。';
  } else if (state.shardCount === 0) {
    detail = '先找到匠坊院，打开铁门，在露天锻炉旁取出第一枚核心。跟着光柱前进。';
  } else if (state.shardCount === 1) {
    detail = '从匠坊院东拱门进入南侧回廊，沿长廊继续向南。';
  } else if (state.shardCount === 2) {
    detail = '前方回廊尽头还有最后一枚核心，取回后即可开启撤离门。';
  } else {
    detail = '继续沿回廊寻找下一枚核心。';
  }
  ui.objectiveTitle.textContent = title;
  ui.objectiveDetail.textContent = detail;
  ui.shardCounter.textContent = state.shardCount + ' / ' + total;
  ui.doorCounter.textContent = String(state.openedDoors.size);
  for (let i = 0; i < ui.shardDots.length; i++) ui.shardDots[i].classList.toggle('on', i < state.shardCount);
  if (nextIndex < 0) nextIndex = total;
}

function updateObjectiveDistance() {
  if (!state.playerRoot) return;
  const target = nextObjectiveTarget();
  if (!target) {
    if (ui.objectiveDistance) ui.objectiveDistance.textContent = '直线距离 -- m';
    return;
  }
  const dx = target.position.x - state.playerRoot.position.x;
  const dz = target.position.z - state.playerRoot.position.z;
  const distance = Math.hypot(dx, dz);
  const label = state.shardCount < SHARD_DEFS.length ? '下一枚余烬核心' : '撤离门';
  if (ui.objectiveDistance) ui.objectiveDistance.textContent = label + ' · 直线 ' + Math.round(distance) + ' m';
}

function itemCount(id) {
  return Number(state.inventory[id] || 0);
}

function renderInventoryUi() {
  if (ui.hotbarLabel) {
    const selectedId = state.hotbar[state.hotbarSelected];
    ui.hotbarLabel.textContent = selectedId ? ITEMS[selectedId].name + ' · 快捷道具' : '快捷道具 · 空';
  }
  ui.hotbarSlots.forEach((el, index) => {
    const itemId = state.hotbar[index];
    el.classList.toggle('selected', index === state.hotbarSelected);
    el.setAttribute('aria-pressed', index === state.hotbarSelected ? 'true' : 'false');
    const content = el.querySelector('.slot-content');
    if (!content) return;
    if (itemId && ITEMS[itemId]) {
      content.innerHTML = ITEMS[itemId].icon + '<span class="slot-count">×' + itemCount(itemId) + '</span>';
      el.title = ITEMS[itemId].name + ' ×' + itemCount(itemId);
    } else {
      content.innerHTML = '<span class="hotbar-empty">空</span>';
      el.title = '';
    }
  });
  if (ui.backpackHotbar) {
    ui.backpackHotbar.innerHTML = state.hotbar.map((itemId, index) => {
      const head = '<strong>槽位 ' + (index + 1) + (index === state.hotbarSelected ? ' · 当前' : '') + '</strong>';
      if (!itemId || !ITEMS[itemId]) return '<div class="backpack-item"><span class="bp-meta">' + head + '<span>空</span></span></div>';
      return '<div class="backpack-item"><span class="bp-icon">' + ITEMS[itemId].icon + '</span><span class="bp-meta">' + head + '<span>' + ITEMS[itemId].name + ' ×' + itemCount(itemId) + '</span></span></div>';
    }).join('');
  }
  if (ui.backpackItems) {
    const owned = Object.keys(ITEMS).filter((id) => itemCount(id) > 0);
    if (!owned.length) {
      ui.backpackItems.innerHTML = '<div class="backpack-empty">背包还是空的。打开宝箱可以找到道具。</div>';
    } else {
      ui.backpackItems.innerHTML = owned.map((id) => {
        const item = ITEMS[id];
        return '<button type="button" class="backpack-item" data-item="' + id + '"><span class="bp-icon">' + item.icon + '</span><span class="bp-meta"><strong>' + item.name + ' ×' + itemCount(id) + '</strong><span>' + item.description + '</span></span></button>';
      }).join('');
      ui.backpackItems.querySelectorAll('button[data-item]').forEach((button) => {
        button.addEventListener('click', () => assignItemToHotbar(button.dataset.item));
      });
    }
  }
}

function assignItemToHotbar(id) {
  if (!ITEMS[id] || itemCount(id) <= 0) return;
  const target = state.hotbarSelected;
  if (state.hotbar[target] === id) {
    showToast(ITEMS[id].name + ' 已经在快捷栏 ' + (target + 1), 1400);
    return;
  }
  const existing = state.hotbar.indexOf(id);
  state.hotbar[target] = id;
  if (existing >= 0 && existing !== target) state.hotbar[existing] = null;
  renderInventoryUi();
  showToast(ITEMS[id].name + ' → 快捷栏 ' + (target + 1), 1400);
}

function giveItem(id, quantity = 1) {
  if (!ITEMS[id]) return false;
  const before = itemCount(id);
  state.inventory[id] = before + quantity;
  if (before === 0 && !state.hotbar.includes(id)) {
    const free = state.hotbar.indexOf(null);
    if (free >= 0) state.hotbar[free] = id;
  }
  renderInventoryUi();
  showToast('获得道具 · ' + ITEMS[id].name + ' ×' + quantity + '（按 B 打开背包）', 2300);
  return true;
}

function selectHotbar(slot) {
  if (!Number.isInteger(slot) || slot < 0 || slot > 3) return;
  state.hotbarSelected = slot;
  renderInventoryUi();
  const id = state.hotbar[slot];
  if (state.mode === 'playing') {
    showToast(id ? '快捷栏 ' + (slot + 1) + ' · ' + ITEMS[id].name + ' ×' + itemCount(id) : '快捷栏 ' + (slot + 1) + ' 为空', 1300);
  }
}

function openBackpack() {
  if (state.mode !== 'playing') return;
  state.mode = 'inventory';
  state.keys.clear();
  state.dragging = false;
  state.pointerId = null;
  ui.stage.classList.remove('dragging');
  setHidden(ui.prompt, true);
  renderInventoryUi();
  setHidden(ui.backpack, false);
  ui.backpackCloseButton?.focus({ preventScroll: true });
}

function closeBackpack() {
  if (state.mode !== 'inventory') return;
  setHidden(ui.backpack, true);
  state.mode = 'playing';
  state.lastTime = performance.now();
  state.lastHudUpdate = 0;
}

function toggleBackpack() {
  if (state.mode === 'inventory') closeBackpack();
  else if (state.mode === 'playing') openBackpack();
}

function addScore(points) {
  if (!Number.isFinite(points)) return;
  state.score += points;
  if (ui.scoreCounter) ui.scoreCounter.textContent = String(state.score);
}

function refreshTimerDisplay() {
  const remaining = Math.max(0, TIME_LIMIT - state.elapsed);
  ui.timer.textContent = fmtTime(remaining);
  ui.timer.classList.toggle('urgent', remaining <= 30);
}

function updateHud() {
  if (ui.scoreCounter) ui.scoreCounter.textContent = String(state.score);
  updateObjectiveUi();
  updateObjectiveDistance();
  refreshTimerDisplay();
}

/* ---------- win / extraction ---------- */
function beginExtraction(door) {
  if (state.mode !== 'playing') return;
  if (state.shardCount < SHARD_DEFS.length) return;
  setDoorOpen(door.rec.id, true, { force: true });
  state.mode = 'extracting';
  state.extractionDoorId = door.rec.id;
  state.extractionTimer = 0;
  state.keys.clear();
  setHidden(ui.pause, true);
  ui.prompt.hidden = true;
  showToast('撤离门正在开启 · 穿过灰幕…', 1600);
  if (state.locomotion) {
    const loco = state.actions[state.locomotion];
    if (loco) loco.fadeOut(0.25);
    state.locomotion = null;
  }
}

function showVictory() {
  if (state.victoryShown) return;
  state.victoryShown = true;
  state.mode = 'won';
  let timeBonus = 0;
  if (!state.scoreApplied) {
    state.scoreApplied = true;
    timeBonus = Math.max(0, Math.floor(TIME_LIMIT - state.elapsed)) * TIME_BONUS_PER_SECOND;
    addScore(EXTRACTION_SCORE + timeBonus);
    state.finalScore = state.score;
  }
  const doorRec = state.extractionDoorId ? state.layout.interactive_doors.find((d) => d.id === state.extractionDoorId) : null;
  ui.winScore.textContent = String(state.finalScore || state.score);
  ui.winTime.textContent = fmtTime(state.elapsed);
  ui.winShards.textContent = state.shardCount + ' / ' + SHARD_DEFS.length;
  ui.winDoors.textContent = String(state.openedDoors.size);
  if (ui.winCopy) {
    ui.winCopy.textContent = (doorRec ? doorRec.name_zh + '在身后合拢。' : '灰幕在身后合拢。') + '余烬的核心仍在长廊里微微发亮。撤离奖励 +' + EXTRACTION_SCORE + '，剩余时间奖励 +' + timeBonus + '。';
  }
  ui.prompt.hidden = true;
  setHidden(ui.win, false);
  const replay = ui.replayButton; if (replay) replay.focus({ preventScroll: true });
}

function triggerLose() {
  if (state.mode !== 'playing') return;
  state.mode = 'lost';
  state.elapsed = TIME_LIMIT;
  state.keys.clear();
  state.dragging = false;
  state.pointerId = null;
  state.pointerMoved = false;
  ui.stage.classList.remove('dragging');
  ui.prompt.hidden = true;
  if (state.locomotion) {
    const loco = state.actions[state.locomotion];
    if (loco) loco.fadeOut(0.2);
    state.locomotion = null;
  }
  if (state.attacking) {
    state.attacking = false;
    if (state.attackAction) state.attackAction.fadeOut(0.15);
    state.attackAction = null;
  }
  if (ui.loseCopy) ui.loseCopy.textContent = '撤离窗口已经关闭，灰幕重新吞没了长廊。下一次，要在倒计时结束前离开。';
  ui.loseScore.textContent = String(state.score);
  ui.loseShards.textContent = state.shardCount + ' / ' + SHARD_DEFS.length;
  ui.loseDoors.textContent = String(state.openedDoors.size);
  refreshTimerDisplay();
  setHidden(ui.lose, false);
  ui.retryButton?.focus({ preventScroll: true });
}

/* ---------- pause ---------- */
function pauseGame() {
  if (state.mode !== 'playing') return;
  state.mode = 'paused';
  state.keys.clear();
  state.dragging = false;
  ui.stage.classList.remove('dragging');
  setHidden(ui.pause, false);
  setHidden(ui.prompt, true);
  if (ui.resumeButton) ui.resumeButton.focus({ preventScroll: true });
}
function resumeGame() {
  if (state.mode !== 'paused') return;
  state.mode = 'playing';
  setHidden(ui.pause, true);
  state.lastTime = performance.now();
}
ui.resumeButton?.addEventListener('click', resumeGame);
ui.replayButton?.addEventListener('click', () => window.location.reload());
ui.retryButton?.addEventListener('click', () => window.location.reload());
ui.backpackCloseButton?.addEventListener('click', closeBackpack);
ui.hotbarSlots.forEach((el, index) => el.addEventListener('click', () => selectHotbar(index)));

/* ---------- input ---------- */
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
function bindInput() {
  window.addEventListener('keydown', (event) => {
    if (event.repeat) {
      if (MOVE_KEYS.has(event.code)) event.preventDefault();
      return;
    }
    if (state.mode === 'inventory') {
      if (event.code === 'Escape' || event.code === 'KeyB') {
        event.preventDefault();
        closeBackpack();
      }
      return;
    }
    if (event.code === 'Escape') {
      event.preventDefault();
      if (state.mode === 'paused') resumeGame();
      else if (state.mode === 'playing') pauseGame();
      return;
    }
    if (state.mode !== 'playing') return;
    if (event.code === 'KeyZ') {
      event.preventDefault();
      toggleView();
      return;
    }
    if (event.code === 'KeyB') {
      event.preventDefault();
      openBackpack();
      return;
    }
    if (/^Digit[1-4]$/.test(event.code)) {
      event.preventDefault();
      selectHotbar(Number(event.code.slice(-1)) - 1);
      return;
    }
    if (event.code === 'KeyE') {
      event.preventDefault();
      interact();
      return;
    }
    if (event.code === 'KeyF') {
      event.preventDefault();
      if (!castEmberSpell()) showToast('余烬法术尚未就绪');
      return;
    }
    if (MOVE_KEYS.has(event.code)) {
      event.preventDefault();
      state.keys.add(event.code);
    }
  });
  window.addEventListener('keyup', (event) => {
    state.keys.delete(event.code);
  });
  window.addEventListener('blur', () => {
    state.keys.clear();
    state.dragging = false;
    state.pointerId = null;
    ui.stage.classList.remove('dragging');
  });
  window.addEventListener('contextmenu', (event) => {
    if (event.target === state.renderer?.domElement) event.preventDefault();
  });

  const dom = state.renderer.domElement;
  dom.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || state.mode !== 'playing') return;
    state.dragging = true;
    state.pointerId = event.pointerId;
    state.lastPointerX = event.clientX;
    state.lastPointerY = event.clientY;
    state.pointerStartX = event.clientX;
    state.pointerStartY = event.clientY;
    state.pointerStartTime = performance.now();
    state.pointerMoved = false;
    dom.setPointerCapture?.(event.pointerId);
    ui.stage.classList.add('dragging');
    state.renderer.domElement.focus?.();
  });
  dom.addEventListener('pointermove', (event) => {
    if (!state.dragging || event.pointerId !== state.pointerId || state.mode !== 'playing') return;
    const dx = event.clientX - state.lastPointerX;
    const dy = event.clientY - state.lastPointerY;
    state.lastPointerX = event.clientX;
    state.lastPointerY = event.clientY;
    if (Math.hypot(event.clientX - state.pointerStartX, event.clientY - state.pointerStartY) > 5) state.pointerMoved = true;
    const sens = Number(settings.sensitivity) || 1;
    state.yaw -= dx * 0.0026 * sens;
    if (state.viewMode === 'first') {
      state.fpPitch = clamp(state.fpPitch - dy * 0.0021 * sens, -1.15, 1.15);
    } else {
      state.pitch = clamp(state.pitch + dy * 0.0021 * sens, 0.055, 0.92);
    }
  });
  const stopDrag = (event) => {
    if (event && state.pointerId != null && event.pointerId !== state.pointerId) return;
    state.dragging = false;
    state.pointerId = null;
    ui.stage.classList.remove('dragging');
  };
  dom.addEventListener('pointerup', (event) => {
    if (state.pointerId != null && event.pointerId !== state.pointerId) return;
    const dx = event.clientX - state.pointerStartX;
    const dy = event.clientY - state.pointerStartY;
    const isClick = !state.pointerMoved && Math.hypot(dx, dy) <= 5 && performance.now() - state.pointerStartTime <= 650;
    const x = event.clientX, y = event.clientY;
    stopDrag(event);
    if (isClick) handlePick(x, y);
  });
  dom.addEventListener('pointercancel', stopDrag);
  dom.addEventListener('lostpointercapture', stopDrag);
  dom.addEventListener('wheel', (event) => {
    if (state.mode !== 'playing') return;
    event.preventDefault();
    if (state.viewMode === 'first') return;
    state.camDist = clamp(state.camDist + Math.sign(event.deltaY) * 0.28, 3.1, 7.6);
  }, { passive: false });

  window.addEventListener('visibilitychange', () => {
    if (document.hidden && state.mode === 'playing') pauseGame();
  });
}

function tryMove(dx, dz) {
  const root = state.playerRoot;
  if (!root) return;
  const distance = Math.hypot(dx, dz);
  if (distance <= 1e-6) return;
  const steps = Math.max(1, Math.ceil(distance / 0.12));
  const sx = dx / steps, sz = dz / steps;
  const tryCandidate = (nx, nz) => {
    const targetY = groundHeightAt(nx, nz);
    if (targetY - state.playerGroundY > 0.5) return false;
    if (state.playerGroundY - targetY > 0.5) return false;
    if (collidesAt(nx, nz, PLAYER_RADIUS, state.playerGroundY)) return false;
    root.position.x = nx;
    root.position.z = nz;
    state.playerGroundY = targetY;
    root.position.y = targetY;
    return true;
  };
  for (let i = 0; i < steps; i++) {
    if (tryCandidate(root.position.x + sx, root.position.z + sz)) continue;
    if (tryCandidate(root.position.x + sx, root.position.z)) continue;
    if (tryCandidate(root.position.x, root.position.z + sz)) continue;
    break;
  }
}

/* ---------- camera & player update ---------- */
function updatePlayer(dt) {
  const root = state.playerRoot;
  if (!root) return;
  const keys = state.keys;
  if (keys.has('ArrowLeft')) state.yaw += dt * 1.65;
  if (keys.has('ArrowRight')) state.yaw -= dt * 1.65;
  if (state.viewMode === 'first') {
    if (keys.has('ArrowUp')) state.fpPitch = clamp(state.fpPitch + dt * 1.05, -1.15, 1.15);
    if (keys.has('ArrowDown')) state.fpPitch = clamp(state.fpPitch - dt * 1.05, -1.15, 1.15);
  } else {
    if (keys.has('ArrowUp')) state.pitch = clamp(state.pitch - dt * 1.05, 0.055, 0.92);
    if (keys.has('ArrowDown')) state.pitch = clamp(state.pitch + dt * 1.05, 0.055, 0.92);
  }

  let forward = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  let strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  const moving = forward !== 0 || strafe !== 0;
  state.running = moving && (keys.has('ShiftLeft') || keys.has('ShiftRight'));

  if (moving) {
    const fx = -Math.sin(state.yaw), fz = -Math.cos(state.yaw);
    const rx = Math.cos(state.yaw), rz = -Math.sin(state.yaw);
    let mx = fx * forward + rx * strafe;
    let mz = fz * forward + rz * strafe;
    const len = Math.hypot(mx, mz) || 1;
    mx /= len; mz /= len;
    const speed = state.running ? RUN_SPEED : WALK_SPEED;
    const bx = root.position.x, bz = root.position.z;
    tryMove(mx * speed * dt, mz * speed * dt);
    const movedX = root.position.x - bx, movedZ = root.position.z - bz;
    state.moving = Math.hypot(movedX, movedZ) > 0.0005;
    if (state.moving) {
      const targetFacing = Math.atan2(movedX, movedZ);
      state.facing += angleDelta(state.facing, targetFacing) * Math.min(1, dt * 12);
      root.rotation.y = state.facing;
    }
  } else {
    state.moving = false;
  }

  if (!state.attacking) {
    finishAttackIfDue();
    const loco = state.moving ? (state.running ? 'run' : 'walk') : 'idle';
    playLocomotion(loco);
  } else {
    finishAttackIfDue();
  }
  state.playerGroundY = groundHeightAt(root.position.x, root.position.z);
  root.position.y = state.playerGroundY;
}

function updateCamera(dt) {
  if (!state.playerRoot) return;
  if (state.viewMode === 'first') {
    const p = state.playerRoot.position;
    state.camera.position.set(p.x, p.y + FIRST_PERSON_EYE, p.z);
    state.camera.rotation.order = 'YXZ';
    state.camera.rotation.set(state.fpPitch, state.yaw, 0);
    state.cameraSnap = false;
    return;
  }
  const target = new THREE.Vector3(state.playerRoot.position.x, state.playerRoot.position.y + 1.35, state.playerRoot.position.z);
  const dir = new THREE.Vector3(
    Math.sin(state.yaw) * Math.cos(state.pitch),
    Math.sin(state.pitch),
    Math.cos(state.yaw) * Math.cos(state.pitch)
  );
  let allowed = state.camDist;
  for (let d = 1.35; d <= state.camDist; d += 0.22) {
    const y = target.y + dir.y * d;
    if (y > 5.2) break;
    const x = target.x + dir.x * d;
    const z = target.z + dir.z * d;
    if (collidesAt(x, z, 0.13, y)) {
      allowed = Math.max(1.05, d - 0.32);
      break;
    }
  }
  state.camDistCurrent = THREE.MathUtils.damp(state.camDistCurrent, allowed, 14, dt);
  const desired = target.clone().addScaledVector(dir, state.camDistCurrent);
  if (state.cameraSnap) {
    state.camera.position.copy(desired);
    state.camera.lookAt(target);
    state.cameraSnap = false;
  } else {
    state.camera.position.lerp(desired, 1 - Math.exp(-dt * 15));
    state.camera.lookAt(target);
  }
}

/* ---------- frame loop ---------- */
function frame(now) {
  if (!state.ready) return;
  const dtRaw = (now - state.lastTime) / 1000;
  state.lastTime = now;
  const dt = clamp(Number.isFinite(dtRaw) ? dtRaw : 0, 0, 0.05);
  if (state.mode === 'playing') {
    if (state.elapsed >= TIME_LIMIT) {
      triggerLose();
    } else {
      state.elapsed += dt;
      updatePlayer(dt);
      updateDoors(dt);
      if (state.mixer) state.mixer.update(dt);
      updateShards(dt, state.elapsed);
      updateChests(dt);
      updatePrompt();
      positionSun();
      if (now - state.lastHudUpdate > 180) {
        refreshTimerDisplay();
        updateObjectiveDistance();
        state.lastHudUpdate = now;
      }
    }
  } else if (state.mode === 'extracting' || state.mode === 'won') {
    state.elapsed += state.mode === 'extracting' ? dt : 0;
    updateDoors(dt);
    updateChests(dt);
    if (state.mixer) state.mixer.update(dt);
    if (state.mode === 'extracting') {
      state.extractionTimer += dt;
      if (state.extractionTimer > 1.15) showVictory();
    }
    positionSun();
  } else if (state.mode === 'paused' || state.mode === 'lost' || state.mode === 'inventory') {
    // keep the current frame; do not advance simulation time
  }
  if (state.mode !== 'paused' && state.mode !== 'loading' && state.mode !== 'lost') {
    updateAsh(dt);
    updateSpells(dt);
  }
  updateCamera(dt);
  updateEnvironment(state.environment, dt, state.elapsed);
  state.renderer.render(state.scene, state.camera);

  // simple adaptive resolution guard: if this host is struggling, lower the internal resolution once.
  if (state.mode === 'playing' && state.frameCount < 2000) {
    state.frameTime += dt;
    state.frameCount += 1;
    if (state.frameCount >= 110) {
      const avg = state.frameTime / state.frameCount;
      if (settings.quality === 'auto' && !state.lowFpsNoted && avg > 0.031 && state.pixelRatio > 1) {
        state.lowFpsNoted = true;
        state.pixelRatio = 1;
        state.renderer.setPixelRatio(1);
        state.renderer.setSize(window.innerWidth, window.innerHeight, false);
      }
      state.frameTime = 0;
      state.frameCount = 0;
    }
  }
}

/* ---------- init / public debug API ---------- */
async function init() {
  initRenderer();
  bindInput();
  const assets = await loadAssets();
  setupMaze(assets.maze);
  setupStaticColliders();
  setupHero(assets.hero);
  setupDoors(state.mazeScene);
  setupShards();
  makeChestTextures();
  setupPlatform();
  setupChests();
  setupPicking();
  createAshParticles();
  state.environment = setupEnvironment({ scene: state.scene, layout: state.layout, mazeScene: state.mazeScene, renderer: state.renderer, cellM: CELL_M });
  positionSun(true);
  state.lastTime = performance.now();
  state.mode = 'playing';
  state.ready = true;
  setHidden(ui.loader, true);
  setHidden(ui.hud, false);
  updateViewVisuals();
  renderInventoryUi();
  updateHud();
  updateCamera(0.016);
  state.renderer.setAnimationLoop(frame);

  window.__ashen = {
    get ready() { return state.ready; },
    get mode() { return state.mode; },
    get viewMode() { return state.viewMode; },
    get layout() { return state.layout; },
    get scene() { return state.scene; },
    get camera() { return state.camera; },
    get renderer() { return state.renderer; },
    get player() { return { x: state.playerRoot.position.x, y: state.playerRoot.position.y, z: state.playerRoot.position.z }; },
    listShards() { return state.shards.map((s) => ({ index: s.index, cell: s.def.cell, name: s.def.name, collected: s.collected, position: { x: s.position.x, z: s.position.z } })); },
    listDoors() { return Array.from(state.doors.values()).map((d) => ({ id: d.rec.id, name: d.rec.name_zh, group: d.rec.group, open: d.open, raw: d.raw, target: d.target, leaves: d.leaves.length })); },
    nearestDoor() { const d = findNearestDoor(); return d ? d.rec.id : null; },
    prompt() { return state.promptText; },
    teleportBlender(x, y) { const px = x * MAZE_SCALE_XZ, pz = -y * MAZE_SCALE_XZ; const gy = groundHeightAt(px, pz); state.playerRoot.position.set(px, gy, pz); state.playerGroundY = gy; state.sunTargetLast.set(999, 0, 999); updateCamera(0.016); },
    teleportCell(cx, cy) { const px = (cx + 0.5) * CELL_M, pz = -(cy + 0.5) * CELL_M; const gy = groundHeightAt(px, pz); state.playerRoot.position.set(px, gy, pz); state.playerGroundY = gy; state.sunTargetLast.set(999, 0, 999); },
    openDoor(id, open = true, force = false) { const ok = setDoorOpen(id, open, { force }); if (ok) updateHud(); return ok; },
    interact() { interact(); return true; },
    collectShard(index) { collectShard(state.shards[index]); return state.shardCount; },
    collectAll() { for (const s of state.shards) collectShard(s); return state.shardCount; },
    castSpell() { return castEmberSpell(); },
    pickAt(x, y) { return handlePick(x, y); },
    setView(mode) { return toggleView(mode); },
    giveItem(id, quantity = 1) { return giveItem(id, quantity); },
    selectHotbar(slot) { selectHotbar(slot); return state.hotbarSelected; },
    getInventory() { return { counts: { ...state.inventory }, hotbar: [...state.hotbar], selected: state.hotbarSelected }; },
    listChests() { return state.chests.map((c) => ({ id: c.id, name: c.name, pos_m: c.def.pos_m, opened: c.opened, lootGiven: c.lootGiven, world: { x: c.group.position.x, y: c.group.position.y, z: c.group.position.z } })); },
    listTorches() { if (!state.environment) return []; return state.environment.torches.map((t) => { const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(t.group.quaternion); return { x: t.group.position.x, z: t.group.position.z, nx: normal.x, nz: normal.z }; }); },
    getPlatform() { return state.platform; },
    setTimeLeft(seconds) { const left = Math.max(0, Number(seconds) || 0); state.elapsed = clamp(TIME_LIMIT - left, 0, TIME_LIMIT); updateHud(); return TIME_LIMIT - state.elapsed; },
    projectShard(index) {
      const shard = state.shards[index];
      if (!shard || shard.collected) return null;
      state.camera.updateMatrixWorld();
      shard.crystal.updateWorldMatrix(true, false);
      const pos = new THREE.Vector3();
      shard.crystal.getWorldPosition(pos);
      const ndc = pos.clone().project(state.camera);
      const rect = state.renderer.domElement.getBoundingClientRect();
      return { x: rect.left + (ndc.x * 0.5 + 0.5) * rect.width, y: rect.top + (-ndc.y * 0.5 + 0.5) * rect.height, ndc: { x: ndc.x, y: ndc.y, z: ndc.z } };
    },
    setCamera(yaw, pitch, dist) { if (Number.isFinite(yaw)) state.yaw = yaw; if (Number.isFinite(pitch)) state.pitch = clamp(pitch, 0.055, 0.92); if (Number.isFinite(dist)) state.camDist = clamp(dist, 3.1, 7.6); },
    getStats() {
      const info = state.renderer.info.render;
      return { calls: info.calls, triangles: info.triangles, points: info.points, lines: info.lines, elapsed: state.elapsed, shards: state.shardCount, openedDoors: state.openedDoors.size, mode: state.mode, spells: state.spells.length, ash: !!state.ash, score: state.score, timeLeft: Math.max(0, TIME_LIMIT - state.elapsed), pickables: state.pickables.length, viewMode: state.viewMode, chestsOpened: state.chests.filter((c) => c.opened).length, solids: state.solids.length, inventory: { ...state.inventory }, hotbar: [...state.hotbar], selected: state.hotbarSelected, torches: state.environment ? state.environment.torches.length : 0, ivyLeaves: state.environment && state.environment.ivy ? state.environment.ivy.leaves : 0, wallTextures: state.environment && state.environment.wallTextures ? state.environment.wallTextures.replaced.length : 0 }; 
    },
    getTarget() { return nextObjectiveTarget(); },
  };
  window.__ashenReady = true;
  if (new URLSearchParams(location.search).has('qa')) console.info('[ashen] qa mode');
}

init().catch((error) => {
  console.error(error);
  state.mode = 'error';
  ui.loaderDetail.textContent = '载入失败，请确认本地服务器正在运行并刷新重试。';
  if (ui.loaderError) {
    ui.loaderError.textContent = (error && error.message) ? error.message : String(error);
    ui.loaderError.hidden = false;
  }
});
