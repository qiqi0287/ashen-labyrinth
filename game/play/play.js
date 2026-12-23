import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { setupEnvironment, updateEnvironment } from './environment.js';
import { SEALED_ARMORY_ROOMS, EXTRA_GATE_ZONES, PASS_THROUGH_DOOR_IDS } from './sealedRooms.js';
import { loadCharacterPreset, getSelectedCharacter, characterOverlayKey } from '../characters/presetStore.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { setupNightSky, updateNightSky, computeMoonDirection, NIGHT_CYCLE_SECONDS } from './nightSky.js';
import { setupCoreTower, coreTowerHeightAt, CORE_TOWER, CORE_TOWER_TOP_Y } from './coreTower.js';
import { createMonsterSystem } from './monsters.js';
import { createBubbleMaterial, createBubbleMesh, setBubbleTime, createBubbleBurst } from './bubble.js';
import * as GameAudio from './audio.js';

/* 灰幕回廊 · 余烬试炼
 * 浏览器端 WebGL 小游戏：Dania v4 HQ 角色 + DaniaMaze_v2 迷宫。
 * 所有三维渲染（阴影、蒙皮、粒子等）都在运行游戏的这台主机上计算，不依赖服务器渲染。
 */

const MAZE_GLB_URL = new URL('../../tools/dania-maze/DaniaMaze_v2.glb', import.meta.url).href;
const LAYOUT_URL = new URL('../../tools/dania-maze/data/maze_layout_v2.json', import.meta.url).href;
const DANIA_GLB_URL = new URL('../../tools/dania-tripo/export/DaniaTripo_Game_v4_1_HQ.glb', import.meta.url).href;
const ROBOT_GLB_URL = new URL('../assets/models/RobotExpressive.glb', import.meta.url).href;
const BLONDE_HAT_GLB_URL = new URL('../assets/models/characters/blonde_hat.glb', import.meta.url).href;
const ITEMS_DATA_URL = new URL('../data/items.json', import.meta.url).href;
const LOOT_DATA_URL = new URL('../data/loot_tables.json', import.meta.url).href;
const TORCH_DATA_URL = new URL('../data/torch_placements.json', import.meta.url).href;
const MONSTERS_DATA_URL = new URL('../data/monsters.json', import.meta.url).href;
const PLAYABLE_CHARACTERS = {
  dania: {
    id: 'dania', name: '达妮娅', label: 'Dania · v4.1 HQ',
    url: DANIA_GLB_URL, weapon: true, targetHeight: null,
    weaponKind: 'staff', weaponName: '烬光法杖', weaponSubtitle: '法杖 · 右手',
    skill: { id: 'bubble', name: '水泡禁锢', attackClips: ['StaffAttack', 'Cast'] },
  },
  robot: {
    id: 'robot', name: '示例机器人', label: 'RobotExpressive · CC0',
    url: ROBOT_GLB_URL, weapon: false, targetHeight: 1.68,
  },
  blonde: {
    id: 'blonde', name: '菲八', label: '通用基础骨骼 · 黄色头发 / 白色礼帽',
    url: new URL('../assets/models/characters/blonde.glb', import.meta.url).href, weapon: true, targetHeight: null,
    weaponKind: 'hat', weaponName: '礼帽', weaponSubtitle: '投掷礼帽 · 右手', hatUrl: BLONDE_HAT_GLB_URL,
    skill: { id: 'hat', name: '回旋礼帽', attackClips: ['HatThrow'] },
  },
  mint: {
    id: 'mint', name: '糯糯', label: '通用基础骨骼 · 薄荷发 / 红色衣服',
    url: new URL('../assets/models/characters/mint.glb', import.meta.url).href, weapon: false, targetHeight: null,
  },
  ram: {
    id: 'ram', name: '牛马', label: '通用基础骨骼 · 牛马',
    url: new URL('../assets/models/characters/ram.glb', import.meta.url).href, weapon: false, targetHeight: null,
    skill: { id: 'charge', name: '蛮牛冲撞', attackClips: ['Charge'] },
  },
};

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
const QUERY_FLAGS = new URLSearchParams(location.search);
const DIFFICULTY_OPTIONS = Object.freeze({
  normal: Object.freeze({ id: 'normal', name: '普通', seconds: NIGHT_CYCLE_SECONDS }),
  hard: Object.freeze({ id: 'hard', name: '困难', seconds: 300 }),
});
const REQUESTED_DIFFICULTY = String(QUERY_FLAGS.get('difficulty') || 'normal').toLowerCase();
const DIFFICULTY = DIFFICULTY_OPTIONS[REQUESTED_DIFFICULTY] || DIFFICULTY_OPTIONS.normal;
const TIME_LIMIT = DIFFICULTY.seconds; // normal 10 minutes; hard 5 minutes with otherwise identical content
const FOG_BASE_DENSITY = 0.015;
const FOG_FINAL_DENSITY = 0.040;
const MOON_BASE_INTENSITY = 0.98;
const MOON_CLOUD_MIN = 0.30;
const SHARD_SCORE = 100;
const DOOR_SCORE = 20;
const EXTRACTION_SCORE = 500;
const TIME_BONUS_PER_SECOND = 5;
const SHARD_PICK_RANGE = 3.4;
const SPAWN_CELL = [3, 3];
const SPAWN_B = [18, 18];
const SHARD_DEFS = [
  { cell: [11, 10], name: '匠坊院', itemId: 'ember_core', detail: '打开匠坊院的铁门，在露天锻炉旁找到第一枚核心。' },
  { cell: [16, 16], pos_m: [48, 48], baseY: CORE_TOWER_TOP_Y, name: '核心塔顶', itemId: 'ember_core', detail: '从核心庭院东侧（或绕开封石后的南侧）正门进入扩建后的核心塔，沿两侧石阶登上顶层，取回核心。' },
  { cell: [16, 3], name: '撤离门前', itemId: 'ember_core', detail: '回廊尽头还有最后一枚核心，取回后前往撤离门。' },
];
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const SUN_OFFSET = new THREE.Vector3(-30, 52, 24);
const FIRST_PERSON_EYE = 1.62;
const SETTINGS_KEY = 'ashen.settings';
const DEFAULT_SETTINGS = { defaultView: 'third', sprintMode: 'hold', sensitivity: 1, quality: 'auto', windowMode: 'windowed' };
function readSettings() {
  try {
    const merged = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
    merged.defaultView = merged.defaultView === 'first' ? 'first' : 'third';
    merged.quality = ['auto', 'high', 'balanced'].includes(merged.quality) ? merged.quality : 'auto';
    merged.windowMode = merged.windowMode === 'fullscreen' ? 'fullscreen' : 'windowed';
    merged.sprintMode = merged.sprintMode === 'toggle' ? 'toggle' : 'hold';
    const sens = Number(merged.sensitivity);
    merged.sensitivity = Number.isFinite(sens) ? clamp(sens, 0.5, 2) : 1;
    return merged;
  } catch { return { ...DEFAULT_SETTINGS }; }
}
const settings = readSettings();
const QA_BYPASS_POINTER_LOCK = QUERY_FLAGS.has('qa') || QUERY_FLAGS.has('nolock');
const QA_HOLD_LOADER = QUERY_FLAGS.has('qa') && QUERY_FLAGS.has('holdloader');
const QA_FORCE_BLOOD_MOON = QUERY_FLAGS.has('qa') && QUERY_FLAGS.has('bloodmoon');
// QA pages keep the legacy routes deterministic; monster QA opts in with ?qa&monsters=1.
const MONSTERS_START_ENABLED = !QUERY_FLAGS.has('nomonsters') && (!QUERY_FLAGS.has('qa') || QUERY_FLAGS.get('monsters') === '1');
const MONSTER_VISION_START_VISIBLE = !QUERY_FLAGS.has('novision');
const ITEM_ICONS = {
  eye: '<svg class="slot-icon-eye" viewBox="0 0 64 44" aria-hidden="true"><path d="M3 22C13 6 51 6 61 22 51 38 13 38 3 22Z" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="32" cy="22" r="9" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="32" cy="22" r="3.6" fill="currentColor"/></svg>',
  armor: '<svg class="slot-icon-armor" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 5 52 12v17c0 14-8 23-20 30C20 52 12 43 12 29V12Z" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/><path d="M18 30c5-7 10 6 15-1s9 6 14-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M32 18v22M24 29h16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  flashlight: '<svg class="slot-icon-flashlight" viewBox="0 0 64 64" aria-hidden="true"><path d="M8 27 21 23v18L8 37Z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><rect x="21" y="23" width="27" height="18" rx="4" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M48 27h5M48 33h5M48 39h5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M29 23V15M39 23V15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="34" cy="32" r="4" fill="currentColor"/></svg>',
  core: '<svg class="slot-icon-core" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 6 50 20l-6 30H20l-6-30Z" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/><path d="M32 14 40 22l-3 20H27l-3-20Z" fill="currentColor" opacity=".55"/><path d="M32 6v28M20 20l12 14 12-14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
};
// Loading-screen tips: the first group is paired with the chest scene, the second with the chase scene.
const LOADING_TIP_GROUPS = [
  [
    '每个宝箱只出 1 件且三件等概率：白眼、复活甲或手电筒；7 个宝箱，别漏掉军械室与高台。',
    '白眼：选中后按 R，30 秒内透视余烬核心、房门与撤离门。',
    '复活甲：被动挡下一次死亡，并让你进入 5 秒隐匿。',
    '手电筒：左键或 R 开关，约 20 秒电量；照住希夷 2 秒可驱散。',
    '快捷栏 4 格、背包 3×4 格；按 B 打开行囊，G 丢快捷栏道具。',
    '三枚余烬核心可叠放在同一格；丢弃时每次只丢 1 枚，可暂时摆脱希夷。',
  ],
  [
    '示警机器人靠 70° 扇形视野追人；拐过墙角或关门，断开视线 2 秒就能甩开。',
    '希盲只靠听觉：停止奔跑和交互约 0.5 秒，它就会失去目标；墙挡不住声音。',
    '希夷能穿墙：被攻击、或带着余烬核心进入约 17 m 范围时才会追来；血月时范围扩大。',
    '丢下全部余烬核心可解除希夷的核心索敌；手电筒照满 2 秒能驱散它。',
    '每局 5 只怪物随机刷新：别在开门或开箱时把背后留给希盲。',
    '最后两分钟或集齐三枚核心时血月升起：怪物感知与移速提升，BGM 也会改变。',
  ],
];
let loaderStep = 0;
let loaderTimer = null;
let loaderPresentationStarted = false;
// Loaded from game/data/items.json and game/data/loot_tables.json (data-driven loot store).
let ITEM_DATABASE = {};
let ITEMS = {};
let LOOT_DATA = { tables: {}, chests: { default: 'chest_default' } };
let TORCH_DATA = [];
const CHEST_INTERACT_RANGE = 2.7;
const CHEST_GLOW_SECONDS = 2.2;
const HOTBAR_SIZE = 4;
const BAG_SIZE = 12;
const XRAY_SECONDS = 30;
const BUBBLE_TRAP_BASE_SECONDS = 2.0;
const REVIVE_ARMOR_STEALTH_SECONDS = 5;
const DROP_PICK_RANGE = 3.4;
const BASE_FOV = 52;
const BLIND_FOV = 24;
const BLIND_MOVE_FACTOR = 0.5;
const SKILL_COOLDOWN_SECONDS = 10;
const HAT_RANGE_M = 7.0;
const HAT_LAUNCH_SPEED_MPS = 16.0;
const HAT_RETURN_SPEED_MPS = 14.0;
const HAT_GRAB_TIME = 8 / 30;
const HAT_RELEASE_TIME = 13 / 30;
const HAT_HIT_RADIUS = 0.48;
const HAT_STUN_SECONDS = 0.6;
const CHARGE_SPEED_MULTIPLIER = 2;
const CHARGE_KNOCKBACK_M = 3.4;
const CHARGE_HIT_RADIUS = 0.55;
const CHARGE_STUN_SECONDS = 0.55;
const FLASHLIGHT_RANGE_M = 26;
const FLASHLIGHT_HALF_ANGLE_RAD = 0.34;
const BLOOD_MOON_TRIGGER_SECONDS = 120;
const BLOOD_MOON_WHITE_SET_SECONDS = 14;
const BLOOD_MOON_RISE_SECONDS = 16;
const BLOOD_MOON_FACE_DELAY_SECONDS = 0.8;
const BLOOD_MOON_FACE_REVEAL_SECONDS = 10;
const BLOOD_MOON_SKY_SECONDS = 11;
const BLOOD_MOON_FLOW_SECONDS = 8;
const BLOOD_MOON_WHITE_AZ_OFFSET = -0.13;
const BLOOD_MOON_RED_AZ_OFFSET = 0.14;
const BLOOD_MOON_FACE_AZ_OFFSET = 0.045;
const BLOOD_MOON_FACE_ELEVATION = 0.84;
const BLOOD_MOON_FINAL_ELEVATION = 1.2;
const BLOOD_MOON_WHITE_END_ELEVATION = -0.3;
const BLOOD_MOON_RED_START_ELEVATION = -0.34;
const BLOOD_MOON_FACE_SIZE = [0.58, 0.238];
const BLOOD_MOON_RADIUS = 0.1296;
const BLOOD_MOON_SPEED_MULT = 1.08;
const BLOOD_MOON_SENSE_MULT = { sight: 2.0, hearing: 1.75, ghost: 1.5 };
const BLOOD_BASE_COLORS = {
  background: new THREE.Color(0x04070d),
  fog: new THREE.Color(0x04070d),
  sun: new THREE.Color(0xb4c8ff),
  hemiSky: new THREE.Color(0x8aa3d8),
  hemiGround: new THREE.Color(0x1c1714),
  fill: new THREE.Color(0x6f8bbf),
};
const BLOOD_TINT_COLORS = {
  background: new THREE.Color(0x160305),
  fog: new THREE.Color(0x2a0809),
  sun: new THREE.Color(0xff5a3a),
  hemiSky: new THREE.Color(0xcf4c45),
  hemiGround: new THREE.Color(0x1d0c0c),
  fill: new THREE.Color(0xa8483b),
};
const CHEST_DEFS = [
  { id: 'chest_bell', name: '钟楼院宝箱', zone: 'bell_court', pos_m: [21.0, 67.4] },
  { id: 'chest_workshop', name: '匠坊院宝箱', zone: 'workshop_court', pos_m: [35.8, 29.2] },
  { id: 'chest_quench', name: '淬火井院宝箱', zone: 'quench_court', pos_m: [76.4, 58.8] },
  { id: 'chest_muster', name: '堆场院宝箱', zone: 'muster_yard', pos_m: [71.0, 18.0] },
  { id: 'chest_high', name: '高台宝箱', zone: 'muster_yard', pos_m: [68.6, 18.45], elevated: true },
  { id: 'chest_armory_nw', name: '西北封闭军械室宝箱', zone: 'nw_t2', pos_m: [30.0, 71.2] },
  { id: 'chest_armory_se', name: '东南封闭军械室宝箱', zone: 'se_t2', pos_m: [63.0, 20.8] },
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
  loaderPercent: $('loader-percent'), loaderTipText: $('loader-tip-text'), loaderSlides: Array.from(document.querySelectorAll('.loader-slide')), loaderError: $('loader-error'), hud: $('hud'), objectiveTitle: $('objective-title'),
  objectiveDetail: $('objective-detail'), objectiveDistance: $('objective-distance'), shardDots: Array.from(document.querySelectorAll('#shard-dots i')),
  shardCounter: $('shard-counter'), weaponPanel: $('weapon-panel'), weaponKicker: $('weapon-kicker'), weaponName: $('weapon-name'), weaponSubtitle: $('weapon-subtitle'),
  skillLine: $('skill-line'), skillName: $('skill-name'), skillCooldown: $('skill-cooldown'), skillFill: $('skill-fill'),
  doorCounter: $('door-counter'), scoreCounter: $('score-counter'), timer: $('timer'), difficultyBadge: $('difficulty-badge'), prompt: $('prompt'),
  promptText: $('prompt-text'), promptSkill: $('prompt-skill'), promptSkillLabel: $('prompt-skill-label'), toast: $('toast'), lootPopup: $('loot-popup'), lootPopupItems: $('loot-popup-items'), pause: $('pause'),
  bloodMoonBanner: $('bloodmoon-banner'), bloodMoonHint: $('bloodmoon-hint'),
  lockVeil: $('lock-veil'), xrayStatus: $('xray-status'), xrayTime: $('xray-time'),
  chaseStatus: $('chase-status'), chaseCount: $('chase-count'), stealthStatus: $('stealth-status'), stealthTime: $('stealth-time'),
  backpackToggle: $('backpack-toggle'), backpackToggleBadge: $('backpack-toggle-badge'),
  pauseTabs: Array.from(document.querySelectorAll('.pause-tab')), pausePanes: Array.from(document.querySelectorAll('.pause-pane')),
  pauseSensitivity: $('pause-sensitivity'), pauseSensitivityValue: $('pause-sensitivity-value'),
  pauseDefaultView: $('pause-default-view'), pauseWindowMode: $('pause-window-mode'), pauseQuality: $('pause-quality'), pauseSprintMode: $('pause-sprint-mode'),
  win: $('win'), winTime: $('win-time'), winShards: $('win-shards'), winDoors: $('win-doors'), winScore: $('win-score'),
  winCopy: $('win-copy'), resumeButton: $('resume-button'), replayButton: $('replay-button'),
  lose: $('lose'), loseCopy: $('lose-copy'), loseScore: $('lose-score'), loseShards: $('lose-shards'), loseDoors: $('lose-doors'), retryButton: $('retry-button'),
  hotbarLabel: $('hotbar-label'), hotbarSlots: Array.from(document.querySelectorAll('#hotbar .hotbar-slot')),
  backpack: $('backpack'), backpackHotbar: $('backpack-hotbar'), backpackItems: $('backpack-items'), backpackCloseButton: $('backpack-close'),
  backpackDropZone: $('backpack-drop-zone'), inventoryMenu: $('inventory-menu'), inventoryMenuTitle: $('inventory-menu-title'),
  blindVeil: $('blind-veil'), flashlightStatus: $('flashlight-status'), flashlightTime: $('flashlight-time'), flashlightFill: $('flashlight-fill'),
};
if (ui.difficultyBadge) ui.difficultyBadge.textContent = DIFFICULTY.name;
document.body.classList.toggle('difficulty-hard', DIFFICULTY.id === 'hard');

const state = {
  ready: false,
  mode: 'loading', // loading | playing | paused | inventory | extracting | won | lost
  elapsed: 0,
  viewMode: settings.defaultView === 'first' ? 'first' : 'third',
  fpPitch: 0,
  cameraSnap: true,
  inventory: Object.create(null),
  hotbar: [null, null, null, null],
  bag: [null, null, null, null, null, null, null, null, null, null, null, null],
  hotbarSelected: 0,
  xrayGroup: null,
  xrayActive: false,
  xrayUntil: 0,
  xrayShownSecond: -1,
  xrayShardMarkers: new Map(),
  xrayStyle: 'outline',
  xrayOverlays: [],
  sprintToggled: false,
  sky: null,
  moonDir: new THREE.Vector3(0, 1, 0),
  skyPhase: 0,
  nightProgress: 0,
  bloodMoon: {
    active: false,
    started: false,
    startAt: 0,
    baseAz: 0,
    baseEl: 0,
    whiteMoonDir: new THREE.Vector3(0, 1, 0),
    bloodMoonDir: new THREE.Vector3(0, 1, 0),
    faceDir: new THREE.Vector3(0, 1, 0),
    blood: 0,
    bloodFlow: 0,
    faceReveal: 0,
    cloudReveal: 0,
    whiteMoonOpacity: 1,
    bloodMoonOpacity: 0,
    bloodMoonRadius: BLOOD_MOON_RADIUS,
    faceSize: BLOOD_MOON_FACE_SIZE,
    zenithAnnounced: false,
    buffsApplied: false,
    buffSummary: null,
    lightDir: new THREE.Vector3(0, 1, 0),
    reason: '',
  },
  chests: [],
  chestById: new Map(),
  solids: [],
  playerGroundY: 0,
  characterId: 'dania',
  characterMeta: PLAYABLE_CHARACTERS.dania,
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
  heroMotion: null,
  runBlend: 0,
  attacking: false,
  attackAction: null,
  attackEnd: 0,
  skillReadyAt: 0,
  skillLastUsedAt: 0,
  hatCast: null,
  hatProjectile: null,
  hatModel: null,
  hatSize: null,
  hatHandBone: null,
  hatHeadLocal: null,
  charging: null,
  lastHatHit: null,
  lastChargeHit: null,
  yaw: 0,
  pitch: 0.27,
  camDist: 5.2,
  camDistCurrent: 5.2,
  keys: new Set(),
  lootPopupTimer: 0,
  dragging: false,
  pointerId: null,
  pointerLocked: false,
  pointerLockUnavailable: false,
  pointerLockPending: false,
  altCursor: false,
  suppressLockLoss: false,
  pauseTab: 'controls',
  lockErrorNotified: false,
  lastPointerX: 0,
  lastPointerY: 0,
  pointerStartX: 0,
  pointerStartY: 0,
  pointerStartTime: 0,
  pointerMoved: false,
  doors: new Map(),
  shards: [],
  shardCount: 0,
  coreOrder: [],
  noiseSeq: 0,
  noiseLog: [],
  runStepTimer: 0,
  droppedItems: [],
  dropSeq: 0,
  flashlight: null,
  flashlightOn: false,
  flashlightSlot: null,
  blindActive: false,
  blindAlerted: false,
  lastCaptorName: '',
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
  monsterData: null,
  monsterSystem: null,
  monstersEnabled: false,
  monsterVisionVisible: true,
  monsterChaseCount: 0,
  lastMonsterHudUpdate: 0,
  lastLockToastAt: -99,
  stealthUntil: 0,
  stealthStartedAt: 0,
  reviveArmorTriggers: 0,
  monsterCaptureCount: 0,
  bubbleBursts: [],
  bubbleProjectileMaterial: null,
  bubbleGlowTexture: null,
  stealthAura: null,
  otherPlayersAlive: 0,
  downedCorpses: [],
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
  if (ui.loaderPercent) ui.loaderPercent.textContent = pct + '%';
  if (ui.loaderProgress) ui.loaderProgress.setAttribute('aria-valuetext', detail ? detail + ' · ' + pct + '%' : pct + '%');
}
function applyLoaderStep(step) {
  const slides = ui.loaderSlides;
  if (!slides || !slides.length) return;
  const slideIndex = ((step % slides.length) + slides.length) % slides.length;
  for (let i = 0; i < slides.length; i++) slides[i].classList.toggle('is-active', i === slideIndex);
  const group = LOADING_TIP_GROUPS[slideIndex % LOADING_TIP_GROUPS.length] || [];
  if (!group.length || !ui.loaderTipText) return;
  const tip = group[Math.floor(step / slides.length) % group.length];
  if (ui.loaderTipText.textContent !== tip) {
    ui.loaderTipText.textContent = tip;
    if (typeof ui.loaderTipText.animate === 'function') {
      ui.loaderTipText.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
    }
  }
}
function startLoaderPresentation() {
  if (loaderPresentationStarted) return;
  loaderPresentationStarted = true;
  applyLoaderStep(0);
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  loaderTimer = window.setInterval(() => {
    loaderStep += 1;
    applyLoaderStep(loaderStep);
  }, 3800);
}
function stopLoaderPresentation() {
  if (loaderTimer) {
    window.clearInterval(loaderTimer);
    loaderTimer = null;
  }
}
function showChestLootPopup(drops, duration = 3400) {
  if (!ui.lootPopup || !ui.lootPopupItems) return;
  ui.lootPopupItems.innerHTML = drops.map((drop) => {
    const item = ITEMS[drop.id];
    const icon = item ? item.icon : '';
    const name = item ? escapeAttr(item.name) : drop.id;
    return '<div class="loot-item"><span class="loot-icon">' + icon + '</span><strong>' + name + '</strong><em>×' + drop.qty + '</em></div>';
  }).join('');
  ui.lootPopup.hidden = false;
  ui.lootPopup.classList.remove('show');
  void ui.lootPopup.offsetWidth;
  ui.lootPopup.classList.add('show');
  window.clearTimeout(state.lootPopupTimer);
  state.lootPopupTimer = window.setTimeout(() => {
    ui.lootPopup.classList.remove('show');
    ui.lootPopup.hidden = true;
  }, duration);
}
function showToast(text, duration = 2200) {
  if (!text) return;
  ui.toast.textContent = text;
  ui.toast.classList.add('show');
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => ui.toast.classList.remove('show'), duration);
}
function emitPlayerNoise(kind, options = {}) {
  if (!state.playerRoot) return false;
  const pausedAllowed = options.allowPaused && (state.mode === 'inventory' || state.mode === 'paused');
  if (state.mode !== 'playing' && !pausedAllowed) return false;
  const p = state.playerRoot.position;
  const event = {
    seq: ++state.noiseSeq,
    kind: String(kind || 'noise'),
    x: p.x, y: p.y, z: p.z,
    elapsed: state.elapsed,
    paused: state.mode !== 'playing',
  };
  state.noiseLog.push(event);
  if (state.noiseLog.length > 80) state.noiseLog.shift();
  const system = state.monsterSystem;
  if (system && typeof system.notifyPlayerNoise === 'function') system.notifyPlayerNoise(event);
  return true;
}
function setHidden(el, hidden) {
  el.hidden = !!hidden;
}
function angleDelta(from, to) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/* ---------- settings, fullscreen, pointer lock & HUD menus ---------- */
const CENTER_NDC = new THREE.Vector2(0, 0);
function savePlaySettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
}
function isFullscreenNow() { return !!document.fullscreenElement; }
function applyPendingFullscreenFromGesture() {
  if (settings.windowMode !== 'fullscreen' || document.fullscreenElement) return;
  const root = document.documentElement;
  if (!root || typeof root.requestFullscreen !== 'function') return;
  try {
    const result = root.requestFullscreen();
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch {}
}
async function setWindowMode(mode) {
  const next = mode === 'fullscreen' ? 'fullscreen' : 'windowed';
  settings.windowMode = next;
  savePlaySettings();
  syncPauseSettingsUi();
  if (next === 'fullscreen') {
    if (!document.documentElement.requestFullscreen) {
      settings.windowMode = 'windowed'; savePlaySettings(); syncPauseSettingsUi();
      showToast('当前浏览器不支持全屏请求，已保持窗口化', 2600);
      return false;
    }
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      return true;
    } catch {
      settings.windowMode = 'windowed'; savePlaySettings(); syncPauseSettingsUi();
      showToast('浏览器未允许全屏，请再次切换或在开始界面设置', 2600);
      return false;
    }
  }
  if (document.fullscreenElement) {
    try { await document.exitFullscreen(); } catch {}
  }
  return true;
}
function syncPauseSettingsUi() {
  if (ui.pauseSensitivity) ui.pauseSensitivity.value = String(settings.sensitivity);
  if (ui.pauseSensitivityValue) ui.pauseSensitivityValue.textContent = Number(settings.sensitivity).toFixed(2);
  if (ui.pauseDefaultView) ui.pauseDefaultView.value = settings.defaultView;
  if (ui.pauseSprintMode) ui.pauseSprintMode.value = settings.sprintMode;
  if (ui.pauseWindowMode) ui.pauseWindowMode.value = settings.windowMode;
  if (ui.pauseQuality) ui.pauseQuality.value = settings.quality;
}
function selectPauseTab(name) {
  const valid = ['settings', 'controls', 'display', 'guide'];
  const tab = valid.includes(name) ? name : 'controls';
  state.pauseTab = tab;
  for (const btn of ui.pauseTabs || []) {
    const active = btn.dataset.pauseTab === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  }
  for (const pane of ui.pausePanes || []) pane.hidden = pane.dataset.pausePane !== tab;
}
function bindMenuUi() {
  for (const btn of ui.pauseTabs || []) btn.addEventListener('click', () => selectPauseTab(btn.dataset.pauseTab));
  ui.pauseSensitivity?.addEventListener('input', () => {
    const value = Number(ui.pauseSensitivity.value);
    settings.sensitivity = Number.isFinite(value) ? clamp(value, 0.5, 2) : 1;
    if (ui.pauseSensitivityValue) ui.pauseSensitivityValue.textContent = settings.sensitivity.toFixed(2);
    savePlaySettings();
  });
  ui.pauseDefaultView?.addEventListener('change', () => {
    settings.defaultView = ui.pauseDefaultView.value === 'first' ? 'first' : 'third';
    savePlaySettings();
    toggleView(settings.defaultView);
    syncPauseSettingsUi();
  });
  ui.pauseSprintMode?.addEventListener('change', () => {
    settings.sprintMode = ui.pauseSprintMode.value === 'toggle' ? 'toggle' : 'hold';
    state.sprintToggled = false;
    savePlaySettings();
    syncPauseSettingsUi();
    showToast(settings.sprintMode === 'toggle' ? '奔跑方式：按 Shift 切换开启/关闭' : '奔跑方式：按住 Shift 奔跑', 1800);
  });
  ui.pauseWindowMode?.addEventListener('change', async () => {
    await setWindowMode(ui.pauseWindowMode.value);
    syncPauseSettingsUi();
  });
  ui.pauseQuality?.addEventListener('change', () => {
    settings.quality = ['auto', 'high', 'balanced'].includes(ui.pauseQuality.value) ? ui.pauseQuality.value : 'auto';
    savePlaySettings();
    showToast('画质已保存 · 下一局完全生效', 1600);
  });
  ui.backpackToggle?.addEventListener('click', () => toggleBackpack());
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && settings.windowMode === 'fullscreen') {
      settings.windowMode = 'windowed';
      savePlaySettings();
    }
    syncPauseSettingsUi();
  });
}

function pointerLockSupported() { return typeof state.renderer?.domElement?.requestPointerLock === 'function'; }
function syncPointerUi() {
  const supported = pointerLockSupported();
  const showVeil = state.mode === 'playing' && !state.pointerLocked && !state.altCursor
    && !state.pointerLockUnavailable && !state.pointerLockPending && supported;
  if (ui.lockVeil) ui.lockVeil.hidden = !showVeil;
  document.body.classList.toggle('alt-cursor', state.altCursor);
}
function requestPointerLock() {
  if (state.mode !== 'playing' || state.altCursor) return false;
  const dom = state.renderer?.domElement;
  if (!dom) return false;
  if (document.pointerLockElement === dom) { state.pointerLocked = true; syncPointerUi(); return true; }
  if (typeof dom.requestPointerLock !== 'function') {
    state.pointerLockUnavailable = true; syncPointerUi(); return false;
  }
  if (state.pointerLockUnavailable) return false;
  applyPendingFullscreenFromGesture();
  state.pointerLockPending = true;
  syncPointerUi();
  window.setTimeout(() => {
    if (state.pointerLockPending && !state.pointerLocked) {
      state.pointerLockPending = false;
      syncPointerUi();
    }
  }, 1500);
  try {
    const result = dom.requestPointerLock();
    if (result && typeof result.catch === 'function') result.catch(() => {});
    return true;
  } catch {
    state.pointerLockPending = false;
    state.pointerLockUnavailable = true;
    syncPointerUi();
    return false;
  }
}
function releasePointerLockForUi() {
  if (document.pointerLockElement) {
    state.suppressLockLoss = true;
    try { document.exitPointerLock(); } catch {}
  }
  state.pointerLockPending = false;
  state.dragging = false;
  state.pointerId = null;
  ui.stage?.classList.remove('dragging');
}
function setAltCursor(active) {
  if (active) {
    if (state.mode !== 'playing') return;
    state.altCursor = true;
    if (document.pointerLockElement) {
      state.suppressLockLoss = true;
      try { document.exitPointerLock(); } catch {}
    }
    state.pointerLocked = false;
  } else {
    state.altCursor = false;
    if (state.mode === 'playing') requestPointerLock();
  }
  syncPointerUi();
}
function wrapYaw(yaw) { return Math.atan2(Math.sin(yaw), Math.cos(yaw)); }
function applyLookDelta(dx, dy) {
  const sens = Number(settings.sensitivity) || 1;
  state.yaw = wrapYaw(state.yaw - dx * 0.0026 * sens);
  if (state.viewMode === 'first') {
    state.fpPitch = clamp(state.fpPitch - dy * 0.0021 * sens, -1.32, 1.32);
  } else {
    state.pitch = clamp(state.pitch + dy * 0.0021 * sens, 0.055, 0.92);
  }
}

function setAimPrompt(prompt) {
  if (!ui.prompt) return;
  state.promptText = prompt.text;
  if (ui.promptText) {
    if (ui.promptText.textContent !== prompt.text) ui.promptText.textContent = prompt.text;
  } else if (ui.prompt.textContent !== prompt.text) {
    ui.prompt.textContent = prompt.text;
  }
  ui.prompt.classList.toggle('locked', !!prompt.locked);
  if (ui.promptSkill) ui.promptSkill.hidden = prompt.skill === false || !state.actions.attack;
  ui.prompt.hidden = false;
}
function hideAimPrompt() {
  if (ui.prompt) ui.prompt.hidden = true;
  state.promptText = '';
}
function findAimedTarget() {
  if (!state.raycaster || !state.camera || !state.pickables || !state.pickables.length) return null;
  state.camera.updateMatrixWorld();
  state.raycaster.setFromCamera(CENTER_NDC, state.camera);
  const hits = state.raycaster.intersectObjects(state.pickables, false);
  if (!hits.length) return null;
  const obj = hits[0].object;
  const shardIndex = obj.userData.ashenShardIndex;
  if (shardIndex != null) {
    const shard = state.shards[shardIndex];
    if (!shard || shard.collected) return null;
    const distance = shardPickDistance(shard);
    return { type: 'shard', shard, inRange: distance <= SHARD_PICK_RANGE };
  }
  const chestId = obj.userData.ashenChestId;
  if (chestId) {
    const chest = state.chestById.get(chestId);
    if (!chest || chest.opened) return null;
    return { type: 'chest', chest, inRange: chestInRange(chest) };
  }
  const doorId = obj.userData.ashenDoorId;
  if (doorId) {
    const door = state.doors.get(doorId);
    if (!door || door.passThrough) return null;
    return { type: 'door', door, inRange: doorInRange(door), prompt: doorPrompt(door) };
  }
  const drop = obj.userData.ashenDrop;
  if (drop && !drop.removed) return { type: 'drop', drop, inRange: dropPickDistance(drop) <= DROP_PICK_RANGE };
  return null;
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
 * options.ignoreSmallProps is used by the third-person camera: supply pods, chests and
 * debris are pickup-sized props and must not yank the camera into a close-up when the player
 * walks beside them. Walls, doors, rooms, landmarks and collapsed walls still block it.
 */
function collidesAt(px, pz, radius = PLAYER_RADIUS, footY = null, options = null) {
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

  // closed interactive interior doors (navigation may ignore these and filter door edges itself)
  if (!(options && options.ignoreInteractiveDoors)) {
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
  }

  // Solid buildings, room landmarks, crates and ruins (all except the wall grid).
  for (const solid of state.solids) {
    if (options && options.ignoreSmallProps && solid.tag && /^(loot|chest|debris):/.test(solid.tag)) continue;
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
    const sealedVault = SEALED_ARMORY_ROOMS.some((room) => room.zone === point.zone);
    // The original loot radii were deliberately generous. Inside the newly door-sealed vaults
    // they would fuse the three lockers into a solid wall and block the door-to-chest path;
    // use the real bank footprint there (0.36 layout m = 0.72 world m radius).
    const lootRadiusM = point.kind === 'armory_locker' && sealedVault ? 0.36 : (lootRadius[point.kind] || 0.4);
    solids.push({
      type: 'circle',
      x: point.pos_m[0] * MAZE_SCALE_XZ,
      z: -point.pos_m[1] * MAZE_SCALE_XZ,
      r: lootRadiusM * MAZE_SCALE_XZ,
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


function setupSealedArmories() {
  if (!state.layout || state.sealedRoomGroup) return state.sealedRoomGroup;
  const walls = state.layout.walls;
  // The maze GLB was authored with open service thresholds. Close every non-gate opening
  // around the two armories, the four open rooms, and the Foundry annex so the remaining
  // interactive doors actually control access. S01-S05 are intentionally left as open
  // pass-through passages; S05 is the open link between quench_court and e_plaza.
  let wallSource = null;
  state.mazeScene.traverse((obj) => {
    if (!obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat || !mat.map) continue;
      const name = mat.name || '';
      if (name.includes('random_stone') && name.includes('Wall')) { wallSource = mat; break; }
    }
  });
  const material = wallSource ? wallSource.clone() : new THREE.MeshStandardMaterial({ color: 0x5c554a, roughness: 0.92, metalness: 0.03 });
  material.name = 'MAT_SealedZoneStone';
  material.side = THREE.DoubleSide;
  const group = new THREE.Group();
  group.name = 'SealedZoneWalls';
  const wallHeight = 3.6 * MAZE_SCALE_Y;
  const thickness = 0.5 * MAZE_SCALE_XZ;
  const meshes = [];
  const seen = new Set();
  const groups = [
    ...SEALED_ARMORY_ROOMS.map((room) => ({ zone: room.zone, edges: room.sealEdges })),
    ...EXTRA_GATE_ZONES.map((zone) => ({ zone: zone.zone, edges: zone.sealEdges })),
  ];
  for (const groupDef of groups) {
    for (const edge of groupDef.edges) {
      const [type, ix, iy] = edge;
      const edgeKey = type + ':' + ix + ':' + iy;
      if (seen.has(edgeKey)) continue;
      seen.add(edgeKey);
      // Never wall over a door that remains interactive, nor over the deliberately
      // open S01-S05 shortcut edges (double safety against data mistakes).
      const interactiveDoorEdge = state.doors && Array.from(state.doors.values()).some((d) => !d.passThrough && d.rec.edge && d.rec.edge.join(':') === edgeKey);
      if (interactiveDoorEdge) continue;
      const vertical = type === 'v';
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(vertical ? thickness : CELL_M, wallHeight, vertical ? CELL_M : thickness),
        material
      );
      if (vertical) mesh.position.set(ix * CELL_M, wallHeight * 0.5, -(iy + 0.5) * CELL_M);
      else mesh.position.set((ix + 0.5) * CELL_M, wallHeight * 0.5, -iy * CELL_M);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'SealWall_' + groupDef.zone + '_' + edge.join('_');
      mesh.userData.sealedWall = true;
      mesh.userData.sealedRoomZone = groupDef.zone;
      group.add(mesh);
      meshes.push(mesh);
      const row = walls[type];
      if (row && row[ix]) row[ix][iy] = 1;
    }
  }
  state.scene.add(group);
  state.sealedRoomGroup = group;
  state.sealedWallMeshes = meshes;
  // setupPicking() ran earlier; add the new stone panels so center-aimed picking cannot
  // see through them to armory doors or chests.
  if (Array.isArray(state.pickables)) state.pickables.push(...meshes);
  console.info('[ashen] sealed zone walls', meshes.length, 'segments; pass-through doors', PASS_THROUGH_DOOR_IDS.join(', '));
  return group;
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
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.tabIndex = 0;
  renderer.domElement.setAttribute('aria-label', '灰幕回廊游戏画面');
  ui.stage.appendChild(renderer.domElement);
  state.renderer = renderer;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x04070d);
  scene.fog = new THREE.FogExp2(0x04070d, 0.015);
  state.scene = scene;

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.1;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.08, 340);
  camera.position.set(9, 3.0, -2.5);
  state.camera = camera;

  const hemi = new THREE.HemisphereLight(0x8aa3d8, 0x1c1714, 0.34);
  scene.add(hemi);
  state.hemi = hemi;

  const sun = new THREE.DirectionalLight(0xb4c8ff, MOON_BASE_INTENSITY); // winter moon light; intensity is modulated by cloud transmission
  sun.castShadow = true;
  const shadowSize = settings.quality === 'balanced' ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  const sc = sun.shadow.camera;
  sc.left = -38; sc.right = 38; sc.top = 38; sc.bottom = -38; sc.near = 1; sc.far = 180;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  state.sun = sun;

  const fill = new THREE.DirectionalLight(0x6f8bbf, 0.12);
  fill.position.set(20, 35, 40);
  scene.add(fill);
  state.fill = fill;

  // Deliberately no character-following light: the hero is lit only by the moon, torches and
  // the ambient/fill lights. This avoids a self-glow halo around the player.

  window.addEventListener('resize', onResize);
  onResize();
}

function bloodMoonDirectionFromAzEl(az, el, target) {
  const ce = Math.cos(el);
  return target.set(ce * Math.sin(az), Math.sin(el), -ce * Math.cos(az)).normalize();
}
function bloodMoonEase(value) {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}
function applyBloodMoonMonsterBuffs() {
  const ev = state.bloodMoon;
  if (!ev || ev.buffsApplied) return false;
  const types = state.monsterData && state.monsterData.types;
  if (!types) { ev.buffsApplied = true; return false; }
  const scaleNumber = (obj, key, factor) => {
    if (!obj || !Number.isFinite(Number(obj[key]))) return;
    obj[key] = Math.round(Number(obj[key]) * factor * 1000) / 1000;
  };
  const summary = {};
  const robot = types.robot_sentinel;
  if (robot) {
    if (robot.vision) robot.vision.rangeM = Math.round((Number(robot.vision.rangeM) || 14) * BLOOD_MOON_SENSE_MULT.sight * 100) / 100;
    scaleNumber(robot.chase, 'patrolSpeedMps', BLOOD_MOON_SPEED_MULT);
    scaleNumber(robot.chase, 'chaseSpeedMps', BLOOD_MOON_SPEED_MULT);
    summary.robotVisionM = robot.vision ? robot.vision.rangeM : null;
    summary.robotChaseSpeedMps = robot.chase ? robot.chase.chaseSpeedMps : null;
  }
  const ximang = types.ximang;
  if (ximang) {
    if (ximang.hearing) ximang.hearing.rangeM = Math.round((Number(ximang.hearing.rangeM) || 80) * BLOOD_MOON_SENSE_MULT.hearing * 100) / 100;
    scaleNumber(ximang.chase, 'patrolSpeedMps', BLOOD_MOON_SPEED_MULT);
    scaleNumber(ximang.chase, 'chaseSpeedMps', BLOOD_MOON_SPEED_MULT);
    summary.ximangHearingM = ximang.hearing ? ximang.hearing.rangeM : null;
    summary.ximangChaseSpeedMps = ximang.chase ? ximang.chase.chaseSpeedMps : null;
  }
  const xiyi = types.xiyi;
  if (xiyi) {
    if (xiyi.ghost) {
      // Normal sensing is 17.33 m (one third less than the old 26 m); the blood moon restores 26 m.
      xiyi.ghost.detectionRangeM = 26;
      scaleNumber(xiyi.ghost, 'baseSpeedMps', BLOOD_MOON_SPEED_MULT);
      scaleNumber(xiyi.ghost, 'aggroSpeedMps', BLOOD_MOON_SPEED_MULT);
      summary.xiyiDetectionM = xiyi.ghost.detectionRangeM;
      summary.xiyiAggroSpeedMps = xiyi.ghost.aggroSpeedMps;
    }
  }
  ev.buffSummary = summary;
  ev.buffsApplied = true;
  return true;
}
function updateBloodMoonHud() {
  const started = !!(state.bloodMoon && state.bloodMoon.started);
  if (ui.bloodMoonBanner) ui.bloodMoonBanner.hidden = !started;
  if (started && ui.bloodMoonHint) {
    ui.bloodMoonHint.textContent = state.viewMode === 'first' ? '抬头看天，血月正悬于天穹' : '按 Z 切换第一人称，抬头看天';
  }
}
function startBloodMoonEvent(reason = 'timer') {
  const ev = state.bloodMoon;
  if (!ev || ev.started) return false;
  if (!state.moonDir || state.moonDir.lengthSq() < 0.5) computeMoonDirection(state.skyPhase || 0, state.moonDir);
  ev.active = true;
  ev.started = true;
  ev.reason = String(reason || 'event');
  ev.startAt = state.elapsed;
  ev.baseAz = Math.atan2(state.moonDir.x, -state.moonDir.z);
  ev.baseEl = Math.asin(clamp(state.moonDir.y, -1, 1));
  ev.zenithAnnounced = false;
  ev.buffsApplied = false;
  ev.buffSummary = null;
  applyBloodMoonMonsterBuffs();
  GameAudio.setBloodMoonMusic(true);
  document.body?.classList.add('bloodmoon');
  updateBloodMoonHud();
  updateBloodMoonVisuals();
  const lead = ev.reason === 'cores' ? '三枚核心集齐' : ev.reason === 'timer' ? '最后两分钟' : '血月降世';
  showToast(lead + ' · 白月沉落、血月升空；所有怪物感知与移速提升', 4200);
  return true;
}
function checkBloodMoonTrigger() {
  const ev = state.bloodMoon;
  if (!ev || ev.started || state.mode !== 'playing') return false;
  const remaining = TIME_LIMIT - state.elapsed;
  const coresComplete = state.shardCount >= SHARD_DEFS.length;
  if (coresComplete || remaining <= BLOOD_MOON_TRIGGER_SECONDS) {
    return startBloodMoonEvent(coresComplete ? 'cores' : 'timer');
  }
  return false;
}
function updateBloodMoonVisuals() {
  const ev = state.bloodMoon;
  if (!ev || !ev.started) return;
  const t = Math.max(0, state.elapsed - ev.startAt);
  const whiteProgress = clamp(t / BLOOD_MOON_WHITE_SET_SECONDS, 0, 1);
  const whiteEase = bloodMoonEase(whiteProgress);
  const whiteAz = ev.baseAz + BLOOD_MOON_WHITE_AZ_OFFSET * whiteEase;
  const whiteEl = ev.baseEl + (BLOOD_MOON_WHITE_END_ELEVATION - ev.baseEl) * whiteEase;
  bloodMoonDirectionFromAzEl(whiteAz, whiteEl, ev.whiteMoonDir);
  ev.whiteMoonOpacity = 1 - bloodMoonEase((whiteProgress - 0.82) / 0.18);
  const riseProgress = clamp(t / BLOOD_MOON_RISE_SECONDS, 0, 1);
  const riseEase = bloodMoonEase(riseProgress);
  const redEl = BLOOD_MOON_RED_START_ELEVATION + (BLOOD_MOON_FINAL_ELEVATION - BLOOD_MOON_RED_START_ELEVATION) * riseEase;
  bloodMoonDirectionFromAzEl(ev.baseAz + BLOOD_MOON_RED_AZ_OFFSET, redEl, ev.bloodMoonDir);
  ev.bloodMoonOpacity = bloodMoonEase(t / 2.4);
  ev.blood = bloodMoonEase(t / BLOOD_MOON_SKY_SECONDS);
  ev.bloodFlow = bloodMoonEase((t - 5.5) / BLOOD_MOON_FLOW_SECONDS);
  ev.bloodMoonRadius = BLOOD_MOON_RADIUS;
  bloodMoonDirectionFromAzEl(ev.baseAz + BLOOD_MOON_FACE_AZ_OFFSET, BLOOD_MOON_FACE_ELEVATION, ev.faceDir);
  const faceProgress = clamp((t - BLOOD_MOON_RISE_SECONDS - BLOOD_MOON_FACE_DELAY_SECONDS) / BLOOD_MOON_FACE_REVEAL_SECONDS, 0, 1);
  ev.cloudReveal = bloodMoonEase(faceProgress);
  ev.faceReveal = bloodMoonEase(clamp((faceProgress - 0.10) / 0.90, 0, 1));
  ev.lightDir.copy(ev.bloodMoonDir);
  if (ev.lightDir.y < 0.18) {
    const horizontal = Math.hypot(ev.lightDir.x, ev.lightDir.z) || 1;
    const cosLimit = Math.sqrt(1 - 0.18 * 0.18);
    ev.lightDir.set(ev.lightDir.x / horizontal * cosLimit, 0.18, ev.lightDir.z / horizontal * cosLimit).normalize();
  }
  if (!ev.zenithAnnounced && t >= BLOOD_MOON_RISE_SECONDS) {
    ev.zenithAnnounced = true;
    showToast('血月当空 · 云层开始散开，抬头看天', 3600);
  }
}
function updateNightAtmosphere() {
  if (state.bloodMoon && state.bloodMoon.started) updateBloodMoonVisuals();
  const blood = state.bloodMoon && state.bloodMoon.active ? state.bloodMoon : null;
  const bloodAmount = blood ? clamp(blood.blood, 0, 1) : 0;
  if (state.scene.background) state.scene.background.copy(BLOOD_BASE_COLORS.background).lerp(BLOOD_TINT_COLORS.background, bloodAmount);
  if (state.scene.fog) state.scene.fog.color.copy(BLOOD_BASE_COLORS.fog).lerp(BLOOD_TINT_COLORS.fog, bloodAmount);
  if (state.hemi) {
    state.hemi.color.copy(BLOOD_BASE_COLORS.hemiSky).lerp(BLOOD_TINT_COLORS.hemiSky, bloodAmount);
    state.hemi.groundColor.copy(BLOOD_BASE_COLORS.hemiGround).lerp(BLOOD_TINT_COLORS.hemiGround, bloodAmount);
    state.hemi.intensity = 0.34 + 0.04 * bloodAmount;
  }
  if (state.sun) state.sun.color.copy(BLOOD_BASE_COLORS.sun).lerp(BLOOD_TINT_COLORS.sun, bloodAmount);
  if (state.fill) {
    state.fill.color.copy(BLOOD_BASE_COLORS.fill).lerp(BLOOD_TINT_COLORS.fill, bloodAmount);
    state.fill.intensity = 0.12 + 0.05 * bloodAmount;
  }
  if (state.scene) state.scene.environmentIntensity = 0.1 + 0.04 * bloodAmount;
  const progress = clamp(state.elapsed / Math.max(1, TIME_LIMIT), 0, 1);
  state.nightProgress = progress;
  // Normal and hard rounds both traverse the full night relative to their round duration.
  state.skyPhase = progress % 1;
  computeMoonDirection(state.skyPhase, state.moonDir);
  // The closing night shrinks visibility by thickening the environmental fog. Torch light stays
  // at baseline; the moon directional light is dimmed when drifting clouds cover the moon.
  if (state.scene.fog) {
    const fogBase = FOG_BASE_DENSITY + (FOG_FINAL_DENSITY - FOG_BASE_DENSITY) * Math.pow(progress, 1.35);
    state.scene.fog.density = fogBase * (state.blindActive ? 1.6 : 1) * (blood ? 1 + 0.14 * bloodAmount : 1);
  }
  const p = state.playerRoot ? state.playerRoot.position : state.camera.position;
  const sunDir = blood ? blood.lightDir : state.moonDir;
  if (state.sun) {
    state.sun.position.copy(p).addScaledVector(sunDir, 94);
    state.sun.target.position.copy(p);
    state.sun.target.updateMatrixWorld();
  }
  if (state.sky) {
    updateNightSky(state.sky, { time: state.elapsed, phase: state.skyPhase, camera: state.camera, moonDir: state.moonDir, bloodMoon: blood });
    const transmission = state.sky.moonTransmission == null ? 1 : state.sky.moonTransmission;
    if (state.sun) {
      if (blood) state.sun.intensity = MOON_BASE_INTENSITY * (0.82 + 0.24 * blood.blood) * (0.8 + 0.2 * blood.bloodMoonOpacity);
      else state.sun.intensity = MOON_BASE_INTENSITY * (MOON_CLOUD_MIN + (1 - MOON_CLOUD_MIN) * transmission);
    }
  }
}

function applyGameData(itemData, lootData) {
  ITEM_DATABASE = (itemData && itemData.items) ? itemData.items : {};
  ITEMS = {};
  for (const [id, item] of Object.entries(ITEM_DATABASE)) {
    ITEMS[id] = { ...item, icon: ITEM_ICONS[item.icon] || item.icon || '' };
  }
  LOOT_DATA = lootData || { tables: {}, chests: { default: 'chest_default' } };
}

async function loadAssets() {
  const loader = new GLTFLoader();
  let mazeProgress = 0, heroProgress = 0;
  const selectedId = getSelectedCharacter();
  const meta = PLAYABLE_CHARACTERS[selectedId] || PLAYABLE_CHARACTERS.dania;
  state.characterId = meta.id;
  state.characterMeta = meta;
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
  const [itemsResponse, lootResponse, torchResponse] = await Promise.all([fetch(ITEMS_DATA_URL), fetch(LOOT_DATA_URL), fetch(TORCH_DATA_URL)]);
  if (!itemsResponse.ok) throw new Error('道具数据读取失败：HTTP ' + itemsResponse.status);
  if (!lootResponse.ok) throw new Error('战利品数据读取失败：HTTP ' + lootResponse.status);
  if (!torchResponse.ok) throw new Error('火炬布局读取失败：HTTP ' + torchResponse.status);
  applyGameData(await itemsResponse.json(), await lootResponse.json());
  const torchData = await torchResponse.json();
  TORCH_DATA = Array.isArray(torchData.torches) ? torchData.torches : [];
  const monstersResponse = await fetch(MONSTERS_DATA_URL);
  if (!monstersResponse.ok) throw new Error('怪物数据读取失败：HTTP ' + monstersResponse.status);
  state.monsterData = await monstersResponse.json();
  state.mazeScene = state.mazeScene || null;
  refresh('迷宫与角色载入中…');

  // The small throwable-hat GLB downloads alongside the large maze/hero GLBs. The two
  // large models still download one after another for slow connections / tunnels.
  const hatPromise = meta.hatUrl ? loadGlb(meta.hatUrl, () => {}) : null;
  const maze = await loadGlb(MAZE_GLB_URL, (fraction) => {
    mazeProgress = fraction;
    refresh('加载灰幕回廊 · 扩域 · ' + Math.round(mazeProgress * 100) + '%');
  });
  mazeProgress = 1;
  refresh('迷宫就绪 · 正在加载' + meta.name + '…');
  const hero = await loadGlb(meta.url, (fraction) => {
    heroProgress = fraction;
    refresh('加载' + meta.name + ' · ' + Math.round(heroProgress * 100) + '%');
  });
  heroProgress = 1;
  const hat = hatPromise ? await hatPromise : null;
  setLoaderProgress(1, '完成');
  return { maze, hero, hat, characterId: meta.id };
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

async function setupHero(heroGltf, characterId = state.characterId, hatGltf = null) {
  const meta = PLAYABLE_CHARACTERS[characterId] || PLAYABLE_CHARACTERS.dania;
  state.characterId = meta.id;
  state.characterMeta = meta;
  state.heroGltf = heroGltf;
  const root = new THREE.Group();
  root.name = meta.id === 'dania' ? 'DaniaController' : meta.id === 'robot' ? 'RobotController' : meta.id + 'Controller';
  const visual = heroGltf.scene;
  // A thin motion layer adds stride-synced lean/surge/bob in front of the in-place clips so
  // running reads as travelling forward instead of stepping on the spot.
  const motion = new THREE.Group();
  motion.name = 'HeroMotionLayer';
  root.add(motion);
  motion.add(visual);
  root.position.copy(B(SPAWN_B[0], SPAWN_B[1], 0));
  root.rotation.y = Math.PI;
  state.facing = Math.PI;
  state.scene.add(root);
  state.playerRoot = root;
  state.playerVisual = visual;
  state.heroMotion = motion;

  root.updateMatrixWorld(true);
  if (meta.targetHeight) {
    const rawBox = new THREE.Box3().setFromObject(visual);
    const rawHeight = rawBox.getSize(new THREE.Vector3()).y;
    if (rawHeight > 1e-4) visual.scale.multiplyScalar(meta.targetHeight / rawHeight);
  }
  root.updateMatrixWorld(true);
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

  const appliedOverlays = await applyCharacterPreset(visual, meta.id);

  root.updateMatrixWorld(true);
  let bbox = new THREE.Box3().setFromObject(visual);
  if (!bbox.isEmpty() && Math.abs(bbox.min.y) > 0.04) visual.position.y -= bbox.min.y;
  root.updateMatrixWorld(true);

  state.presetOverlaysApplied = appliedOverlays;
  state.mixer = new THREE.AnimationMixer(visual);
  const anims = heroGltf.animations || [];
  const find = (needle) => anims.find((clip) => clip.name.toLowerCase().includes(needle.toLowerCase()));
  let attackClip = null;
  for (const needle of (meta.skill && meta.skill.attackClips) || []) {
    const clip = find(needle);
    if (clip) { attackClip = clip; break; }
  }
  const byName = {
    idle: find('Idle'),
    walk: find('Walk'),
    run: find('Run'),
    attack: attackClip,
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
  for (const cls of ['character-robot', 'character-dania', 'character-blonde', 'character-ram', 'character-has-skill']) document.body.classList.remove(cls);
  document.body.classList.toggle('character-robot', meta.id === 'robot');
  document.body.classList.toggle('character-dania', meta.id === 'dania');
  document.body.classList.toggle('character-blonde', meta.id === 'blonde');
  document.body.classList.toggle('character-ram', meta.id === 'ram');
  document.body.classList.toggle('character-has-skill', !!meta.skill);
  state.skillReadyAt = 0;
  state.skillLastUsedAt = 0;
  state.hatCast = null;
  state.hatProjectile = null;
  state.charging = null;
  state.lastHatHit = null;
  state.lastChargeHit = null;
  state.hatHandBone = visual.getObjectByName('R_hand') || null;
  if (meta.id === 'blonde' && hatGltf) {
    state.hatModel = setupHatProp(hatGltf);
    if (state.hatSize) {
      const heroBox = new THREE.Box3().setFromObject(visual);
      state.hatHeadLocal = new THREE.Vector3(0, heroBox.max.y - state.hatSize.y / 2, 0);
    }
  }
  configureSkillUi(meta);
  console.info('[ashen] hero', meta.id, meta.name, 'overlays', appliedOverlays, 'clips', anims.map((c) => c.name).join(', '), 'skill', meta.skill ? meta.skill.name : null);
}
function setupHatProp(hatGltf) {
  const hat = hatGltf.scene;
  hat.name = 'BlondeHatProjectile';
  hat.visible = false;
  hat.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    obj.frustumCulled = false;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      mat.side = THREE.DoubleSide;
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap']) {
        if (mat[key]) mat[key].anisotropy = Math.min(8, state.renderer.capabilities.getMaxAnisotropy());
      }
    }
  });
  state.scene.add(hat);
  hat.updateMatrixWorld(true);
  state.hatSize = new THREE.Box3().setFromObject(hat).getSize(new THREE.Vector3());
  return hat;
}
function configureSkillUi(meta) {
  const skill = meta && meta.skill ? meta.skill : null;
  if (ui.weaponKicker) ui.weaponKicker.textContent = meta && meta.weapon ? '当前武器' : '专属技能';
  if (ui.weaponName) ui.weaponName.textContent = meta && meta.weapon ? (meta.weaponName || '') : '';
  if (ui.weaponSubtitle) ui.weaponSubtitle.textContent = meta && meta.weapon ? (meta.weaponSubtitle || '') : '';
  if (ui.skillName) ui.skillName.textContent = skill ? skill.name : '';
  if (ui.promptSkillLabel) ui.promptSkillLabel.textContent = skill ? skill.name : '';
  if (ui.weaponPanel) ui.weaponPanel.setAttribute('aria-label', meta && meta.weapon ? '当前武器' : '专属技能');
  updateSkillHud(true);
}
function skillRemainingCooldown() {
  return Math.max(0, (state.skillReadyAt || 0) - state.elapsed);
}
function updateSkillHud(force = false) {
  const skill = state.characterMeta && state.characterMeta.skill;
  if (!skill) return;
  const remaining = skillRemainingCooldown();
  const cooling = remaining > 0.005;
  if (ui.skillCooldown) {
    const text = cooling ? '冷却 ' + remaining.toFixed(1) + 's' : '就绪';
    if (force || ui.skillCooldown.textContent !== text) ui.skillCooldown.textContent = text;
    const mode = cooling ? 'cooldown' : 'ready';
    if (force || ui.skillCooldown.dataset.state !== mode) ui.skillCooldown.dataset.state = mode;
  }
  if (ui.skillFill) {
    const pct = cooling ? Math.max(0, Math.min(1, 1 - remaining / SKILL_COOLDOWN_SECONDS)) * 100 : 100;
    const width = pct.toFixed(1) + '%';
    if (force || ui.skillFill.style.width !== width) ui.skillFill.style.width = width;
  }
  if (ui.promptSkillLabel) {
    const label = cooling ? skill.name + ' · ' + remaining.toFixed(1) + 's' : skill.name;
    if (force || ui.promptSkillLabel.textContent !== label) ui.promptSkillLabel.textContent = label;
  }
}
function waitForImageSource(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('preset overlay image decode failed'));
    img.src = dataUrl;
  });
}
function ensureCharacterUvs(mesh) {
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
function makePresetCompositeTexture(material, overlayImage) {
  const SIZE = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE; canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  const originalColor = material.color ? material.color.clone() : new THREE.Color(0xffffff);
  let drewMap = false;
  if (material.map && material.map.image) {
    try { ctx.drawImage(material.map.image, 0, 0, SIZE, SIZE); drewMap = true; } catch { drewMap = false; }
  }
  if (!drewMap) {
    ctx.fillStyle = '#' + originalColor.getHexString();
    ctx.fillRect(0, 0, SIZE, SIZE);
  } else if (!(originalColor.r > 0.995 && originalColor.g > 0.995 && originalColor.b > 0.995)) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = '#' + originalColor.getHexString();
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.restore();
  }
  ctx.drawImage(overlayImage, 0, 0, SIZE, SIZE);
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(4, state.renderer.capabilities.getMaxAnisotropy());
  return texture;
}
async function applyCharacterPreset(root, characterId) {
  let preset = null;
  try { preset = await loadCharacterPreset(characterId); } catch (error) { console.warn('[ashen] preset load', error); }
  if (!preset || !Array.isArray(preset.overlays) || !preset.overlays.length) return 0;
  const entries = [];
  for (const overlay of preset.overlays) {
    if (!overlay || !overlay.dataUrl) continue;
    try {
      const image = await waitForImageSource(overlay.dataUrl);
      const key = overlay.key || characterOverlayKey(overlay.meshName, overlay.materialIndex);
      entries.push({ key, image });
    } catch (error) { console.warn('[ashen] overlay decode failed', overlay.key, error); }
  }
  if (!entries.length) return 0;
  const byKey = new Map(entries.map((entry) => [entry.key, entry.image]));
  let applied = 0;
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    ensureCharacterUvs(mesh);
    const sourceMats = Array.isArray(mesh.material) ? mesh.material.slice() : [mesh.material];
    let changed = false;
    for (let i = 0; i < sourceMats.length; i++) {
      const source = sourceMats[i];
      if (!source) continue;
      const overlayImage = byKey.get(characterOverlayKey(mesh.name, i));
      if (!overlayImage) continue;
      const clone = source.clone();
      clone.map = makePresetCompositeTexture(source, overlayImage);
      if (clone.color) clone.color.set(0xffffff);
      clone.needsUpdate = true;
      sourceMats[i] = clone;
      changed = true;
      applied++;
    }
    if (changed) mesh.material = Array.isArray(mesh.material) ? sourceMats : sourceMats[0];
  });
  if (applied) console.info('[ashen] applied saved overlays', characterId, applied);
  return applied;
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
  updateBloodMoonHud();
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

function startAttackAnimation(options = {}) {
  if (state.attacking) return false;
  const attack = state.actions.attack;
  if (!attack) return false;
  state.attacking = true;
  const previous = state.locomotion ? state.actions[state.locomotion] : null;
  if (previous) previous.fadeOut(0.1);
  attack.reset().fadeIn(0.08).play();
  state.attackAction = attack;
  const endMargin = options.endMargin == null ? 0.16 : Math.max(0, Number(options.endMargin) || 0);
  state.attackEnd = state.elapsed + Math.max(0.35, attack.getClip().duration - endMargin);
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
  // Fixed world-space ash field. The old field followed the player, which made it read as
  // a screen/camera-attached cloud when turning the view. These particles now live in the
  // world, rise from the ground, and never depend on camera rotation.
  const count = 6400;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = Math.random() * MAZE_M;
    positions[i * 3 + 1] = Math.pow(Math.random(), 1.15) * 8;
    positions[i * 3 + 2] = -Math.random() * MAZE_M;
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
    '  float rangeFade = 1.0 - smoothstep(48.0, 112.0, dist);',
    '  vAlpha = (0.26 + 0.68 * aSeed.x) * (0.38 + warm * 0.62) * groundFade * skyFade * rangeFade;',
    '}',
  ].join('\n');
  const fragmentShader = [
    'varying vec3 vColor;',
    'varying float vAlpha;',
    'void main() {',
    '  vec2 uv = gl_PointCoord - 0.5;',
    '  float d = length(uv);',
    '  if (d > 0.5) discard;',
    '  float glow = 1.0 - smoothstep(0.05, 0.5, d);',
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
  points.name = 'Ashen_GroundAsh';
  points.position.set(0, 0, 0);
  state.scene.add(points);
  state.ash = points;
}

function updateAsh(dt) {
  if (!state.ash) return;
  state.ashTime += dt;
  state.ash.material.uniforms.uTime.value = state.ashTime;
}

/* Dania's weapon attack: a forward-fired iridescent water bubble.
 * The trajectory is a shallow cubic Bezier (course Ch11 preserved), checked against walls and monsters.
 * A hit traps the monster in a floating bubble while its AI is paused (duration from the monster's weight tier).
 */
function makeBubbleGlowTexture() {
  if (state.bubbleGlowTexture) return state.bubbleGlowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(225,250,255,.95)');
  g.addColorStop(0.28, 'rgba(121,210,255,.55)');
  g.addColorStop(0.65, 'rgba(80,170,255,.16)');
  g.addColorStop(1, 'rgba(60,150,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  state.bubbleGlowTexture = new THREE.CanvasTexture(canvas);
  state.bubbleGlowTexture.colorSpace = THREE.SRGBColorSpace;
  return state.bubbleGlowTexture;
}
function getBubbleProjectileMaterial() {
  if (!state.bubbleProjectileMaterial) {
    state.bubbleProjectileMaterial = createBubbleMaterial({ opacity: 0.95, iridescence: 0.88, wobble: 0.06, tint: 0x79dcff, name: 'DaniaBubbleProjectile' });
  }
  return state.bubbleProjectileMaterial;
}
function removeBubbleProjectile(spell) {
  if (spell.group) {
    spell.group.traverse((o) => { if (o.isMesh) o.geometry?.dispose(); });
    state.scene.remove(spell.group);
  }
  if (spell.sprite && spell.sprite.material) spell.sprite.material.dispose();
}
function popBubbleProjectile(spell, position) {
  const burst = createBubbleBurst(state.scene, position || spell.group.position, 0.38);
  state.bubbleBursts.push(burst);
  GameAudio.playBubbleTrap();
}
function useCharacterSkill() {
  if (state.mode !== 'playing') return false;
  const meta = state.characterMeta;
  const skill = meta && meta.skill;
  if (!skill || !state.actions.attack) {
    showToast(state.characterId === 'robot' ? '示例机器人暂未装备专属技能' : '该角色暂未装备专属技能');
    return false;
  }
  const remaining = skillRemainingCooldown();
  if (remaining > 0.01) {
    showToast('技能冷却中：' + remaining.toFixed(1) + ' 秒');
    return false;
  }
  if (state.attacking) return false;
  if (skill.id === 'bubble') return castBubbleSpell();
  if (skill.id === 'hat') return castHatThrow();
  if (skill.id === 'charge') return castCharge();
  return false;
}
function beginSkillCast(options = {}) {
  if (!state.ready || state.mode !== 'playing') return { ok: false, reason: 'mode' };
  if (!state.actions.attack) return { ok: false, reason: 'no-skill' };
  if (state.attacking) return { ok: false, reason: 'busy' };
  const remaining = skillRemainingCooldown();
  if (remaining > 0.01) return { ok: false, reason: 'cooldown', remaining };
  if (!startAttackAnimation(options)) return { ok: false, reason: 'busy' };
  state.skillReadyAt = state.elapsed + SKILL_COOLDOWN_SECONDS;
  state.skillLastUsedAt = state.elapsed;
  updateSkillHud(true);
  return { ok: true };
}
function castBubbleSpell() {
  if (!beginSkillCast().ok) return false;
  if (state.viewMode === 'first') state.fpPitch = clamp(state.fpPitch, -0.45, 0.45);
  const root = state.playerRoot;
  const forward = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
  const right = new THREE.Vector3(Math.cos(state.yaw), 0, -Math.sin(state.yaw));
  const start = new THREE.Vector3(root.position.x, root.position.y + 1.24, root.position.z)
    .addScaledVector(forward, 0.48).addScaledVector(right, 0.28);
  const range = 18.0;
  const end = start.clone().addScaledVector(forward, range);
  end.y = Math.max(0.65, start.y - 0.1);
  const arc = state.viewMode === 'first' ? clamp(state.fpPitch * 1.1, -0.25, 0.25) : 0;
  const c1 = start.clone().addScaledVector(forward, range * 0.3);
  c1.y = start.y + 0.35 + Math.max(0, arc) * 0.3;
  const c2 = start.clone().addScaledVector(forward, range * 0.68);
  c2.y = start.y + 0.2;
  // Slight alternating curve keeps the projectile visually interesting while staying centered on the staff aim.
  state.spellSign *= -1;
  c1.addScaledVector(right, state.spellSign * 0.14);
  c2.addScaledVector(right, state.spellSign * -0.1);
  const curve = new THREE.CubicBezierCurve3(start, c1, c2, end);
  const length = Math.max(1, curve.getLength());
  const duration = Math.max(0.3, length / 17.5);
  const material = getBubbleProjectileMaterial();
  const group = new THREE.Group();
  group.name = 'DaniaBubbleProjectile';
  const main = createBubbleMesh(0.35, { material, widthSegments: 36, heightSegments: 24, renderOrder: 9 });
  group.add(main);
  const blossom = [0.09, 0.06, 0.045];
  const spots = [[0.27, 0.17, 0.15], [-0.24, 0.11, 0.18], [0.07, -0.22, 0.16]];
  for (let i = 0; i < blossom.length; i++) {
    const sub = createBubbleMesh(blossom[i], { material, widthSegments: 16, heightSegments: 10, renderOrder: 9 });
    sub.position.set(spots[i][0], spots[i][1], spots[i][2]);
    group.add(sub);
  }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeBubbleGlowTexture(), color: 0x9de8ff, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, toneMapped: false,
  }));
  halo.scale.setScalar(1.65);
  halo.renderOrder = 7;
  group.add(halo);
  group.position.copy(start);
  state.scene.add(group);
  state.spells.push({
    kind: 'bubble', curve, length, duration, speed: 17.5, radius: 0.37, hitRadius: 0.37,
    age: 0, group, main, halo, material, lastPoint: start.clone(),
  });
  GameAudio.playBubbleCast();
  emitPlayerNoise('attack');
  return true;
}
function followHatToHand(cast) {
  if (!state.hatModel || !cast || !cast.handRel || !state.hatHandBone) return;
  state.hatHandBone.updateWorldMatrix(true, false);
  const held = new THREE.Matrix4().multiplyMatrices(state.hatHandBone.matrixWorld, cast.handRel);
  held.decompose(state.hatModel.position, state.hatModel.quaternion, state.hatModel.scale);
}
function findHatFarPoint(dirX, dirZ) {
  const root = state.playerRoot;
  const baseY = root.position.y;
  let farX = root.position.x, farZ = root.position.z;
  for (let dist = 0.25; dist <= HAT_RANGE_M; dist += 0.15) {
    const px = root.position.x + dirX * dist;
    const pz = root.position.z + dirZ * dist;
    if (collidesAt(px, pz, 0.12, baseY + 1.0)) break;
    farX = px; farZ = pz;
  }
  const farY = groundHeightAt(farX, farZ, baseY) + 1.15;
  return { x: farX, z: farZ, y: farY };
}
function castHatThrow() {
  if (!state.ready || state.mode !== 'playing') return false;
  if (state.hatProjectile || (state.hatCast && !state.hatCast.released)) return false;
  if (!beginSkillCast().ok) return false;
  const dirX = -Math.sin(state.yaw);
  const dirZ = -Math.cos(state.yaw);
  if (state.playerRoot) {
    state.facing = wrapYaw(state.yaw + Math.PI);
    state.playerRoot.rotation.y = state.facing;
  }
  state.hatCast = {
    startedAt: state.elapsed,
    action: state.attackAction,
    dirX, dirZ,
    far: findHatFarPoint(dirX, dirZ),
    spawned: false, released: false,
    handRel: null,
  };
  state.lastHatHit = null;
  if (state.hatModel) state.hatModel.visible = false;
  return true;
}
function updateHatSkill() {
  if (state.hatCast && !state.hatCast.released) {
    const cast = state.hatCast;
    const actionTime = cast.action && cast.action.isRunning() ? cast.action.time : Math.max(0, state.elapsed - cast.startedAt);
    if (state.playerVisual) state.playerVisual.updateMatrixWorld(true);
    if (!cast.spawned && actionTime >= HAT_GRAB_TIME) {
      if (state.hatModel) {
        const localPos = state.hatHeadLocal || new THREE.Vector3(0, 1.65, 0);
        const worldPos = localPos.clone().applyMatrix4(state.playerVisual.matrixWorld);
        const worldQuat = state.playerVisual.getWorldQuaternion(new THREE.Quaternion());
        state.hatModel.position.copy(worldPos);
        state.hatModel.quaternion.copy(worldQuat);
        state.hatModel.scale.set(1, 1, 1);
        state.hatModel.visible = true;
        if (state.hatHandBone) {
          state.hatHandBone.updateWorldMatrix(true, false);
          const hatMatrix = new THREE.Matrix4().compose(worldPos, worldQuat, new THREE.Vector3(1, 1, 1));
          cast.handRel = state.hatHandBone.matrixWorld.clone().invert().multiply(hatMatrix);
        }
      }
      cast.spawned = true;
    }
    if (cast.spawned && actionTime >= HAT_RELEASE_TIME) {
      followHatToHand(cast);
      cast.released = true;
      state.hatCast = null;
      const start = state.hatModel ? state.hatModel.position.clone() : new THREE.Vector3(state.playerRoot.position.x, state.playerRoot.position.y + 1.24, state.playerRoot.position.z);
      const far = new THREE.Vector3(cast.far.x, cast.far.y, cast.far.z);
      const outDuration = Math.max(0.22, Math.hypot(cast.far.x - start.x, cast.far.z - start.z) / HAT_LAUNCH_SPEED_MPS);
      const returnTarget = new THREE.Vector3();
      if (state.hatHandBone) state.hatHandBone.getWorldPosition(returnTarget);
      else returnTarget.set(start.x, start.y, start.z);
      const returnDistance = Math.hypot(far.x - returnTarget.x, far.z - returnTarget.z);
      state.hatProjectile = {
        startedAt: state.elapsed,
        start, far,
        dirX: cast.dirX, dirZ: cast.dirZ,
        rightX: Math.cos(state.yaw), rightZ: -Math.sin(state.yaw),
        outDuration,
        returnDuration: Math.max(0.32, returnDistance / HAT_RETURN_SPEED_MPS),
        releaseQuat: state.hatModel ? state.hatModel.quaternion.clone() : new THREE.Quaternion(),
        hitIds: new Set(),
        hits: 0,
        _returnTarget: returnTarget,
      };
      emitPlayerNoise('attack');
      return;
    }
    if (cast.spawned) followHatToHand(cast);
    return;
  }
  const p = state.hatProjectile;
  if (!p) return;
  const age = Math.max(0, state.elapsed - p.startedAt);
  const outT = Math.min(1, age / Math.max(0.01, p.outDuration));
  const backT = Math.min(1, Math.max(0, (age - p.outDuration) / Math.max(0.01, p.returnDuration)));
  let pos;
  if (age <= p.outDuration) {
    const e = 1 - Math.pow(1 - outT, 2.2);
    const lateral = Math.sin(Math.PI * outT) * 0.30;
    pos = new THREE.Vector3(
      p.start.x + (p.far.x - p.start.x) * e + p.rightX * lateral,
      p.start.y + (p.far.y - p.start.y) * e + Math.sin(Math.PI * outT) * 0.12,
      p.start.z + (p.far.z - p.start.z) * e + p.rightZ * lateral,
    );
  } else {
    if (state.hatHandBone) {
      state.playerVisual.updateMatrixWorld(true);
      state.hatHandBone.getWorldPosition(p._returnTarget);
    }
    const e = backT * backT * (3 - 2 * backT);
    const lateral = -Math.sin(Math.PI * backT) * 0.18;
    pos = new THREE.Vector3(
      p.far.x + (p._returnTarget.x - p.far.x) * e + p.rightX * lateral,
      p.far.y + (p._returnTarget.y - p.far.y) * e + Math.sin(Math.PI * backT) * 0.16,
      p.far.z + (p._returnTarget.z - p.far.z) * e + p.rightZ * lateral,
    );
  }
  if (state.hatModel) {
    state.hatModel.position.copy(pos);
    state.hatModel.visible = true;
    const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.16, 0, 0.1));
    const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), age * 15.0);
    const flightQ = tilt.multiply(spin);
    const blend = Math.min(1, age / 0.14);
    if (blend < 1) state.hatModel.quaternion.copy(p.releaseQuat).slerp(flightQ, blend);
    else state.hatModel.quaternion.copy(flightQ);
    state.hatModel.scale.set(1, 1, 1);
  }
  if (state.mode === 'playing' && state.monsterSystem && state.monstersEnabled) {
    const hit = state.monsterSystem.launchMonsterAt(pos.x, pos.y, pos.z, HAT_HIT_RADIUS, {
      target: { x: p.far.x, z: p.far.z }, exclude: p.hitIds, stunSeconds: HAT_STUN_SECONDS,
    });
    if (hit) {
      p.hitIds.add(hit.id);
      p.hits += 1;
      state.lastHatHit = hit;
      showToast('礼帽命中：' + hit.name + ' 被击飞', 1600);
    }
  }
  if (age >= p.outDuration + p.returnDuration) {
    if (state.hatModel) state.hatModel.visible = false;
    state.hatProjectile = null;
  }
}
function castCharge() {
  if (!state.ready || state.mode !== 'playing') return false;
  if (!beginSkillCast({ endMargin: 0.02 }).ok) return false;
  const dirX = -Math.sin(state.yaw);
  const dirZ = -Math.cos(state.yaw);
  if (state.playerRoot) {
    state.facing = wrapYaw(state.yaw + Math.PI);
    state.playerRoot.rotation.y = state.facing;
  }
  const clip = state.actions.attack ? state.actions.attack.getClip() : null;
  const duration = Math.max(0.25, (clip ? clip.duration : 0.66) - 0.02);
  state.charging = {
    startedAt: state.elapsed,
    duration,
    dirX, dirZ,
    speed: RUN_SPEED * CHARGE_SPEED_MULTIPLIER,
    hitIds: new Set(),
    hits: 0,
    noiseTimer: 0.06,
    stuckTime: 0,
    distance: 0,
    lastStepSpeed: 0,
  };
  state.lastChargeHit = null;
  state.moving = true;
  emitPlayerNoise('charge');
  return true;
}
function updateChargeMovement(dt) {
  const charge = state.charging;
  const root = state.playerRoot;
  if (!charge || !root) return;
  if (!state.attacking) { state.charging = null; state.moving = false; return; }
  const elapsed = Math.max(0, state.elapsed - charge.startedAt);
  const beforeX = root.position.x, beforeZ = root.position.z;
  tryMove(charge.dirX * charge.speed * dt, charge.dirZ * charge.speed * dt);
  const moved = Math.hypot(root.position.x - beforeX, root.position.z - beforeZ);
  charge.distance = (charge.distance || 0) + moved;
  charge.lastStepSpeed = dt > 1e-5 ? moved / dt : 0;
  state.moving = moved > 0.0005;
  if (moved < 0.0005) charge.stuckTime += dt;
  else charge.stuckTime = 0;
  root.rotation.y = state.facing;
  if (state.monsterSystem && state.monstersEnabled) {
    const hit = state.monsterSystem.launchMonsterAt(
      root.position.x + charge.dirX * 0.55, root.position.y + 1.0, root.position.z + charge.dirZ * 0.55, CHARGE_HIT_RADIUS,
      { direction: { x: charge.dirX, z: charge.dirZ }, distance: CHARGE_KNOCKBACK_M, exclude: charge.hitIds, stunSeconds: CHARGE_STUN_SECONDS },
    );
    if (hit) {
      charge.hitIds.add(hit.id);
      charge.hits += 1;
      state.lastChargeHit = hit;
      showToast('冲撞命中：' + hit.name + ' 被顶飞', 1500);
    }
  }
  charge.noiseTimer -= dt;
  if (charge.noiseTimer <= 0) {
    charge.noiseTimer = 0.12;
    GameAudio.playFootstep();
    emitPlayerNoise('run');
  }
  if (elapsed >= charge.duration || charge.stuckTime > 0.16) {
    state.charging = null;
    state.moving = false;
    if (state.attacking) state.attackEnd = Math.min(state.attackEnd, state.elapsed);
  }
}
function updateBubbleBursts(dt) {
  for (let i = state.bubbleBursts.length - 1; i >= 0; i--) {
    const burst = state.bubbleBursts[i];
    burst.age += dt;
    const t = clamp(burst.age / burst.duration, 0, 1);
    const scale = 1 + t * 2.8;
    burst.ring.scale.setScalar(scale);
    burst.material.opacity = (1 - t) * 0.85;
    if (t >= 1) {
      state.scene.remove(burst.ring);
      burst.ring.geometry.dispose();
      burst.material.dispose();
      state.bubbleBursts.splice(i, 1);
    }
  }
}
function updateSpells(dt) {
  updateHatSkill();
  if (state.bubbleProjectileMaterial) setBubbleTime(state.bubbleProjectileMaterial, state.elapsed);
  if (state.stealthAura && state.stealthAura.mesh.visible) {
    setBubbleTime(state.stealthAura.material, state.elapsed);
    if (state.playerRoot) {
      state.stealthAura.mesh.position.set(state.playerRoot.position.x, state.playerRoot.position.y + 1.02, state.playerRoot.position.z);
      state.stealthAura.mesh.rotation.y += dt * 0.4;
    }
  }
  for (let i = state.spells.length - 1; i >= 0; i--) {
    const spell = state.spells[i];
    if (spell.kind !== 'bubble') { state.spells.splice(i, 1); continue; }
    spell.age += dt;
    const t = clamp(spell.age / spell.duration, 0, 1);
    const point = spell.curve.getPoint(t);
    spell.lastPoint.copy(point);
    spell.group.position.copy(point);
    spell.group.rotation.y += dt * 2.5;
    spell.group.rotation.x = Math.sin(spell.age * 8.0) * 0.18;
    if (spell.main) spell.main.scale.setScalar(1 + Math.sin(spell.age * 12.0) * 0.055);
    if (spell.halo) spell.halo.material.opacity = 0.42 + Math.sin(spell.age * 9.0) * 0.12;
    let consumed = false;
    // Monsters take priority over walls so a bubble aimed at a target on the edge of cover still catches it.
    if (state.monsterSystem && state.monstersEnabled) {
      const trap = state.monsterSystem.trapMonsterAt(point.x, point.y, point.z, spell.hitRadius, getBubbleTrapSecondsBase());
      if (trap) {
        popBubbleProjectile(spell, point);
        removeBubbleProjectile(spell);
        state.spells.splice(i, 1);
        state.lastTrapInfo = trap;
        showToast('水泡命中：' + trap.name + ' 被浮空困住 ' + Number(trap.seconds).toFixed(1) + ' 秒', 1900);
        consumed = true;
      }
    }
    if (consumed) continue;
    if (t >= 1) {
      popBubbleProjectile(spell, point);
      removeBubbleProjectile(spell);
      state.spells.splice(i, 1);
      continue;
    }
    const blockedByWorld = collidesAt(point.x, point.z, 0.14, Math.max(0.15, point.y));
    if (blockedByWorld) {
      popBubbleProjectile(spell, point);
      removeBubbleProjectile(spell);
      state.spells.splice(i, 1);
    }
  }
  updateBubbleBursts(dt);
}
/* ---------- monster / stealth / revive armor ---------- */
function getBubbleTrapSecondsBase() {
  return Number(state.monsterData && state.monsterData.bubbleTrapBaseSeconds) || BUBBLE_TRAP_BASE_SECONDS;
}
function isStealthed() { return state.elapsed < state.stealthUntil; }
function getStealthRemaining() { return Math.max(0, state.stealthUntil - state.elapsed); }
function playerTargetableByMonsters() {
  return state.mode === 'playing' && !isStealthed();
}
function getStealthAura() {
  if (state.stealthAura) return state.stealthAura;
  if (!state.scene) return null;
  const material = createBubbleMaterial({ opacity: 0.55, iridescence: 0.72, wobble: 0.028, tint: 0xb8e7ff, name: 'ReviveStealthAura' });
  const mesh = createBubbleMesh(0.98, { material, widthSegments: 30, heightSegments: 22, renderOrder: 7 });
  mesh.name = 'ReviveStealthAura';
  mesh.visible = false;
  state.scene.add(mesh);
  state.stealthAura = { mesh, material };
  return state.stealthAura;
}
function updateStealthVisual() {
  const aura = getStealthAura();
  if (!aura) return;
  const active = state.mode === 'playing' && isStealthed();
  aura.mesh.visible = active;
  if (active && state.playerRoot) {
    aura.mesh.position.set(state.playerRoot.position.x, state.playerRoot.position.y + 1.05, state.playerRoot.position.z);
    aura.mesh.scale.setScalar(1 + Math.sin(state.elapsed * 4.4) * 0.04);
    setBubbleTime(aura.material, state.elapsed);
  }
}
function getClosedDoorSegmentsForMonsters() {
  const segments = [];
  if (!state.doors) return segments;
  for (const door of state.doors.values()) {
    const rec = door && door.rec;
    if (!rec || !rec.closed_blocks_passage || door.open) continue;
    const edge = rec.edge;
    if (!edge || edge[0] === 'boundary') continue;
    const [type, ix, iy] = edge;
    if (type === 'v') segments.push({ x1: ix * CELL_M, z1: -iy * CELL_M, x2: ix * CELL_M, z2: -(iy + 1) * CELL_M });
    else segments.push({ x1: ix * CELL_M, z1: -iy * CELL_M, x2: (ix + 1) * CELL_M, z2: -iy * CELL_M });
  }
  return segments;
}
function consumeItem(id, quantity = 1) {
  let remaining = Math.max(0, Math.floor(Number(quantity) || 0));
  const consumed = remaining;
  for (const slots of [state.hotbar, state.bag]) {
    for (let i = 0; i < slots.length && remaining > 0; i++) {
      const slot = slots[i];
      if (!slot || slot.id !== id) continue;
      const take = Math.min(remaining, slot.count);
      slot.count -= take;
      remaining -= take;
      if (slot.count <= 0) slots[i] = null;
    }
  }
  const used = consumed - remaining;
  if (used > 0) {
    rebuildInventoryTotals();
    renderInventoryUi();
  }
  return used;
}
function handleMonsterLockOn(monster) {
  GameAudio.playMonsterLock();
  if (state.elapsed - state.lastLockToastAt > 2.4) {
    state.lastLockToastAt = state.elapsed;
    const ai = monster && monster.def && monster.def.ai;
    const verb = ai === 'hearing' ? '循声锁定了你' : ai === 'ghost' ? '感知到了你' : '发现了你';
    showToast('被锁定 · ' + (monster && monster.name ? monster.name : '怪物') + ' ' + verb, 1500);
  }
}
function handleMonsterCapture(monster) {
  if (state.mode !== 'playing' || isStealthed()) return false;
  if (!state.monsterSystem || !state.monsterSystem.enabled) return false;
  state.monsterCaptureCount += 1;
  if (itemCount('revive_armor') > 0 && consumeItem('revive_armor', 1) > 0) {
    const item = ITEMS.revive_armor || {};
    const cfg = item.autoRevive || {};
    const seconds = Math.max(0.1, Number(cfg.stealthSeconds) || REVIVE_ARMOR_STEALTH_SECONDS);
    state.stealthUntil = state.elapsed + seconds;
    state.stealthStartedAt = state.elapsed;
    state.reviveArmorTriggers += 1;
    GameAudio.playReviveArmor();
    GameAudio.setChaseMusic(false);
    getStealthAura();
    updateStealthVisual();
    updateMonsterHud(performance.now(), true);
    showToast('复活甲触发：免疫此次死亡 · 隐匿 ' + seconds + ' 秒，怪物无法主动锁定你', 2800);
    return true;
  }
  // Multiplayer hook: when other players are present, the local player would enter a downed state
  // and an ally carrying a revive armor could aim at the body to revive (effect: revive only).
  // This single-player build never has other players, so a capture without revive armor is a loss.
  state.lastCaptorName = monster && monster.name ? monster.name : '怪物';
  if (state.otherPlayersAlive > 0) {
    enterDownedState(monster);
    return false;
  }
  triggerLose('monster');
  return false;
}
function enterDownedState(monster) {
  if (state.mode !== 'playing') return;
  // Reserved for the future co-op mode. The current game has only one player, so this path is not reached.
  state.mode = 'downed';
  state.keys.clear();
  hideMonsterStatusUi();
  GameAudio.setChaseMusic(false);
  showToast('你倒下了 · 等待队友带着复活甲来救援', 2600);
}
function reviveDownedPlayer(target, reviver = null) {
  // Design hook for co-op: one revive armor from the reviver is consumed; target is revived without stealth.
  if (!target || target.id === (reviver && reviver.id) && state.otherPlayersAlive <= 0) return false;
  if (itemCount('revive_armor') <= 0) return false;
  if (!consumeItem('revive_armor', 1)) return false;
  if (target && typeof target.onRevive === 'function') target.onRevive({ stealth: false });
  return true;
}
function updateMonsterHud(now = performance.now(), force = false) {
  if (!force && now - state.lastMonsterHudUpdate < 80) return;
  state.lastMonsterHudUpdate = now;
  const playing = state.mode === 'playing';
  const stealthRemaining = playing ? getStealthRemaining() : 0;
  const system = state.monsterSystem;
  let chasers = 0;
  if (system && system.enabled && playing) {
    for (const m of system.monsters) if (m.state === 'chase' || m.state === 'attack') chasers += 1;
  }
  state.monsterChaseCount = chasers;
  if (ui.chaseStatus) {
    const show = playing && chasers > 0 && stealthRemaining <= 0;
    ui.chaseStatus.hidden = !show;
    if (show && ui.chaseCount) ui.chaseCount.textContent = String(chasers);
  }
  if (ui.stealthStatus) {
    const show = playing && stealthRemaining > 0.01;
    ui.stealthStatus.hidden = !show;
    if (show && ui.stealthTime) ui.stealthTime.textContent = String(Math.ceil(stealthRemaining));
  }
}
function hideMonsterStatusUi() {
  if (ui.chaseStatus) ui.chaseStatus.hidden = true;
  if (ui.stealthStatus) ui.stealthStatus.hidden = true;
  if (state.stealthAura) state.stealthAura.mesh.visible = false;
}
async function setupMonsters() {
  if (!state.monsterData) return null;
  const system = createMonsterSystem({
    scene: state.scene,
    monsterData: state.monsterData,
    layout: state.layout,
    layoutPoint,
    collidesAt,
    solids: state.solids,
    getPlayer: () => {
      const p = state.playerRoot ? state.playerRoot.position : { x: 0, y: 0, z: 0 };
      return { x: p.x, y: p.y, z: p.z, targetable: playerTargetableByMonsters(), carriesCore: state.shardCount > 0, stealthed: isStealthed() };
    },
    getDoorSegments: getClosedDoorSegmentsForMonsters,
    getDoors: () => state.doors,
    getElapsed: () => state.elapsed,
    enabled: MONSTERS_START_ENABLED,
    visionVisible: MONSTER_VISION_START_VISIBLE,
    onLockOn: handleMonsterLockOn,
    onCapture: handleMonsterCapture,
    onChaseChange: (active) => { GameAudio.setChaseMusic(active); },
    onXiyiDispel: () => {
      showToast('希夷在光中消散 · 5 秒后会在场上随机位置重新出现', 2400);
      GameAudio.playItemUse();
    },
    playerSpawn: (() => { const v = B(SPAWN_B[0], SPAWN_B[1], 0); return { x: v.x, z: v.z }; })(),
    audio: GameAudio,
  });
  const ok = await system.load();
  state.monsterSystem = system;
  state.monstersEnabled = system.enabled;
  state.monsterVisionVisible = system.visionVisible;
  if (!ok) console.warn('[ashen] monsters are unavailable in this session');
  return system;
}
function setBlindActive(active) {
  state.blindActive = !!active;
  if (ui.blindVeil) ui.blindVeil.hidden = !state.blindActive;
}
function updateMonsters(dt) {
  const system = state.monsterSystem;
  const wasBlind = !!state.blindActive;
  let effects = null;
  if (system && system.enabled) {
    system.update(dt, state.elapsed);
    if (typeof system.getPlayerEffects === 'function') effects = system.getPlayerEffects();
  }
  const nextBlind = !!(effects && effects.blinded && state.mode === 'playing' && !isStealthed());
  setBlindActive(nextBlind);
  if (nextBlind && !wasBlind) {
    GameAudio.playMonsterLock();
    showToast('希夷触碰了你 · 视野收缩、移动变慢 · 丢下全部核心可解除', 2600);
  }
  state.monstersEnabled = !!(system && system.enabled);
  updateStealthVisual();
  updateMonsterHud(performance.now());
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
    const passThrough = PASS_THROUGH_DOOR_IDS.includes(rec.id);
    state.doors.set(rec.id, {
      rec,
      leaves: [],
      open: passThrough,
      raw: passThrough ? 1 : 0,
      target: passThrough ? 1 : 0,
      passThrough,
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
  if (!door || door.passThrough) return false;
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
  if (!options.silent) {
    GameAudio.playDoor(open);
    emitPlayerNoise(open ? 'door_open' : 'door_close');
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
    if (door.passThrough) continue;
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
      return { text: 'E · 撤离门被灰幕封锁：还需 ' + (SHARD_DEFS.length - state.shardCount) + ' 枚余烬核心', locked: true };
    }
    return { text: 'E · 通过撤离门离开灰幕回廊', locked: false };
  }
  return { text: 'E · ' + (door.open ? '关闭 ' : '开启 ') + rec.name_zh, locked: false };
}

function shardPickDistance(shard) {
  if (!state.playerRoot || !shard) return Infinity;
  const p = state.playerRoot.position;
  const base = shard.group ? shard.group.position : shard.position;
  // Pick against the floating crystal, not the base of the pillar.
  const targetY = (base ? base.y : 0) + 1.25;
  return Math.hypot(p.x - shard.position.x, p.y + 1.0 - targetY, p.z - shard.position.z);
}
function nearestShardInPickRange() {
  if (!state.playerRoot) return null;
  let best = null, bestDistance = Infinity;
  for (const shard of state.shards) {
    if (shard.collected) continue;
    const distance = shardPickDistance(shard);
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

function showPromptForTarget(target, nearby = false) {
  if (!target) { hideAimPrompt(); return; }
  if (target.type === 'chest') {
    setAimPrompt({
      text: target.inRange ? (nearby ? '附近 · E 开启宝箱' : 'E · 开启宝箱') : 'E · 靠近宝箱后可用',
      locked: !target.inRange,
    });
    return;
  }
  if (target.type === 'door') {
    const prompt = target.prompt || doorPrompt(target.door);
    const text = !target.inRange && !prompt.locked ? 'E · 靠近门后可用' : (nearby ? '附近 · ' : '') + prompt.text;
    setAimPrompt({ text, locked: prompt.locked || !target.inRange });
    return;
  }
  if (target.type === 'shard') {
    setAimPrompt({
      text: target.inRange ? 'E · 拾取 ' + target.shard.def.name + '的余烬核心' : 'E · 靠近后拾取余烬核心',
      locked: !target.inRange,
    });
    return;
  }
  if (target.type === 'drop') {
    const item = ITEMS[target.drop.itemId] || { name: '道具' };
    const countLabel = target.drop.count > 1 ? ' ×' + target.drop.count : '';
    setAimPrompt({
      text: target.inRange ? 'E · 拾取 ' + item.name + countLabel : 'E · 靠近后拾取 ' + item.name,
      locked: !target.inRange,
    });
    return;
  }
  hideAimPrompt();
}
function updatePrompt() {
  if (state.mode !== 'playing') { hideAimPrompt(); return; }
  const target = findAimedTarget();
  if (target) { showPromptForTarget(target); return; }
  // Even when the crosshair is not exactly on a chest or door, show the E prompt for a
  // nearby interactable. This makes "walk close and press E" discoverable without forcing
  // the player to hunt for the tiny hitbox.
  const nearest = pickInteractionTarget();
  if (nearest) {
    if (nearest.type === 'chest') showPromptForTarget({ type: 'chest', chest: nearest.chest, inRange: true }, true);
    else if (nearest.type === 'door') showPromptForTarget({ type: 'door', door: nearest.door, inRange: true, prompt: doorPrompt(nearest.door) }, true);
    return;
  }
  const drop = nearestDropInPickRange();
  if (drop) {
    showPromptForTarget({ type: 'drop', drop, inRange: true }, true);
    return;
  }
  const shard = nearestShardInPickRange();
  if (shard) {
    showPromptForTarget({ type: 'shard', shard, inRange: true }, true);
    return;
  }
  hideAimPrompt();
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
  const aimed = findAimedTarget();
  // Aimed targets win over proximity fallback. In particular, E aimed at a chest opens
  // that chest even when a door is slightly closer to the player.
  if (aimed) {
    if (aimed.type === 'shard') {
      if (aimed.inRange) collectShard(aimed.shard);
      else showToast('距离太远，靠近核心后再拾取');
      return;
    }
    if (aimed.type === 'drop') {
      if (aimed.inRange) pickUpDroppedItem(aimed.drop);
      else showToast('距离太远，靠近掉落物后再拾取');
      return;
    }
    if (aimed.type === 'chest') {
      if (aimed.inRange) openChest(aimed.chest);
      else showToast('距离太远，靠近宝箱后再打开');
      return;
    }
    if (aimed.type === 'door') { interactWithDoor(aimed.door); return; }
  }
  const target = pickInteractionTarget();
  if (target) {
    if (target.type === 'chest') openChest(target.chest);
    else interactWithDoor(target.door);
    return;
  }
  const drop = nearestDropInPickRange();
  if (drop) { pickUpDroppedItem(drop); return; }
  const shard = nearestShardInPickRange();
  if (shard) collectShard(shard);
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
    const base = def.pos_m ? layoutPoint(def.pos_m) : cellCenter(def.cell);
    if (def.baseY) base.y = def.baseY;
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
      itemId: def.itemId,
      position: base,
      collected: false,
      manualPickup: false,
      scored: false,
    });
  });
}

/* ---------- treasure chests ---------- */
let chestMaterials = null;
let chestGoldTexture = null;
let chestRayTexture = null;
let chestWoodTexture = null;
let chestSparkTexture = null;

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

  // Wooden plank texture for the new dungeon chest.
  const wood = document.createElement('canvas'); wood.width = 512; wood.height = 512;
  const wctx = wood.getContext('2d');
  let seed = 20261222;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const base = wctx.createLinearGradient(0, 0, 0, 512);
  base.addColorStop(0, '#5b331a'); base.addColorStop(0.48, '#452412'); base.addColorStop(1, '#2d170d');
  wctx.fillStyle = base; wctx.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 4; row++) {
    const y0 = row * 128;
    wctx.fillStyle = row % 2 ? 'rgba(255,197,130,.045)' : 'rgba(0,0,0,.055)';
    wctx.fillRect(0, y0, 512, 128);
    for (let i = 0; i < 26; i++) {
      const y = y0 + 8 + rand() * 112;
      wctx.beginPath();
      wctx.moveTo(0, y);
      for (let x = 0; x <= 512; x += 32) wctx.lineTo(x, y + Math.sin(x * 0.017 + i + row) * (3 + rand() * 7));
      wctx.strokeStyle = rand() > 0.5 ? 'rgba(20,9,4,.24)' : 'rgba(255,186,118,.10)';
      wctx.lineWidth = 1 + rand() * 2.2;
      wctx.stroke();
    }
    wctx.fillStyle = 'rgba(8,4,2,.75)'; wctx.fillRect(0, y0 + 123, 512, 5);
    wctx.fillStyle = 'rgba(255,195,130,.10)'; wctx.fillRect(0, y0 + 128, 512, 2);
  }
  for (let i = 0; i < 5; i++) {
    const kx = 100 + rand() * 320, ky = 40 + rand() * 420, kr = 13 + rand() * 21;
    const kg = wctx.createRadialGradient(kx, ky, 1, kx, ky, kr * 1.6);
    kg.addColorStop(0, 'rgba(18,8,4,.82)'); kg.addColorStop(0.55, 'rgba(55,25,10,.55)'); kg.addColorStop(1, 'rgba(60,28,12,0)');
    wctx.fillStyle = kg; wctx.beginPath(); wctx.ellipse(kx, ky, kr * 1.5, kr, 0, 0, Math.PI * 2); wctx.fill();
  }
  for (let i = 0; i < 15; i++) {
    wctx.strokeStyle = 'rgba(255,199,144,.12)'; wctx.lineWidth = 1;
    const x = rand() * 512, y = rand() * 512;
    wctx.beginPath(); wctx.moveTo(x, y); wctx.lineTo(x + rand() * 90, y + rand() * 30); wctx.stroke();
  }
  chestWoodTexture = new THREE.CanvasTexture(wood);
  chestWoodTexture.colorSpace = THREE.SRGBColorSpace;
  chestWoodTexture.wrapS = THREE.RepeatWrapping;
  chestWoodTexture.wrapT = THREE.RepeatWrapping;
  chestWoodTexture.repeat.set(1.4, 1.0);

  // Small star/dust sprite for the gold sparkles spilling from the base.
  const spark = document.createElement('canvas'); spark.width = 64; spark.height = 64;
  const sctx = spark.getContext('2d');
  const sg = sctx.createRadialGradient(32, 32, 0, 32, 32, 31);
  sg.addColorStop(0, 'rgba(255,252,224,1)'); sg.addColorStop(0.2, 'rgba(255,220,126,.98)');
  sg.addColorStop(0.52, 'rgba(255,171,67,.45)'); sg.addColorStop(1, 'rgba(255,135,30,0)');
  sctx.fillStyle = sg; sctx.fillRect(0, 0, 64, 64);
  sctx.strokeStyle = 'rgba(255,233,167,.8)'; sctx.lineWidth = 2;
  sctx.beginPath(); sctx.moveTo(32, 4); sctx.lineTo(32, 60); sctx.moveTo(4, 32); sctx.lineTo(60, 32); sctx.stroke();
  chestSparkTexture = new THREE.CanvasTexture(spark);
  chestSparkTexture.colorSpace = THREE.SRGBColorSpace;
}

function makeChestMaterials() {
  if (chestMaterials) return chestMaterials;
  chestMaterials = {
    wood: new THREE.MeshStandardMaterial({ map: chestWoodTexture, color: 0xffffff, roughness: 0.62, metalness: 0.03 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x22130b, roughness: 0.8, metalness: 0.02 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd9a84a, roughness: 0.28, metalness: 0.86, emissive: 0x3a1e06, emissiveIntensity: 0.34 }),
    goldDark: new THREE.MeshStandardMaterial({ color: 0x87602d, roughness: 0.4, metalness: 0.8 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x2a211b, roughness: 0.46, metalness: 0.76 }),
    gem: new THREE.MeshStandardMaterial({ color: 0x4adfff, roughness: 0.12, metalness: 0.18, emissive: 0x22a5d4, emissiveIntensity: 1.55 }),
    innerGlow: new THREE.MeshBasicMaterial({ color: 0xffc35a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
  };
  return chestMaterials;
}

function createChestModel() {
  makeChestTextures();
  const m = makeChestMaterials();
  const group = new THREE.Group();
  const lidPivot = new THREE.Group();
  lidPivot.name = 'ChestLidPivot';
  lidPivot.position.set(0, 0.66, -0.44);
  group.add(lidPivot);
  const baseParts = [];
  const lidParts = [];
  const add = (bucket, geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    g.clearGroups();
    if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
    if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    g.translate(x, y, z);
    bucket.push({ geometry: g, material });
  };
  const addBox = (bucket, material, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => add(bucket, new THREE.BoxGeometry(w, h, d), material, x, y, z, rx, ry, rz);
  const addSphere = (bucket, material, r, x, y, z, sx = 1, sy = 1, sz = 1) => add(bucket, new THREE.SphereGeometry(r, 10, 7), material, x, y, z, 0, 0, 0, sx, sy, sz);

  /* ---------- ornate base ---------- */
  // clawed feet
  for (const fx of [-0.52, 0.52]) for (const fz of [-0.31, 0.31]) {
    addSphere(baseParts, m.goldDark, 0.105, fx, 0.085, fz, 1.0, 0.68, 1.08);
    addBox(baseParts, m.iron, 0.2, 0.045, 0.07, fx, 0.025, fz * 1.28);
  }
  // plinth, body, rims
  addBox(baseParts, m.woodDark, 1.33, 0.09, 0.87, 0, 0.14, 0);
  addBox(baseParts, m.goldDark, 1.35, 0.035, 0.89, 0, 0.19, 0);
  addBox(baseParts, m.wood, 1.28, 0.40, 0.82, 0, 0.38, 0);
  addBox(baseParts, m.gold, 1.38, 0.07, 0.90, 0, 0.615, 0);
  addBox(baseParts, m.goldDark, 1.36, 0.028, 0.88, 0, 0.572, 0);
  // dark plank seams on the front and back faces
  for (const z of [-0.415, 0.415]) {
    for (const y of [0.285, 0.385, 0.485]) addBox(baseParts, m.woodDark, 1.03, 0.014, 0.012, 0, y, z);
  }
  // broad vertical gold straps (front/back/top/bottom wrap)
  for (const x of [-0.45, 0, 0.45]) {
    addBox(baseParts, m.gold, 0.072, 0.42, 0.855, x, 0.38, 0);
  }
  // corner guards / brackets
  for (const x of [-0.615, 0.615]) {
    for (const z of [-0.382, 0.382]) {
      addBox(baseParts, m.goldDark, 0.055, 0.40, 0.055, x, 0.38, z);
      addBox(baseParts, m.gold, 0.095, 0.04, 0.075, x, 0.19, z);
      addBox(baseParts, m.goldDark, 0.085, 0.04, 0.075, x, 0.57, z);
    }
    // side ring handles
    addBox(baseParts, m.goldDark, 0.055, 0.15, 0.12, x < 0 ? -0.645 : 0.645, 0.38, 0);
    add(baseParts, new THREE.TorusGeometry(0.115, 0.022, 7, 20), m.gold, x < 0 ? -0.70 : 0.70, 0.34, 0, 0, Math.PI / 2, 0);
  }
  // rivets along the front straps and upper rim
  for (const x of [-0.45, 0.45]) {
    for (const y of [0.27, 0.38, 0.49]) addSphere(baseParts, m.goldDark, 0.023, x, y, 0.447);
  }
  for (const x of [-0.58, -0.3, 0.3, 0.58]) addSphere(baseParts, m.goldDark, 0.021, x, 0.622, 0.468);

  // lock escutcheon
  const shield = new THREE.Shape();
  shield.moveTo(-0.15, 0.16); shield.lineTo(0.15, 0.16); shield.lineTo(0.175, 0.075);
  shield.lineTo(0.145, 0.01); shield.quadraticCurveTo(0.15, -0.09, 0.085, -0.15);
  shield.quadraticCurveTo(0.035, -0.20, 0, -0.23); shield.quadraticCurveTo(-0.035, -0.20, -0.085, -0.15);
  shield.quadraticCurveTo(-0.15, -0.09, -0.145, 0.01); shield.lineTo(-0.175, 0.075); shield.closePath();
  add(baseParts, new THREE.ExtrudeGeometry(shield, { depth: 0.045, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 12 }), m.gold, 0, 0.455, 0.418);
  const shieldInner = shield.clone();
  add(baseParts, new THREE.ExtrudeGeometry(shieldInner, { depth: 0.016, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 12 }), m.goldDark, 0, 0.445, 0.466, 0, 0, 0, 0.76, 0.76, 1);
  // gem in a gold bezel
  add(baseParts, new THREE.TorusGeometry(0.068, 0.016, 8, 22), m.gold, 0, 0.52, 0.488);
  add(baseParts, new THREE.OctahedronGeometry(0.062, 0), m.gem, 0, 0.52, 0.505, 0, 0, 0, 1, 1.25, 0.55);
  // keyhole
  add(baseParts, new THREE.CylinderGeometry(0.032, 0.032, 0.026, 14), m.iron, 0, 0.41, 0.49, Math.PI / 2, 0, 0);
  addBox(baseParts, m.iron, 0.032, 0.075, 0.024, 0, 0.365, 0.49);
  for (const [rx, ry] of [[-0.115, 0.60], [0.115, 0.60], [-0.105, 0.315], [0.105, 0.315]]) addSphere(baseParts, m.goldDark, 0.022, rx, ry, 0.465);
  // ornamental little curls beside the lock
  add(baseParts, new THREE.TorusGeometry(0.06, 0.012, 6, 16, Math.PI), m.goldDark, -0.215, 0.43, 0.462, 0, 0, 0.5);
  add(baseParts, new THREE.TorusGeometry(0.06, 0.012, 6, 16, Math.PI), m.goldDark, 0.215, 0.43, 0.462, 0, 0, -0.5);

  /* ---------- domed lid ---------- */
  const lidSection = (expand = 0) => {
    const d = 0.86, h = 0.32, e = expand;
    const s = new THREE.Shape();
    s.moveTo(-e, -e); s.lineTo(d + e, -e); s.lineTo(d + e, 0.06 + e);
    s.bezierCurveTo(d * 0.95, 0.22 + e, d * 0.74, h + e, d * 0.5, h + e);
    s.bezierCurveTo(d * 0.26, h + e, d * 0.05, 0.22 + e, -e, 0.06 + e);
    s.closePath();
    return s;
  };
  const lidGeometry = (width, expand = 0) => {
    const g = new THREE.ExtrudeGeometry(lidSection(expand), { depth: width, bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.02, bevelSegments: 2, steps: 1, curveSegments: 20 });
    g.rotateY(-Math.PI / 2);
    g.translate(width / 2, 0, 0);
    return g;
  };
  add(lidParts, lidGeometry(1.32, 0), m.wood, 0, 0, 0);
  for (const x of [-0.62, -0.45, 0, 0.45, 0.62]) {
    add(lidParts, lidGeometry(0.075, 0.018), m.gold, x, 0, 0);
  }
  // lid lip and clasp
  addBox(lidParts, m.goldDark, 1.31, 0.036, 0.045, 0, 0.06, 0.855);
  addBox(lidParts, m.gold, 0.19, 0.13, 0.04, 0, 0.085, 0.872);
  add(lidParts, new THREE.OctahedronGeometry(0.05, 0), m.gem, 0, 0.105, 0.895, 0, 0, 0, 1, 1.18, 0.55);
  // rivet heads on the front of each lid band
  for (const x of [-0.62, -0.45, 0, 0.45, 0.62]) {
    for (const y of [0.085, 0.155]) addSphere(lidParts, m.goldDark, 0.018, x, y, 0.889);
  }
  // back hinge bosses
  for (const x of [-0.52, 0.52]) {
    add(baseParts, new THREE.CylinderGeometry(0.065, 0.065, 0.09, 14), m.goldDark, x, 0.635, -0.435, 0, 0, Math.PI / 2);
    add(lidParts, new THREE.CylinderGeometry(0.072, 0.072, 0.055, 14), m.gold, x, -0.02, 0.0, 0, 0, Math.PI / 2);
  }
  // centre ridge crest on top of the lid
  add(lidParts, new THREE.OctahedronGeometry(0.075, 0), m.goldDark, 0, 0.385, 0.41, 0, 0, 0, 1.0, 0.45, 1.7);

  const mergeBucket = (bucket, parent, suffix) => {
    const byMaterial = new Map();
    for (const part of bucket) {
      if (!byMaterial.has(part.material)) byMaterial.set(part.material, []);
      byMaterial.get(part.material).push(part.geometry);
    }
    const meshes = [];
    for (const [material, geometries] of byMaterial) {
      const merged = mergeGeometries(geometries, false);
      if (!merged) {
        for (const geometry of geometries) {
          const mesh = new THREE.Mesh(geometry, material);
          mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); meshes.push(mesh);
        }
        continue;
      }
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = 'Chest' + suffix + '_' + (material.name || 'part');
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      meshes.push(mesh);
    }
    return meshes;
  };
  const baseMeshes = mergeBucket(baseParts, group, 'Base');
  const lidMeshes = mergeBucket(lidParts, lidPivot, 'Lid');
  const hitMeshes = [...baseMeshes, ...lidMeshes];

  // glowing interior slab, visible only once the lid is open
  const innerGlow = new THREE.Mesh(new THREE.BoxGeometry(0.99, 0.028, 0.58), m.innerGlow);
  innerGlow.position.set(0, 0.654, 0);
  innerGlow.visible = false;
  innerGlow.castShadow = false;
  innerGlow.receiveShadow = false;
  group.add(innerGlow);

  // gold spill: radial ground rays + vertical god rays + floating dust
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
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 3.0), beamMat);
    beam.position.set(Math.sin(a) * 0.22, 1.42, Math.cos(a) * 0.22);
    beam.rotation.y = a;
    beam.renderOrder = 4;
    beams.add(beam);
  }
  glow.add(beams);
  const sparkGeo = new THREE.BufferGeometry();
  const sparkPos = new Float32Array(34 * 3);
  let sparkSeed = 777;
  const sr = () => { sparkSeed = (sparkSeed * 1103515245 + 12345) >>> 0; return sparkSeed / 4294967296; };
  for (let i = 0; i < 34; i++) {
    const a = sr() * Math.PI * 2, r = 0.16 + sr() * 1.1;
    sparkPos[i * 3] = Math.sin(a) * r;
    sparkPos[i * 3 + 1] = 0.12 + sr() * 1.55;
    sparkPos[i * 3 + 2] = Math.cos(a) * r;
  }
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparkMat = new THREE.PointsMaterial({ map: chestSparkTexture, color: 0xffd383, size: 0.13, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, sizeAttenuation: true });
  const sparkles = new THREE.Points(sparkGeo, sparkMat);
  sparkles.frustumCulled = false;
  glow.add(sparkles);
  const light = new THREE.PointLight(0xffbf5a, 0, 12, 2);
  light.position.y = 0.85;
  group.add(light);

  return { group, lidPivot, hitMeshes, innerGlow, glow, ground, groundMat, beamMat, beams, sparkles, sparkMat, light };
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

function groundHeightAt(px, pz, fromY = 0) {
  const candidates = [0];
  const p = state.platform;
  if (p) {
    if (px >= p.x - p.half && px <= p.x + p.half && pz >= p.z - p.half && pz <= p.z + p.half) candidates.push(p.height);
    const s = p.stairs;
    if (px >= s.xMin && px <= s.xMax && pz >= p.z - s.width * 0.5 && pz <= p.z + s.width * 0.5) {
      candidates.push(p.height * clamp((px - s.xMin) / s.run, 0, 1));
    }
  }
  if (state.coreTower) candidates.push(coreTowerHeightAt(state.coreTower, px, pz, fromY));
  const limit = fromY + 0.5 + 1e-5;
  let best = 0;
  for (const h of candidates) if (h <= limit && h > best) best = h;
  return best;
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
      glow: { group: model.glow, ground: model.ground, groundMat: model.groundMat, beamMat: model.beamMat, beams: model.beams, sparkles: model.sparkles, sparkMat: model.sparkMat, light: model.light },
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
  const tableId = (LOOT_DATA.chests && LOOT_DATA.chests[chest.id]) || (LOOT_DATA.chests && LOOT_DATA.chests.default) || 'chest_default';
  const table = LOOT_DATA.tables && LOOT_DATA.tables[tableId];
  const drops = [];
  if (!table || !Array.isArray(table.slots)) return drops;
  const rollMode = table.rollMode || LOOT_DATA.rollMode || 'independent_slots';
  const quantityFor = (slot) => {
    const min = Math.max(1, Math.floor(Number(slot.min) || 1));
    const max = Math.max(min, Math.floor(Number(slot.max) || min));
    return min + Math.floor(Math.random() * (max - min + 1));
  };
  if (rollMode === 'weighted_pick') {
    // One chest gives exactly one item. chance acts as the pick weight, so 50/50 gives each
    // currently listed chest item half of the rolls (never two items, never zero items).
    const candidates = [];
    let totalWeight = 0;
    for (const slot of table.slots) {
      if (!slot || !slot.item || !ITEMS[slot.item]) continue;
      const chance = Number(slot.chance);
      if (!(chance > 0)) continue;
      candidates.push({ slot, weight: chance });
      totalWeight += chance;
    }
    if (!candidates.length || !(totalWeight > 0)) return drops;
    let roll = Math.random() * totalWeight;
    let chosen = candidates[candidates.length - 1].slot;
    for (const candidate of candidates) {
      roll -= candidate.weight;
      if (roll < 0) { chosen = candidate.slot; break; }
    }
    drops.push({ id: chosen.item, name: ITEMS[chosen.item].name, qty: quantityFor(chosen) });
    return drops;
  }
  // Legacy independent per-slot rolls (kept supported for data files that opt into it).
  for (const slot of table.slots) {
    if (!slot || !slot.item || !ITEMS[slot.item]) continue;
    const chance = Number(slot.chance);
    if (!(chance > 0) || Math.random() * 100 >= chance) continue;
    drops.push({ id: slot.item, name: ITEMS[slot.item].name, qty: quantityFor(slot) });
  }
  return drops;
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
  GameAudio.playChestOpen();
  emitPlayerNoise('chest_open');
  return true;
}

function updateChests(dt) {
  for (const chest of state.chests) {
    if (!chest.opened) continue;
    chest.age += dt;
    const lidT = Math.min(1, chest.age / 0.62);
    const lidEase = lidT * lidT * (3 - 2 * lidT);
    chest.lidPivot.rotation.x = -1.92 * lidEase;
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
      if (chest.glow.sparkMat) {
        chest.glow.sparkMat.opacity = 0.92 * intensity;
        if (chest.glow.sparkles) chest.glow.sparkles.rotation.y = t * 0.45;
      }
      chest.glow.light.intensity = 12 * intensity;
      chest.glow.group.visible = true;
      chest.innerGlow.material.opacity = 0.85;
    } else {
      chest.glow.group.visible = false;
      chest.glow.light.intensity = 0;
      // keep a soft golden bed glowing inside the open chest after the burst fades
      chest.innerGlow.visible = true;
      chest.innerGlow.material.opacity = 0.34;
    }
    if (!chest.lootGiven && chest.age >= 0.28) {
      chest.lootGiven = true;
      const drops = rollChestLoot(chest);
      for (const loot of drops) giveItem(loot.id, loot.qty, { silent: true });
      if (drops.length) {
        GameAudio.playItemPickup();
        emitPlayerNoise('pickup');
        showChestLootPopup(drops);
        chest.lastDrops = drops.map((drop) => ({ ...drop }));
      } else {
        showToast('宝箱开启 · 里面只有灰尘……', 2200);
      }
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
    const distance = shardPickDistance(shard);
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
  const drop = obj.userData.ashenDrop;
  if (drop && !drop.removed) {
    if (dropPickDistance(drop) > DROP_PICK_RANGE) {
      showToast('距离太远，靠近掉落物后再拾取');
      return false;
    }
    return pickUpDroppedItem(drop);
  }
  return false;
}

function collectShard(shard) {
  if (!shard || shard.collected || !shard.itemId || !ITEMS[shard.itemId]) return false;
  const result = addItemAmount(shard.itemId, 1);
  if (!result.added) {
    if (state.elapsed - (shard.lastFullToastAt ?? -99) > 1.5) {
      shard.lastFullToastAt = state.elapsed;
      showToast('行囊已满，无法拾取 ' + (ITEMS[shard.itemId].name || '余烬核心') + '；请先整理或丢弃道具', 2400);
    }
    return false;
  }
  shard.collected = true;
  shard.manualPickup = false;
  shard.group.visible = false;
  state.shardCount += 1;
  state.coreOrder.push(shard.index);
  const firstScore = !shard.scored;
  if (firstScore) {
    shard.scored = true;
    addScore(SHARD_SCORE);
  }
  updateHud();
  const remaining = SHARD_DEFS.length - state.shardCount;
  GameAudio.playItemPickup();
  emitPlayerNoise('pickup');
  showToast('取得余烬核心 · ' + shard.def.name + (firstScore ? '（+' + SHARD_SCORE + ' 分' : '') + ' · ' + state.shardCount + ' / ' + SHARD_DEFS.length + (firstScore ? '）' : '') + (remaining ? '' : ' · 撤离门已解除封锁'), 2800);
  return true;
}

function forwardDropPoint(distance = 0.55) {
  const p = state.playerRoot ? state.playerRoot.position : null;
  if (!p) return new THREE.Vector3(0, 0, 0);
  const fx = Math.sin(state.facing || 0), fz = Math.cos(state.facing || 0);
  const nx = p.x + fx * distance, nz = p.z + fz * distance;
  const safe = !collidesAt(nx, nz, PLAYER_RADIUS, p.y);
  return new THREE.Vector3(safe ? nx : p.x, p.y, safe ? nz : p.z);
}
function restoreCoreToWorld(shard, point) {
  if (!shard || !point) return false;
  shard.collected = false;
  shard.manualPickup = true;
  shard.group.visible = true;
  shard.group.position.set(point.x, point.y, point.z);
  if (!shard.position) shard.position = new THREE.Vector3();
  shard.position.set(point.x, point.y, point.z);
  state.shardCount = Math.max(0, state.shardCount - 1);
  state.coreOrder = state.coreOrder.filter((index) => index !== shard.index);
  updateHud();
  return true;
}
function dropColorForItem(item) {
  const rarity = item && item.rarity;
  if (rarity === 'rare') return '#9fdcff';
  if (rarity === 'legendary') return '#ffd18a';
  if (rarity === 'uncommon') return '#c8f4d8';
  if (rarity === 'quest') return '#ffb46b';
  return '#e7eef5';
}
function makeSoftGlowTexture() {
  if (state.softGlowTexture) return state.softGlowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,255,255,.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  state.softGlowTexture = texture;
  return texture;
}
function getItemDropIconTexture(item) {
  if (!item) return null;
  if (!state.itemDropIconTextures) state.itemDropIconTextures = new Map();
  if (state.itemDropIconTextures.has(item.id)) return state.itemDropIconTextures.get(item.id);
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const color = dropColorForItem(item);
  const fallback = () => {
    ctx.clearRect(0, 0, 256, 256);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(128, 28); ctx.lineTo(222, 128); ctx.lineTo(128, 228); ctx.lineTo(34, 128); ctx.closePath(); ctx.fill();
    texture.needsUpdate = true;
  };
  state.itemDropIconTextures.set(item.id, texture);
  try {
    let svg = String(item.icon || '');
    svg = svg.replace(/currentColor/g, color);
    if (!/xmlns=/.test(svg)) svg = svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
    const img = new Image();
    img.onload = () => {
      try {
        const iw = Math.max(1, img.naturalWidth || 64), ih = Math.max(1, img.naturalHeight || 64);
        const scale = Math.min(218 / iw, 218 / ih);
        const w = iw * scale, h = ih * scale;
        ctx.clearRect(0, 0, 256, 256);
        ctx.drawImage(img, (256 - w) / 2, (256 - h) / 2, w, h);
        texture.needsUpdate = true;
      } catch { fallback(); }
    };
    img.onerror = fallback;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  } catch { fallback(); }
  return texture;
}
function dropPickDistance(drop) {
  if (!state.playerRoot || !drop || !drop.group) return Infinity;
  const p = state.playerRoot.position;
  const g = drop.group.position;
  return Math.hypot(p.x - g.x, p.y + 1.0 - (g.y + 0.55), p.z - g.z);
}
function createDroppedItem(itemId, count, batterySeconds, point) {
  const item = ITEMS[itemId];
  if (!item || !point) return null;
  const dropId = 'drop_' + (++state.dropSeq);
  const group = new THREE.Group();
  group.name = 'Ashen_ItemDrop_' + dropId;
  group.position.copy(point);
  const color = dropColorForItem(item);
  const haloMat = new THREE.SpriteMaterial({
    map: makeSoftGlowTexture(), color: new THREE.Color(color), transparent: true, opacity: 0.55,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.scale.set(1.35, 1.35, 1);
  halo.position.y = 0.64;
  group.add(halo);
  const iconMat = new THREE.SpriteMaterial({ map: getItemDropIconTexture(item), transparent: true, depthWrite: false, toneMapped: false });
  const icon = new THREE.Sprite(iconMat);
  icon.scale.set(0.78, 0.78, 1);
  icon.position.y = 0.83;
  group.add(icon);
  const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: 0.62, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.022, 6, 28), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.07;
  group.add(ring);
  const hit = new THREE.Mesh(new THREE.SphereGeometry(0.46, 8, 6), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, colorWrite: false, depthWrite: false }));
  hit.position.y = 0.72;
  hit.userData.ashenDropId = dropId;
  group.add(hit);
  state.scene.add(group);
  const drop = {
    id: dropId, itemId, count, batterySeconds: Number.isFinite(Number(batterySeconds)) ? Math.max(0, Number(batterySeconds)) : undefined,
    group, icon, halo, haloMat, ring, ringMat, hit, age: 0, seed: Math.random() * Math.PI * 2,
  };
  hit.userData.ashenDrop = drop;
  state.droppedItems.push(drop);
  state.pickables.push(hit);
  return drop;
}
function removeDroppedItem(drop) {
  if (!drop) return;
  const i = state.pickables.indexOf(drop.hit);
  if (i >= 0) state.pickables.splice(i, 1);
  const j = state.droppedItems.indexOf(drop);
  if (j >= 0) state.droppedItems.splice(j, 1);
  if (drop.group && drop.group.parent) drop.group.parent.remove(drop.group);
  drop.haloMat?.dispose?.();
  drop.ringMat?.dispose?.();
  drop.icon?.material?.dispose?.();
  drop.ring?.geometry?.dispose?.();
  drop.hit?.geometry?.dispose?.();
  drop.hit?.material?.dispose?.();
}
function pickUpDroppedItem(drop) {
  if (!drop || drop.removed || !ITEMS[drop.itemId]) return false;
  const item = ITEMS[drop.itemId];
  const extra = drop.itemId === 'flashlight' ? { batterySeconds: Number.isFinite(Number(drop.batterySeconds)) ? drop.batterySeconds : Number(item.batterySeconds) || 20 } : null;
  const result = addItemAmount(drop.itemId, drop.count, extra);
  if (!result.added) {
    showToast('行囊已满，无法拾取 ' + item.name, 2200);
    return false;
  }
  if (result.remaining > 0) {
    drop.count = result.remaining;
    showToast('只拾取了 ' + item.name + ' ×' + result.added + '，行囊空间不足', 2200);
  } else {
    drop.removed = true;
    removeDroppedItem(drop);
    showToast('拾取 · ' + item.name + ' ×' + result.added, 1600);
  }
  GameAudio.playItemPickup();
  emitPlayerNoise('pickup');
  return true;
}
function nearestDropInPickRange() {
  if (!state.playerRoot) return null;
  let best = null, bestDistance = Infinity;
  for (const drop of state.droppedItems) {
    const d = dropPickDistance(drop);
    if (d <= DROP_PICK_RANGE && d < bestDistance) { best = drop; bestDistance = d; }
  }
  return best;
}
function updateDroppedItems(dt) {
  for (const drop of state.droppedItems) {
    drop.age += dt;
    const bob = Math.sin(drop.age * 2.4 + drop.seed) * 0.06;
    if (drop.icon) drop.icon.position.y = 0.83 + bob;
    if (drop.halo) {
      drop.halo.position.y = 0.64 + bob * 0.35;
      const pulse = 1.27 + Math.sin(drop.age * 3.2 + drop.seed) * 0.09;
      drop.halo.scale.set(pulse, pulse, 1);
      if (drop.haloMat) drop.haloMat.opacity = 0.45 + Math.sin(drop.age * 3.6 + drop.seed) * 0.12;
    }
    if (drop.ring) drop.ring.rotation.z += dt * 0.75;
  }
}
function dropItemFromSlot(source, index, quantity = 1) {
  const slots = source === 'hotbar' ? state.hotbar : source === 'bag' ? state.bag : null;
  if (!slots) return false;
  const slotIndex = Number(index);
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= slots.length) return false;
  const slot = slots[slotIndex];
  if (!slot || !ITEMS[slot.id]) return false;
  const item = ITEMS[slot.id];
  const point = forwardDropPoint(0.55);
  const playing = state.mode === 'playing';
  let dropped = 0;
  if (item.questCore) {
    const coreIndex = state.coreOrder.length ? state.coreOrder[state.coreOrder.length - 1] : state.shards.findIndex((shard) => shard.collected);
    const shard = coreIndex >= 0 ? state.shards[coreIndex] : null;
    if (!shard) return false;
    slot.count -= 1;
    if (slot.count <= 0) slots[slotIndex] = null;
    restoreCoreToWorld(shard, point);
    dropped = 1;
  } else {
    const requested = Math.max(1, Math.floor(Number(quantity) || 1));
    dropped = Math.min(slot.count, requested);
    if (dropped <= 0) return false;
    const batterySeconds = item.id === 'flashlight' ? Number(slot.batterySeconds ?? item.batterySeconds ?? 20) : undefined;
    slot.count -= dropped;
    if (slot.count <= 0) slots[slotIndex] = null;
    createDroppedItem(slot.id, dropped, batterySeconds, point);
  }
  if (!dropped) return false;
  rebuildInventoryTotals();
  renderInventoryUi();
  if (state.flashlightOn) enforceFlashlightSelection();
  if (playing) GameAudio.playItemDrop();
  else GameAudio.playItemDropDetached(0.85);
  emitPlayerNoise('drop', { allowPaused: !playing });
  showToast('丢弃了 ' + item.name + ' ×' + dropped, 1500);
  return true;
}
function dropSelectedHotbarItem() {
  const slot = state.hotbar[state.hotbarSelected];
  if (!slot || !ITEMS[slot.id]) {
    showToast('当前快捷栏没有可丢弃的道具', 1400);
    return false;
  }
  return dropItemFromSlot('hotbar', state.hotbarSelected, 1);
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
    const dy = state.playerRoot.position.y - shard.group.position.y;
    if (!shard.manualPickup && Math.abs(dy) < 1.2 && dx * dx + dz * dz < 1.45 * 1.45) collectShard(shard);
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
      const distance = Math.hypot(state.playerRoot.position.x - shard.position.x, state.playerRoot.position.y - (shard.group.position.y + 1.25), state.playerRoot.position.z - shard.position.z);
      return { position: shard.position, height: shard.group.position.y, label: '下一枚核心 · ' + Math.round(distance) + ' m', title: shard.def.name };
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
    detail = '核心塔在核心庭院中央：从东侧正门（或绕开封石后的南门）进入，沿西侧石阶上中层，再沿东侧石阶登顶，第二枚核心就在塔顶祭台。';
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
  const dy = (target.height || target.position.y || 0) - state.playerRoot.position.y;
  const dz = target.position.z - state.playerRoot.position.z;
  const distance = Math.hypot(dx, dy, dz);
  const label = state.shardCount < SHARD_DEFS.length ? '下一枚余烬核心' : '撤离门';
  if (ui.objectiveDistance) ui.objectiveDistance.textContent = label + ' · 直线 ' + Math.round(distance) + ' m';
}

function itemCount(id) {
  let total = 0;
  for (const slot of [...state.hotbar, ...state.bag]) if (slot && slot.id === id) total += slot.count;
  return total;
}
function rebuildInventoryTotals() {
  const counts = Object.create(null);
  for (const slot of [...state.hotbar, ...state.bag]) {
    if (slot && ITEMS[slot.id]) counts[slot.id] = (counts[slot.id] || 0) + slot.count;
  }
  state.inventory = counts;
  return counts;
}
function formatBattery(seconds) {
  return Math.max(0, Number(seconds) || 0).toFixed(1);
}
function itemStackLimit(item) {
  if (!item) return 0;
  if (item.stackLimit == null) return Infinity;
  const limit = Math.floor(Number(item.stackLimit));
  return Number.isFinite(limit) && limit > 0 ? limit : Infinity;
}
function makeItemSlot(id, count, extra = null) {
  const item = ITEMS[id] || {};
  const slot = { id, count };
  if (extra && Number.isFinite(Number(extra.batterySeconds))) {
    slot.batterySeconds = Math.max(0, Number(extra.batterySeconds));
  } else if (Number.isFinite(Number(item.batterySeconds))) {
    slot.batterySeconds = Math.max(0, Number(item.batterySeconds));
  }
  return slot;
}
function addItemToSlots(slots, id, quantity, extra = null) {
  const item = ITEMS[id];
  if (!item) return Math.max(0, Math.floor(Number(quantity) || 0));
  const limit = itemStackLimit(item);
  let remaining = Math.max(0, Math.floor(Number(quantity) || 0));
  for (const slot of slots) {
    if (!remaining) break;
    if (!slot || slot.id !== id) continue;
    if (limit === Infinity) {
      slot.count += remaining;
      remaining = 0;
    } else {
      const room = limit - slot.count;
      if (room <= 0) continue;
      const take = Math.min(remaining, room);
      slot.count += take;
      remaining -= take;
    }
  }
  for (let i = 0; i < slots.length && remaining > 0; i++) {
    if (slots[i]) continue;
    const take = limit === Infinity ? remaining : Math.min(remaining, limit);
    slots[i] = makeItemSlot(id, take, extra);
    remaining -= take;
  }
  return remaining;
}
function addItemAmount(id, quantity = 1, extra = null) {
  const item = ITEMS[id];
  const start = Math.max(0, Math.floor(Number(quantity) || 0));
  if (!item || !start) return { added: 0, remaining: start, overflowToBag: 0, bagAdded: 0, hotbarAdded: 0 };
  let remaining = addItemToSlots(state.hotbar, id, start, extra);
  const overflowToBag = remaining;
  const hotbarAdded = start - overflowToBag;
  remaining = addItemToSlots(state.bag, id, remaining, extra);
  const bagAdded = overflowToBag - remaining;
  const added = start - remaining;
  if (added > 0) {
    rebuildInventoryTotals();
    renderInventoryUi();
  }
  return { added, remaining, overflowToBag, bagAdded, hotbarAdded };
}
function escapeAttr(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function slotButtonMarkup(slot, attrs, keyLabel, selected) {
  const disabled = attrs.disabled ? ' disabled' : '';
  const emptyClass = slot ? '' : ' empty';
  const selectedClass = selected ? ' selected' : '';
  const buttonAttrs = attrs.dataAttr || '';
  if (!slot) {
    return '<button type="button" class="inventory-slot' + emptyClass + selectedClass + '" ' + buttonAttrs + disabled + '><span class="inv-key">' + keyLabel + '</span><span class="inv-empty">空</span></button>';
  }
  const item = ITEMS[slot.id];
  if (!item) return '';
  const battery = slot.id === 'flashlight' && Number.isFinite(Number(slot.batterySeconds))
    ? ' · 电量 ' + formatBattery(slot.batterySeconds) + 's'
    : '';
  const batteryMark = battery ? '<span class="inv-battery">' + formatBattery(slot.batterySeconds) + 's</span>' : '';
  const title = item.name + ' ×' + slot.count + battery + ' · ' + item.description + '（可拖到下方丢弃区，或右键选择丢弃）';
  return '<button type="button" class="inventory-slot' + emptyClass + selectedClass + '" ' + buttonAttrs + disabled + ' draggable="true" title="' + escapeAttr(title) + '" aria-label="' + escapeAttr(item.name + ' ×' + slot.count + battery) + '">'
    + '<span class="inv-key">' + keyLabel + '</span><span class="inv-icon">' + item.icon + '</span><span class="inv-name">' + item.name + '</span><span class="inv-count">×' + slot.count + '</span>' + batteryMark + '</button>';
}
function hotbarHint(slot) {
  if (!slot || !ITEMS[slot.id]) return '快捷道具 · 空';
  const item = ITEMS[slot.id];
  if (item.use && item.use.type === 'flashlight') {
    return item.name + ' · 电量 ' + formatBattery(slot.batterySeconds) + 's · 左键/R 开关 · G 丢弃';
  }
  if (item.questCore) return item.name + ' ×' + slot.count + ' · 任务物品 · G 丢弃 1 枚';
  if (item.use && item.use.type === 'xray') return item.name + ' ×' + slot.count + ' · R 使用 · G 丢弃';
  if (item.passive) return item.name + ' ×' + slot.count + ' · 被动携带 · G 丢弃';
  return item.name + ' ×' + slot.count + ' · G 丢弃';
}
function renderInventoryUi() {
  const selectedSlot = state.hotbar[state.hotbarSelected];
  if (ui.hotbarLabel) ui.hotbarLabel.textContent = hotbarHint(selectedSlot);
  ui.hotbarSlots.forEach((el, index) => {
    const slot = state.hotbar[index];
    el.classList.toggle('selected', index === state.hotbarSelected);
    el.setAttribute('aria-pressed', index === state.hotbarSelected ? 'true' : 'false');
    const content = el.querySelector('.slot-content');
    if (!content) return;
    if (slot && ITEMS[slot.id]) {
      content.innerHTML = ITEMS[slot.id].icon + '<span class="slot-count">×' + slot.count + '</span>';
      el.title = hotbarHint(slot);
    } else {
      content.innerHTML = '<span class="hotbar-empty">空</span>';
      el.title = '';
    }
  });
  if (ui.backpackHotbar) {
    ui.backpackHotbar.innerHTML = state.hotbar.map((slot, index) => slotButtonMarkup(
      slot,
      { dataAttr: 'data-hotbar-index="' + index + '"' },
      String(index + 1),
      index === state.hotbarSelected
    )).join('');
  }
  if (ui.backpackItems) {
    ui.backpackItems.innerHTML = state.bag.map((slot, index) => slotButtonMarkup(
      slot,
      { dataAttr: 'data-bag-index="' + index + '"', disabled: !slot },
      String(index + 1),
      false
    )).join('');
  }
  if (ui.backpackToggleBadge) {
    const used = state.bag.filter(Boolean).length;
    ui.backpackToggleBadge.textContent = used + ' / ' + BAG_SIZE;
  }
  if (ui.backpackToggle) {
    ui.backpackToggle.setAttribute('aria-expanded', state.mode === 'inventory' ? 'true' : 'false');
  }
  hideInventoryMenu();
}
function moveBagStackToHotbar(bagIndex) {
  const bagSlot = state.bag[bagIndex];
  if (!bagSlot || !ITEMS[bagSlot.id]) return false;
  const target = state.hotbar[state.hotbarSelected];
  const item = ITEMS[bagSlot.id];
  const limit = itemStackLimit(item);
  if (target && target.id !== bagSlot.id) {
    showToast('请先选择一个空的快捷栏，或选中同类道具格', 2000);
    return false;
  }
  if (!target) {
    state.hotbar[state.hotbarSelected] = bagSlot;
    state.bag[bagIndex] = null;
    rebuildInventoryTotals();
    renderInventoryUi();
    showToast(item.name + ' ×' + bagSlot.count + ' → 快捷栏 ' + (state.hotbarSelected + 1), 1600);
    return true;
  }
  const room = limit === Infinity ? Infinity : Math.max(0, limit - target.count);
  const moved = Math.min(bagSlot.count, room);
  if (moved <= 0) {
    showToast(limit < Infinity ? '该道具不可叠加，请选择一个空的快捷栏' : '无法移动该道具', 2000);
    return false;
  }
  target.count += moved;
  bagSlot.count -= moved;
  if (bagSlot.count <= 0) state.bag[bagIndex] = null;
  rebuildInventoryTotals();
  renderInventoryUi();
  showToast(item.name + ' ×' + moved + ' → 快捷栏 ' + (state.hotbarSelected + 1), 1600);
  return true;
}
function giveItem(id, quantity = 1, options = {}) {
  if (!ITEMS[id] || !(quantity > 0)) return false;
  const result = addItemAmount(id, quantity, options.extra || null);
  const { added, remaining, overflowToBag, bagAdded } = result;
  if (!options.silent) {
    if (added <= 0) {
      showToast('行囊已满，无法再放入 ' + ITEMS[id].name, 2400);
      return false;
    }
    if (overflowToBag > 0 && remaining > 0) {
      showToast('快捷栏与背包已满，只放入了 ' + ITEMS[id].name + ' ×' + added, 2600);
    } else if (overflowToBag > 0) {
      showToast('快捷栏已满 · ' + ITEMS[id].name + ' ×' + bagAdded + ' 已自动放入背包', 2600);
    } else {
      showToast('获得道具 · ' + ITEMS[id].name + ' ×' + added + '（按 B 或点击右下角行囊打开背包）', 2400);
    }
  } else if (added <= 0) {
    return false;
  }
  return true;
}
function selectHotbar(slot) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= HOTBAR_SIZE) return;
  state.hotbarSelected = slot;
  renderInventoryUi();
  enforceFlashlightSelection();
  const selected = state.hotbar[slot];
  if (state.mode === 'playing') {
    showToast(selected ? '快捷栏 ' + (slot + 1) + ' · ' + ITEMS[selected.id].name + ' ×' + selected.count : '快捷栏 ' + (slot + 1) + ' 为空', 1300);
  }
}
function useSelectedItem() {
  if (state.mode !== 'playing') return false;
  const slot = state.hotbar[state.hotbarSelected];
  if (!slot || !ITEMS[slot.id]) {
    showToast('当前快捷栏没有可使用道具', 1600);
    return false;
  }
  const item = ITEMS[slot.id];
  const use = item && item.use;
  if (use && use.type === 'xray') {
    slot.count -= 1;
    if (slot.count <= 0) state.hotbar[state.hotbarSelected] = null;
    rebuildInventoryTotals();
    renderInventoryUi();
    activateWhiteEye(Number(use.seconds) || XRAY_SECONDS);
    GameAudio.playItemUse();
    emitPlayerNoise('use');
    return true;
  }
  if (use && use.type === 'flashlight') {
    return toggleFlashlight();
  }
  if (item && item.questCore) {
    showToast(item.name + ' ×' + slot.count + ' 已叠放：按 G 或在行囊中丢弃，每次只丢 1 枚，可暂时摆脱希夷；再次拾取后仍计入撤离所需核心。', 3000);
    return false;
  }
  if (item && item.passive) {
    showToast(item.name + ' 是携带生效的被动道具：抵挡一次死亡并隐匿 5 秒；多人模式中可对准倒地队友的尸体使用复活。', 3200);
    return false;
  }
  showToast(ITEMS[slot.id].name + ' 暂时无法直接使用', 1600);
  return false;
}
function selectedFlashlightSlot() {
  const slot = state.hotbar[state.hotbarSelected];
  return slot && slot.id === 'flashlight' ? slot : null;
}
function setupFlashlight() {
  if (state.flashlight) return state.flashlight;
  if (!state.scene) return null;
  const light = new THREE.SpotLight(0xffedc4, 0, FLASHLIGHT_RANGE_M, FLASHLIGHT_HALF_ANGLE_RAD, 0.62, 1.35);
  light.name = 'PlayerFlashlightSpot';
  light.visible = false;
  light.castShadow = false;
  const target = new THREE.Object3D();
  target.name = 'PlayerFlashlightTarget';
  state.scene.add(target);
  light.target = target;
  state.scene.add(light);
  // A soft volumetric cone makes the beam readable in the fog without adding another shadow map.
  const coneRadius = Math.tan(FLASHLIGHT_HALF_ANGLE_RAD) * FLASHLIGHT_RANGE_M;
  const beamGeometry = new THREE.ConeGeometry(coneRadius, FLASHLIGHT_RANGE_M, 28, 1, true);
  beamGeometry.rotateX(Math.PI / 2);
  beamGeometry.translate(0, 0, -FLASHLIGHT_RANGE_M / 2);
  const beamMaterial = new THREE.MeshBasicMaterial({
    color: 0xffedc4, transparent: true, opacity: 0.045, depthWrite: false, depthTest: true,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
  });
  const beam = new THREE.Mesh(beamGeometry, beamMaterial);
  beam.name = 'PlayerFlashlightCone';
  beam.visible = false;
  beam.frustumCulled = false;
  beam.renderOrder = 2;
  state.scene.add(beam);
  state.flashlight = { light, target, beam, beamMaterial, on: false };
  return state.flashlight;
}
function enforceFlashlightSelection() {
  if (!state.flashlightOn) return;
  const slot = selectedFlashlightSlot();
  if (!slot || slot !== state.flashlightSlot) {
    state.flashlightOn = false;
    state.flashlightSlot = null;
    if (state.flashlight && state.flashlight.light) state.flashlight.light.visible = false;
    if (state.flashlight && state.flashlight.beam) state.flashlight.beam.visible = false;
    updateFlashlightStatusUi();
  }
}
function toggleFlashlight() {
  if (state.mode !== 'playing') return false;
  const slot = selectedFlashlightSlot();
  if (!slot) {
    showToast('请先在快捷栏中选中手电筒', 1600);
    return false;
  }
  const fl = setupFlashlight();
  if (!fl) return false;
  if (state.flashlightOn) {
    state.flashlightOn = false;
    state.flashlightSlot = null;
    GameAudio.playFlashlightClick();
    emitPlayerNoise('flashlight_toggle');
    showToast('手电筒 · 关闭', 1100);
    updateFlashlightState(0);
    return true;
  }
  if (!Number.isFinite(Number(slot.batterySeconds))) slot.batterySeconds = Number(ITEMS.flashlight?.batterySeconds) || 20;
  if (slot.batterySeconds <= 0) {
    GameAudio.playFlashlightClick();
    showToast('手电筒电量耗尽 · 20 秒用尽', 1800);
    return false;
  }
  state.flashlightOn = true;
  state.flashlightSlot = slot;
  GameAudio.playFlashlightClick();
  emitPlayerNoise('flashlight_toggle');
  showToast('手电筒 · 开启 · 剩余 ' + formatBattery(slot.batterySeconds) + ' 秒', 1500);
  updateFlashlightState(0);
  return true;
}
function updateFlashlightStatusUi() {
  if (!ui.flashlightStatus) return;
  const slot = selectedFlashlightSlot();
  const show = !!slot && state.mode !== 'lost' && state.mode !== 'won' && state.mode !== 'loading';
  ui.flashlightStatus.hidden = !show;
  if (!show) return;
  const battery = Math.max(0, Number(slot.batterySeconds ?? ITEMS.flashlight?.batterySeconds) || 0);
  if (ui.flashlightTime) ui.flashlightTime.textContent = formatBattery(battery);
  if (ui.flashlightFill) {
    const pct = Math.max(0, Math.min(100, (battery / Math.max(0.01, Number(ITEMS.flashlight?.batterySeconds) || 20)) * 100));
    ui.flashlightFill.style.width = pct.toFixed(1) + '%';
  }
  ui.flashlightStatus.classList.toggle('on', !!state.flashlightOn);
  ui.flashlightStatus.classList.toggle('depleted', battery <= 0);
}
function updateFlashlightState(dt) {
  enforceFlashlightSelection();
  const fl = state.flashlight;
  const slot = selectedFlashlightSlot();
  if (state.flashlightOn && slot) {
    if (!Number.isFinite(Number(slot.batterySeconds))) slot.batterySeconds = Number(ITEMS.flashlight?.batterySeconds) || 20;
    if (state.mode === 'playing' && dt > 0) {
      slot.batterySeconds = Math.max(0, slot.batterySeconds - dt);
      if (slot.batterySeconds <= 0) {
        slot.batterySeconds = 0;
        state.flashlightOn = false;
        state.flashlightSlot = null;
        showToast('手电筒电量耗尽 · 已自动关闭', 2200);
        GameAudio.playFlashlightClick();
      }
    }
  }
  const active = !!(state.flashlightOn && slot && state.mode !== 'lost' && state.mode !== 'won' && state.mode !== 'loading');
  let beamInfo = { active: false, origin: null, direction: null, range: FLASHLIGHT_RANGE_M, halfAngleRad: FLASHLIGHT_HALF_ANGLE_RAD };
  if (fl) {
    fl.on = active;
    fl.light.visible = active;
    fl.light.intensity = active ? (Number(ITEMS.flashlight?.lightIntensity) || 45) : 0;
    fl.beam.visible = active;
    if (active && state.playerRoot && state.camera) {
      const dir = new THREE.Vector3();
      state.camera.getWorldDirection(dir);
      const player = state.playerRoot.position;
      const origin = state.viewMode === 'first'
        ? state.camera.position.clone()
        : new THREE.Vector3(player.x, player.y + 1.35, player.z);
      origin.addScaledVector(dir, 0.42);
      fl.light.position.copy(origin);
      fl.target.position.copy(origin).addScaledVector(dir, 12);
      fl.target.updateMatrixWorld();
      fl.beam.position.copy(origin);
      fl.beam.quaternion.copy(state.camera.quaternion);
      fl.beamMaterial.opacity = Number(ITEMS.flashlight?.beamOpacity) || 0.045;
      beamInfo = {
        active: true,
        origin: { x: origin.x, y: origin.y, z: origin.z },
        direction: { x: dir.x, y: dir.y, z: dir.z },
        range: FLASHLIGHT_RANGE_M,
        halfAngleRad: FLASHLIGHT_HALF_ANGLE_RAD,
      };
    }
  }
  const system = state.monsterSystem;
  if (system && typeof system.setFlashlightBeam === 'function') system.setFlashlightBeam(beamInfo);
  updateFlashlightStatusUi();
}
let inventoryMenuTarget = null;
let inventoryDragSource = null;
function inventorySlotsForSource(source) {
  return source === 'hotbar' ? state.hotbar : source === 'bag' ? state.bag : null;
}
function inventorySourceFromButton(button) {
  if (!button || !button.dataset) return null;
  if (button.dataset.hotbarIndex != null) {
    const index = Number(button.dataset.hotbarIndex);
    return { source: 'hotbar', index };
  }
  if (button.dataset.bagIndex != null) {
    const index = Number(button.dataset.bagIndex);
    return { source: 'bag', index };
  }
  return null;
}
function hideInventoryMenu() {
  inventoryMenuTarget = null;
  if (ui.inventoryMenu) ui.inventoryMenu.hidden = true;
}
function showInventoryMenu(source, index, x, y) {
  if (!ui.inventoryMenu) return;
  const slots = inventorySlotsForSource(source);
  const slot = slots && slots[index];
  if (!slot || !ITEMS[slot.id]) { hideInventoryMenu(); return; }
  inventoryMenuTarget = { source, index };
  const title = ui.inventoryMenuTitle;
  if (title) title.textContent = ITEMS[slot.id].name + ' ×' + slot.count;
  const dropAll = ui.inventoryMenu.querySelector('[data-action="drop-all"]');
  if (dropAll) dropAll.hidden = !(slot.count > 1) || !!ITEMS[slot.id].questCore;
  ui.inventoryMenu.hidden = false;
  ui.inventoryMenu.style.left = '0px';
  ui.inventoryMenu.style.top = '0px';
  const rect = ui.inventoryMenu.getBoundingClientRect();
  const left = Math.max(8, Math.min(Number(x) || 0, window.innerWidth - rect.width - 8));
  const top = Math.max(8, Math.min(Number(y) || 0, window.innerHeight - rect.height - 8));
  ui.inventoryMenu.style.left = left + 'px';
  ui.inventoryMenu.style.top = top + 'px';
}
function bindInventoryUi() {
  ui.backpackHotbar?.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-hotbar-index]');
    if (!button) return;
    selectHotbar(Number(button.dataset.hotbarIndex));
  });
  ui.backpackItems?.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-bag-index]');
    if (!button || button.disabled) return;
    moveBagStackToHotbar(Number(button.dataset.bagIndex));
  });
  const openSlotMenu = (event, container) => {
    const button = event.target.closest?.('.inventory-slot');
    if (!button || !container?.contains(button)) return;
    if (button.classList.contains('empty')) return;
    const loc = inventorySourceFromButton(button);
    if (!loc) return;
    const slot = inventorySlotsForSource(loc.source)?.[loc.index];
    if (!slot || !ITEMS[slot.id]) return;
    event.preventDefault();
    event.stopPropagation();
    showInventoryMenu(loc.source, loc.index, event.clientX, event.clientY);
  };
  if (ui.backpackHotbar) ui.backpackHotbar.addEventListener('contextmenu', (event) => openSlotMenu(event, ui.backpackHotbar));
  if (ui.backpackItems) ui.backpackItems.addEventListener('contextmenu', (event) => openSlotMenu(event, ui.backpackItems));
  ui.inventoryMenu?.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-action]');
    if (!button || !inventoryMenuTarget) return;
    const { source, index } = inventoryMenuTarget;
    const slots = inventorySlotsForSource(source);
    const slot = slots && slots[index];
    if (slot && ITEMS[slot.id]) {
      const count = slot.count;
      if (button.dataset.action === 'drop-one') dropItemFromSlot(source, index, 1);
      else if (button.dataset.action === 'drop-all') dropItemFromSlot(source, index, count);
    }
    hideInventoryMenu();
  });
  ui.backpack?.addEventListener('dragstart', (event) => {
    const button = event.target.closest?.('.inventory-slot');
    if (!button || button.classList.contains('empty')) return;
    const loc = inventorySourceFromButton(button);
    if (!loc) return;
    const slot = inventorySlotsForSource(loc.source)?.[loc.index];
    if (!slot || !ITEMS[slot.id]) return;
    inventoryDragSource = loc;
    hideInventoryMenu();
    button.classList.add('dragging');
    try {
      event.dataTransfer.setData('text/plain', loc.source + ':' + loc.index);
      event.dataTransfer.effectAllowed = 'move';
    } catch {}
  });
  ui.backpack?.addEventListener('dragend', (event) => {
    inventoryDragSource = null;
    for (const el of ui.backpack.querySelectorAll('.inventory-slot.dragging')) el.classList.remove('dragging');
    ui.backpackDropZone?.classList.remove('drag-over');
  });
  const dropZone = ui.backpackDropZone;
  if (dropZone) {
    const allowDrop = (event) => {
      if (!inventoryDragSource) return;
      event.preventDefault();
      try { event.dataTransfer.dropEffect = 'move'; } catch {}
    };
    dropZone.addEventListener('dragenter', (event) => { allowDrop(event); if (inventoryDragSource) dropZone.classList.add('drag-over'); });
    dropZone.addEventListener('dragover', (event) => { allowDrop(event); if (inventoryDragSource) dropZone.classList.add('drag-over'); });
    dropZone.addEventListener('dragleave', (event) => { if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove('drag-over'); });
    dropZone.addEventListener('drop', (event) => {
      event.preventDefault();
      dropZone.classList.remove('drag-over');
      const loc = inventoryDragSource;
      if (!loc) return;
      const slots = inventorySlotsForSource(loc.source);
      const slot = slots && slots[loc.index];
      if (slot && ITEMS[slot.id]) dropItemFromSlot(loc.source, loc.index, slot.count);
      inventoryDragSource = null;
      hideInventoryMenu();
    });
  }
  document.addEventListener('pointerdown', (event) => {
    if (!ui.inventoryMenu || ui.inventoryMenu.hidden) return;
    if (ui.inventoryMenu.contains(event.target)) return;
    hideInventoryMenu();
  });
}

function openBackpack() {
  if (state.mode !== 'playing') return;
  hideInventoryMenu();
  state.mode = 'inventory';
  GameAudio.suspendGameAudio();
  hideMonsterStatusUi();
  state.keys.clear();
  state.altCursor = false;
  releasePointerLockForUi();
  hideAimPrompt();
  renderInventoryUi();
  setHidden(ui.backpack, false);
  syncPointerUi();
  ui.backpackCloseButton?.focus({ preventScroll: true });
}

function closeBackpack(options) {
  if (state.mode !== 'inventory') return;
  hideInventoryMenu();
  const requestLock = !(options === false || (options && options.requestLock === false));
  setHidden(ui.backpack, true);
  state.mode = 'playing';
  GameAudio.resumeGameAudio();
  state.lastTime = performance.now();
  state.lastHudUpdate = 0;
  syncPointerUi();
  if (requestLock) requestPointerLock();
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

/* ---------- white eye / 30s x-ray outlines ---------- */
// White-eye now renders real rim-light silhouettes attached to the actual door, core and
// landmark meshes (plus thin 3D boxes for room features). No floating text labels are used.
const XRAY_CATEGORY_COLORS = {
  core: 0xffc27a, door: 0x7ddeff, evac: 0x93ffbf, building: 0xf2a8ff,
};
const XRAY_VERTEX = [
  'varying vec3 vNormalView;',
  'varying vec3 vViewDir;',
  'void main() {',
  '  vNormalView = normalize(normalMatrix * normal);',
  '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
  '  vViewDir = normalize(-mv.xyz);',
  '  gl_Position = projectionMatrix * mv;',
  '}',
].join('\n');
const XRAY_FRAGMENT = [
  'uniform vec3 uColor;',
  'uniform float uOpacity;',
  'varying vec3 vNormalView;',
  'varying vec3 vViewDir;',
  'void main() {',
  '  float facing = abs(dot(normalize(vNormalView), normalize(vViewDir)));',
  '  float rim = pow(1.0 - clamp(facing, 0.0, 1.0), 1.55);',
  '  float alpha = clamp(0.055 + rim * 0.96, 0.0, 1.0) * uOpacity;',
  '  vec3 color = uColor * (0.50 + rim * 1.35);',
  '  gl_FragColor = vec4(color, alpha);',
  '}',
].join('\n');

function makeXrayRimMaterial(colorHex) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(colorHex) }, uOpacity: { value: 0.92 } },
    vertexShader: XRAY_VERTEX, fragmentShader: XRAY_FRAGMENT,
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
  });
}
function makeXrayLineMaterial(colorHex) {
  return new THREE.LineBasicMaterial({
    color: colorHex, transparent: true, opacity: 0.92, depthTest: false, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
  });
}
function makeXrayOverlayMesh(source, material, store) {
  if (!source) return null;
  // GLTFLoader can wrap a named GLB node in a Group (even when it holds one mesh), while
  // door leaves found through extras can be groups as well. Overlay every Mesh descendant.
  const meshes = [];
  source.traverse((child) => { if (child.isMesh && child.geometry && !child.userData.ashenXrayOverlay) meshes.push(child); });
  if (!meshes.length) return null;
  let first = null;
  for (const mesh of meshes) {
    const overlay = new THREE.Mesh(mesh.geometry, material);
    overlay.name = 'WhiteEyeOutline';
    overlay.renderOrder = 1050;
    overlay.castShadow = false; overlay.receiveShadow = false;
    overlay.frustumCulled = false;
    overlay.visible = false;
    overlay.userData.ashenXrayOverlay = true;
    mesh.add(overlay);
    store.push(overlay);
    if (!first) first = overlay;
  }
  return first;
}

function setupXrayMarkers() {
  if (state.xrayGroup) return state.xrayGroup;
  const group = new THREE.Group();
  group.name = 'WhiteEyeOutlineState';
  group.visible = false; // logical flag; real overlays live on the target meshes
  state.xrayGroup = group;
  state.xrayShardMarkers = new Map();
  state.xrayOverlays = [];
  const stores = { core: [], door: [], evac: [], building: [] };
  const rimMaterials = {
    core: makeXrayRimMaterial(XRAY_CATEGORY_COLORS.core),
    door: makeXrayRimMaterial(XRAY_CATEGORY_COLORS.door),
    evac: makeXrayRimMaterial(XRAY_CATEGORY_COLORS.evac),
    building: makeXrayRimMaterial(XRAY_CATEGORY_COLORS.building),
  };
  state.xrayMaterials = rimMaterials;
  const counts = { core: 0, door: 0, evac: 0, building: 0 };

  // Cores: wrap the octahedron crystal itself (and its ring) in a rim material; the group's
  // own visibility hides it once collected.
  for (const shard of state.shards) {
    const overlays = [];
    const crystal = makeXrayOverlayMesh(shard.crystal, rimMaterials.core, stores.core);
    if (crystal) overlays.push(crystal);
    const ring = makeXrayOverlayMesh(shard.ring, rimMaterials.core, stores.core);
    if (ring) overlays.push(ring);
    state.xrayShardMarkers.set(shard.index, overlays);
    counts.core++;
  }

  // Doors: outline the real swinging leaves, including the open shortcut passages and evac gates.
  for (const door of state.doors.values()) {
    const rec = door.rec;
    const evac = rec.group === 'phase3_evac';
    const material = evac ? rimMaterials.evac : rimMaterials.door;
    let any = false;
    for (const leaf of door.leaves) {
      if (makeXrayOverlayMesh(leaf.node, material, stores[evac ? 'evac' : 'door'])) any = true;
    }
    if (any) counts[evac ? 'evac' : 'door']++;
  }

  // Key buildings: actual landmark geometry from the maze GLB.
  const landmarkNodes = {
    core_spire: 'SM_Landmark_CoreSpire', cistern: 'SM_Landmark_Cistern', foundry: 'SM_Landmark_Foundry',
    verdant: 'SM_Landmark_Verdant', relay: 'SM_Landmark_Relay',
  };
  for (const landmark of state.layout.landmarks || []) {
    const nodeName = landmarkNodes[landmark.id];
    const node = landmark.id === 'core_spire' && state.coreTower ? state.coreTower.group : (nodeName ? state.mazeScene.getObjectByName(nodeName) : null);
    if (node) {
      makeXrayOverlayMesh(node, rimMaterials.building, stores.building);
      counts.building++;
    }
  }
  // Room features (bell frame, smithy, quench well, muster crane): their GLB nodes are merged
  // into whole-room meshes, so use compact world-space wire boxes at their documented footprints.
  const featureLineMaterial = makeXrayLineMaterial(XRAY_CATEGORY_COLORS.building);
  for (const feature of state.layout.room_features || []) {
    const rect = feature.footprint_rect_m;
    if (!rect) continue;
    const [x0, y0, x1, y1] = rect;
    const center = feature.center_m || [(x0 + x1) / 2, (y0 + y1) / 2];
    const pos = layoutPoint(center);
    const w = Math.max(0.4, (x1 - x0) * MAZE_SCALE_XZ);
    const d = Math.max(0.4, (y1 - y0) * MAZE_SCALE_XZ);
    const h = Math.max(0.6, Number(feature.height_m) * MAZE_SCALE_Y || 3.0);
    const box = new THREE.BoxGeometry(w, h, d);
    const lines = new THREE.LineSegments(new THREE.EdgesGeometry(box), featureLineMaterial);
    lines.position.set(pos.x, h * 0.5, pos.z);
    lines.renderOrder = 1051;
    lines.visible = false;
    lines.userData.ashenXrayOverlay = true;
    state.scene.add(lines);
    stores.building.push(lines);
    counts.building++;
    box.dispose();
  }

  state.xrayOverlays = [...stores.core, ...stores.door, ...stores.evac, ...stores.building];
  const targetTotal = counts.core + counts.door + counts.evac + counts.building;
  state.xrayMarkers = { ...counts, total: targetTotal, outlines: state.xrayOverlays.length, style: 'outline', labels: false };
  console.info('[ashen] white-eye outlines', JSON.stringify(state.xrayMarkers));
  return group;
}
function updateXrayHud(force = false) {
  if (!ui.xrayStatus) return;
  if (!state.xrayActive) {
    ui.xrayStatus.hidden = true;
    state.xrayShownSecond = -1;
    return;
  }
  const remaining = Math.max(0, state.xrayUntil - state.elapsed);
  const second = Math.ceil(remaining);
  if (force || second !== state.xrayShownSecond) {
    state.xrayShownSecond = second;
    if (ui.xrayTime) ui.xrayTime.textContent = String(second);
  }
  ui.xrayStatus.hidden = false;
}
function setXrayOverlayVisibility(visible) {
  for (const overlay of state.xrayOverlays || []) overlay.visible = !!visible;
  if (visible) {
    for (const [index, overlays] of state.xrayShardMarkers || []) {
      const shard = state.shards[index];
      const show = !!(shard && !shard.collected);
      for (const overlay of overlays) overlay.visible = show;
    }
  }
}
function activateWhiteEye(seconds = XRAY_SECONDS) {
  setupXrayMarkers();
  state.xrayActive = true;
  state.xrayUntil = state.elapsed + Math.max(0.1, Number(seconds) || XRAY_SECONDS);
  state.xrayShownSecond = -1;
  if (state.xrayGroup) state.xrayGroup.visible = true;
  setXrayOverlayVisibility(true);
  updateXrayHud(true);
  showToast('白眼生效 · ' + Math.round(Number(seconds) || XRAY_SECONDS) + ' 秒内透视轮廓：核心、房门、关键建筑与撤离门', 2600);
}
function deactivateWhiteEye(announce = false) {
  if (!state.xrayActive) return;
  state.xrayActive = false;
  state.xrayUntil = 0;
  state.xrayShownSecond = -1;
  if (state.xrayGroup) state.xrayGroup.visible = false;
  setXrayOverlayVisibility(false);
  if (ui.xrayStatus) ui.xrayStatus.hidden = true;
  if (announce) showToast('白眼效果结束 · 视线恢复正常', 1600);
}
function updateXray() {
  if (!state.xrayActive) return;
  const remaining = state.xrayUntil - state.elapsed;
  if (remaining <= 0) { deactivateWhiteEye(true); return; }
  for (const [index, overlays] of state.xrayShardMarkers || []) {
    const shard = state.shards[index];
    const show = !!(shard && !shard.collected);
    for (const overlay of overlays) overlay.visible = show;
  }
  // Gentle breathing highlight, keeping the outlines readable without strobing.
  const pulse = 0.84 + 0.10 * Math.sin(state.elapsed * 3.1);
  for (const material of Object.values(state.xrayMaterials || {})) {
    if (material && material.uniforms && material.uniforms.uOpacity) material.uniforms.uOpacity.value = pulse;
  }
  updateXrayHud();
}

/* ---------- win / extraction ---------- */
function beginExtraction(door) {
  if (state.mode !== 'playing') return;
  if (state.shardCount < SHARD_DEFS.length) return;
  setBlindActive(false);
  setDoorOpen(door.rec.id, true, { force: true });
  state.mode = 'extracting';
  state.extractionDoorId = door.rec.id;
  state.extractionTimer = 0;
  state.keys.clear();
  GameAudio.setChaseMusic(false);
  hideMonsterStatusUi();
  releasePointerLockForUi();
  setHidden(ui.pause, true);
  hideAimPrompt();
  syncPointerUi();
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
  setBlindActive(false);
  state.mode = 'won';
  GameAudio.setChaseMusic(false);
  hideMonsterStatusUi();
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
  releasePointerLockForUi();
  hideAimPrompt();
  syncPointerUi();
  setHidden(ui.win, false);
  const replay = ui.replayButton; if (replay) replay.focus({ preventScroll: true });
}

function triggerLose(reason = 'time') {
  if (state.mode !== 'playing') return;
  setBlindActive(false);
  state.mode = 'lost';
  if (reason === 'time') state.elapsed = TIME_LIMIT;
  GameAudio.setChaseMusic(false);
  hideMonsterStatusUi();
  state.keys.clear();
  state.dragging = false;
  state.pointerId = null;
  state.pointerMoved = false;
  ui.stage.classList.remove('dragging');
  releasePointerLockForUi();
  hideAimPrompt();
  syncPointerUi();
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
  if (ui.loseCopy) {
    ui.loseCopy.textContent = reason === 'monster'
      ? (state.lastCaptorName || '怪物') + ' 抓住了你，余烬核心散落在回廊里。下一次记得先用水泡困住它、保持安静，或带着复活甲再闯核心庭院。'
      : '撤离窗口已经关闭，灰幕重新吞没了长廊。下一次，要在倒计时结束前离开。';
  }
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
  GameAudio.suspendGameAudio();
  hideMonsterStatusUi();
  state.keys.clear();
  state.altCursor = false;
  state.dragging = false;
  releasePointerLockForUi();
  ui.stage.classList.remove('dragging');
  hideAimPrompt();
  syncPauseSettingsUi();
  selectPauseTab(state.pauseTab || 'controls');
  syncPointerUi();
  setHidden(ui.pause, false);
  if (ui.resumeButton) ui.resumeButton.focus({ preventScroll: true });
}
function resumeGame(options) {
  if (state.mode !== 'paused') return;
  const requestLock = !(options === false || (options && options.requestLock === false));
  state.mode = 'playing';
  GameAudio.resumeGameAudio();
  setHidden(ui.pause, true);
  state.lastTime = performance.now();
  syncPointerUi();
  if (requestLock) requestPointerLock();
}
ui.resumeButton?.addEventListener('click', resumeGame);
ui.replayButton?.addEventListener('click', () => window.location.reload());
ui.retryButton?.addEventListener('click', () => window.location.reload());
ui.backpackCloseButton?.addEventListener('click', closeBackpack);
ui.hotbarSlots.forEach((el, index) => el.addEventListener('click', () => selectHotbar(index)));

/* ---------- input ---------- */
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
function handlePrimaryAction(screenX, screenY) {
  if (selectedFlashlightSlot()) return toggleFlashlight();
  return handlePick(screenX, screenY);
}
function bindInput() {
  window.addEventListener('pointerdown', () => GameAudio.unlockGameAudio(), { passive: true });
  window.addEventListener('keydown', () => GameAudio.unlockGameAudio());
  window.addEventListener('keydown', (event) => {
    if (event.repeat) {
      if (MOVE_KEYS.has(event.code)) event.preventDefault();
      return;
    }
    if (event.key === 'Alt') {
      if (state.mode === 'playing') {
        event.preventDefault();
        setAltCursor(true);
      }
      return;
    }
    if (state.mode === 'inventory') {
      if (event.code === 'Escape') {
        event.preventDefault();
        if (ui.inventoryMenu && !ui.inventoryMenu.hidden) hideInventoryMenu();
        else closeBackpack({ requestLock: false });
      } else if (event.code === 'KeyB') {
        event.preventDefault();
        closeBackpack();
      }
      return;
    }
    if (event.code === 'Escape') {
      event.preventDefault();
      if (state.mode === 'paused') resumeGame({ requestLock: false });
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
      useCharacterSkill();
      return;
    }
    if (event.code === 'KeyR') {
      event.preventDefault();
      useSelectedItem();
      return;
    }
    if (event.code === 'KeyG') {
      event.preventDefault();
      dropSelectedHotbarItem();
      return;
    }
    if (settings.sprintMode === 'toggle' && (event.code === 'ShiftLeft' || event.code === 'ShiftRight')) {
      event.preventDefault();
      state.sprintToggled = !state.sprintToggled;
      showToast(state.sprintToggled ? '奔跑：开启（再按 Shift 关闭）' : '奔跑：关闭', 1100);
      return;
    }
    if (MOVE_KEYS.has(event.code)) {
      event.preventDefault();
      state.keys.add(event.code);
    }
  });
  window.addEventListener('keyup', (event) => {
    state.keys.delete(event.code);
    if (event.key === 'Alt') setAltCursor(false);
  });
  window.addEventListener('blur', () => {
    state.keys.clear();
    state.sprintToggled = false;
    state.dragging = false;
    state.pointerId = null;
    ui.stage.classList.remove('dragging');
  });
  window.addEventListener('contextmenu', (event) => {
    if (event.target === state.renderer?.domElement) event.preventDefault();
  });
  document.addEventListener('pointerlockchange', () => {
    const dom = state.renderer?.domElement;
    const locked = !!dom && document.pointerLockElement === dom;
    state.pointerLocked = locked;
    state.pointerLockPending = false;
    if (locked) {
      state.pointerLockUnavailable = false;
      state.lockErrorNotified = false;
    } else {
      state.dragging = false;
      state.pointerId = null;
      ui.stage?.classList.remove('dragging');
      if (state.mode === 'playing' && !state.altCursor && !state.suppressLockLoss) pauseGame();
    }
    state.suppressLockLoss = false;
    syncPointerUi();
  });
  document.addEventListener('pointerlockerror', () => {
    state.pointerLockPending = false;
    state.pointerLocked = false;
    if (state.mode === 'playing' && !state.lockErrorNotified) {
      state.lockErrorNotified = true;
      showToast('鼠标锁定被浏览器拦截，请再次点击画面重试', 2600);
    }
    syncPointerUi();
  });
  document.addEventListener('mousemove', (event) => {
    if (!state.pointerLocked || state.mode !== 'playing' || state.altCursor) return;
    applyLookDelta(event.movementX || 0, event.movementY || 0);
  });

  const dom = state.renderer.domElement;
  dom.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || state.mode !== 'playing') return;
    if (state.pointerLocked) {
      event.preventDefault();
      if (!state.altCursor) handlePrimaryAction(window.innerWidth / 2, window.innerHeight / 2);
      return;
    }
    if (!state.altCursor && pointerLockSupported() && !state.pointerLockUnavailable) {
      event.preventDefault();
      requestPointerLock();
      return;
    }
    applyPendingFullscreenFromGesture();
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
    applyLookDelta(dx, dy);
  });
  const stopDrag = (event) => {
    if (event && state.pointerId != null && event.pointerId !== state.pointerId) return;
    state.dragging = false;
    state.pointerId = null;
    ui.stage.classList.remove('dragging');
  };
  dom.addEventListener('pointerup', (event) => {
    if (state.pointerLocked || state.pointerLockPending || document.pointerLockElement) return;
    if (state.pointerId != null && event.pointerId !== state.pointerId) return;
    const dx = event.clientX - state.pointerStartX;
    const dy = event.clientY - state.pointerStartY;
    const isClick = !state.pointerMoved && Math.hypot(dx, dy) <= 5 && performance.now() - state.pointerStartTime <= 650;
    const x = event.clientX, y = event.clientY;
    stopDrag(event);
    if (isClick) handlePrimaryAction(x, y);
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
    const targetY = groundHeightAt(nx, nz, state.playerGroundY);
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

/* ---------- locomotion presentation ---------- */
function updateHeroMotion(dt) {
  const motion = state.heroMotion;
  if (!motion) return;
  const active = state.mode === 'playing' && !state.attacking;
  const isRun = active && state.moving && state.running;
  const isWalk = active && state.moving && !state.running;
  const target = isRun ? 1 : (isWalk ? 0.16 : 0);
  state.runBlend = (state.runBlend || 0) + (target - (state.runBlend || 0)) * Math.min(1, dt * 9.5);
  const action = isWalk ? state.actions.walk : state.actions.run;
  let phase = 0;
  if (action) {
    const dur = Math.max(0.05, action.getClip().duration || 1);
    phase = (action.time / dur) * Math.PI * 2;
  } else {
    phase = (state.elapsed || 0) * 9.0;
  }
  const blend = state.runBlend;
  const bob = Math.abs(Math.sin(phase)) * 0.058 * blend;
  const surge = Math.sin(phase) * 0.060 * blend;
  motion.position.y = bob;
  motion.position.z = surge;
  motion.rotation.x = 0.155 * blend;       // forward lean (local +Z is the character's facing)
  motion.rotation.z = Math.sin(phase) * 0.020 * blend;
}

/* ---------- camera & player update ---------- */
function updatePlayer(dt) {
  const root = state.playerRoot;
  if (!root) return;
  const keys = state.keys;
  if (keys.has('ArrowLeft')) state.yaw += dt * 1.65;
  if (keys.has('ArrowRight')) state.yaw -= dt * 1.65;
  state.yaw = wrapYaw(state.yaw);
  if (state.viewMode === 'first') {
    if (keys.has('ArrowUp')) state.fpPitch = clamp(state.fpPitch + dt * 1.05, -1.32, 1.32);
    if (keys.has('ArrowDown')) state.fpPitch = clamp(state.fpPitch - dt * 1.05, -1.32, 1.32);
  } else {
    if (keys.has('ArrowUp')) state.pitch = clamp(state.pitch - dt * 1.05, 0.055, 0.92);
    if (keys.has('ArrowDown')) state.pitch = clamp(state.pitch + dt * 1.05, 0.055, 0.92);
  }
  if (state.charging) {
    updateChargeMovement(dt);
    if (state.attacking) finishAttackIfDue();
    state.playerGroundY = groundHeightAt(root.position.x, root.position.z, state.playerGroundY);
    root.position.y = state.playerGroundY;
    return;
  }

  let forward = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  let strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  const moving = forward !== 0 || strafe !== 0;
  const holdShift = keys.has('ShiftLeft') || keys.has('ShiftRight');
  state.running = moving && (settings.sprintMode === 'toggle' ? state.sprintToggled : holdShift);

  if (moving) {
    const fx = -Math.sin(state.yaw), fz = -Math.cos(state.yaw);
    const rx = Math.cos(state.yaw), rz = -Math.sin(state.yaw);
    let mx = fx * forward + rx * strafe;
    let mz = fz * forward + rz * strafe;
    const len = Math.hypot(mx, mz) || 1;
    mx /= len; mz /= len;
    const baseSpeed = state.running ? RUN_SPEED : WALK_SPEED;
    const speed = baseSpeed * (state.blindActive ? BLIND_MOVE_FACTOR : 1);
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
  if (state.moving && state.running) {
    state.runStepTimer -= dt;
    if (state.runStepTimer <= 0) {
      state.runStepTimer = 0.30;
      GameAudio.playFootstep();
      emitPlayerNoise('run');
    }
  } else {
    state.runStepTimer = 0;
  }

  if (!state.attacking) {
    finishAttackIfDue();
    const loco = state.moving ? (state.running ? 'run' : 'walk') : 'idle';
    playLocomotion(loco);
  } else {
    finishAttackIfDue();
  }
  state.playerGroundY = groundHeightAt(root.position.x, root.position.z, state.playerGroundY);
  root.position.y = state.playerGroundY;
}

function updateCamera(dt) {
  if (!state.playerRoot) return;
  const targetFov = state.blindActive ? BLIND_FOV : BASE_FOV;
  if (state.camera && Math.abs(state.camera.fov - targetFov) > 0.01) {
    state.camera.fov = THREE.MathUtils.damp(state.camera.fov, targetFov, 5.5, dt);
    if (Math.abs(state.camera.fov - targetFov) <= 0.015) state.camera.fov = targetFov;
    state.camera.updateProjectionMatrix();
  }
  if (state.viewMode === 'first') {
    const p = state.playerRoot.position;
    state.camera.position.set(p.x, p.y + FIRST_PERSON_EYE, p.z);
    const qYaw = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, state.yaw);
    const qPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), state.fpPitch);
    state.camera.quaternion.copy(qYaw).multiply(qPitch);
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
    if (collidesAt(x, z, 0.13, y, { ignoreSmallProps: true })) {
      allowed = Math.max(1.05, d - 0.32);
      break;
    }
  }
  state.cameraAllowedDist = allowed;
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
      updateHeroMotion(dt);
      updateShards(dt, state.elapsed);
      updateDroppedItems(dt);
      updateChests(dt);
      updatePrompt();
      updateSkillHud();
      if (now - state.lastHudUpdate > 180) {
        refreshTimerDisplay();
        updateObjectiveDistance();
        state.lastHudUpdate = now;
      }
      updateMonsters(dt);
      checkBloodMoonTrigger();
    }
  } else if (state.mode === 'extracting' || state.mode === 'won') {
    state.elapsed += state.mode === 'extracting' ? dt : 0;
    updateDoors(dt);
    updateChests(dt);
    if (state.mixer) state.mixer.update(dt);
    updateHeroMotion(dt);
    if (state.mode === 'extracting') {
      state.extractionTimer += dt;
      if (state.extractionTimer > 1.15) showVictory();
    }
  } else if (state.mode === 'paused' || state.mode === 'lost' || state.mode === 'inventory') {
    // keep the current frame; do not advance simulation time
  }
  if (state.mode !== 'paused' && state.mode !== 'loading' && state.mode !== 'lost') {
    updateAsh(dt);
    updateSpells(dt);
  }
  updateCamera(dt);
  updateFlashlightState(state.mode === 'playing' ? dt : 0);
  updateNightAtmosphere();
  updateEnvironment(state.environment, dt, state.elapsed, state.playerRoot ? state.playerRoot.position : state.camera.position, state.camera);
  updateXray();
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
  startLoaderPresentation();
  GameAudio.loadGameAudio();
  initRenderer();
  bindInput();
  bindMenuUi();
  bindInventoryUi();
  const assets = await loadAssets();
  setupMaze(assets.maze);
  setupStaticColliders();
  await setupHero(assets.hero, assets.characterId, assets.hat);
  setupDoors(state.mazeScene);
  setupShards();
  makeChestTextures();
  setupPlatform();
  setupChests();
  setupPicking();
  createAshParticles();
  state.environment = setupEnvironment({ scene: state.scene, layout: state.layout, mazeScene: state.mazeScene, renderer: state.renderer, cellM: CELL_M, torchPlacements: TORCH_DATA });
  setupSealedArmories();
  state.coreTower = setupCoreTower({ scene: state.scene, mazeScene: state.mazeScene, solids: state.solids, pickables: state.pickables, center: layoutPoint(CORE_TOWER.centerM) });
  setupXrayMarkers();
  setupFlashlight();
  await setupMonsters();
  state.sky = await setupNightSky({ scene: state.scene, renderer: state.renderer });
  updateNightAtmosphere();
  state.lastTime = performance.now();
  state.mode = 'playing';
  state.ready = true;
  if (!QA_HOLD_LOADER) {
    stopLoaderPresentation();
    setHidden(ui.loader, true);
  }
  setHidden(ui.hud, false);
  state.pointerLockUnavailable = !pointerLockSupported() || QA_BYPASS_POINTER_LOCK;
  updateViewVisuals();
  renderInventoryUi();
  updateHud();
  syncPauseSettingsUi();
  selectPauseTab(state.pauseTab || 'controls');
  syncPointerUi();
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
    listShards() { return state.shards.map((s) => ({ index: s.index, cell: s.def.cell, name: s.def.name, collected: s.collected, position: { x: s.position.x, y: s.group.position.y, z: s.position.z } })); },
    listDoors() { return Array.from(state.doors.values()).map((d) => ({ id: d.rec.id, name: d.rec.name_zh, group: d.rec.group, open: d.open, raw: d.raw, target: d.target, leaves: d.leaves.length, passThrough: !!d.passThrough })); },
    nearestDoor() { const d = findNearestDoor(); return d ? d.rec.id : null; },
    prompt() { return state.promptText; },
    teleportBlender(x, y, fromY = 0) { const px = x * MAZE_SCALE_XZ, pz = -y * MAZE_SCALE_XZ; const gy = groundHeightAt(px, pz, fromY); state.playerRoot.position.set(px, gy, pz); state.playerGroundY = gy; state.sunTargetLast.set(999, 0, 999); updateCamera(0.016); },
    teleportCell(cx, cy, fromY = 0) { const px = (cx + 0.5) * CELL_M, pz = -(cy + 0.5) * CELL_M; const gy = groundHeightAt(px, pz, fromY); state.playerRoot.position.set(px, gy, pz); state.playerGroundY = gy; state.sunTargetLast.set(999, 0, 999); },
    openDoor(id, open = true, force = false) { const ok = setDoorOpen(id, open, { force }); if (ok) updateHud(); return ok; },
    interact() { interact(); return true; },
    collectShard(index) { collectShard(state.shards[index]); return state.shardCount; },
    collectAll() { for (const s of state.shards) collectShard(s); return state.shardCount; },
    castSpell() { return castBubbleSpell(); },
    pickAt(x, y) { return handlePick(x, y); },
    setView(mode) { return toggleView(mode); },
    giveItem(id, quantity = 1) { return giveItem(id, quantity); },
    getLootData() { return { items: ITEM_DATABASE, tables: LOOT_DATA.tables || {}, chests: LOOT_DATA.chests || {}, chanceUnit: LOOT_DATA.chanceUnit || null, rollMode: LOOT_DATA.rollMode || 'independent_slots', reservedSlots: Object.values(LOOT_DATA.tables || {}).flatMap((table) => (table.slots || []).filter((slot) => slot && slot.reserved).map((slot) => ({ table: table.name, slot: slot.slot }))) }; },
    selectHotbar(slot) { selectHotbar(slot); return state.hotbarSelected; },
    dropItemFromSlot(source, index, quantity = 1) { return dropItemFromSlot(source, index, quantity); },
    dropSelectedHotbarItem() { return dropSelectedHotbarItem(); },
    toggleFlashlight() { return toggleFlashlight(); },
    getDrops() { return state.droppedItems.map((drop) => ({ id: drop.id, itemId: drop.itemId, count: drop.count, batterySeconds: drop.batterySeconds, x: drop.group.position.x, y: drop.group.position.y, z: drop.group.position.z, removed: !!drop.removed })); },
    getFlashlightInfo() {
      const slot = selectedFlashlightSlot();
      const fl = state.flashlight;
      return { on: !!state.flashlightOn, selected: !!slot, batterySeconds: slot ? Number(Number(slot.batterySeconds || 0).toFixed(2)) : null, lightVisible: !!(fl && fl.light && fl.light.visible), beamVisible: !!(fl && fl.beam && fl.beam.visible), intensity: fl && fl.light ? Number(Number(fl.light.intensity || 0).toFixed(2)) : null, itemCount: itemCount('flashlight') };
    },
    getNoiseInfo() { return { seq: state.noiseSeq, recent: state.noiseLog.slice(-20).map((entry) => ({ ...entry })) }; },
    notifyNoise(kind = 'qa') { const ok = emitPlayerNoise(String(kind)); return { ok, seq: state.noiseSeq, log: state.noiseLog.slice(-1) }; },
    getBlindInfo() { return { active: !!state.blindActive, cameraFov: state.camera ? Number(state.camera.fov.toFixed(2)) : null, baseFov: BASE_FOV, blindFov: BLIND_FOV, blindFactor: BLIND_MOVE_FACTOR, effects: state.monsterSystem && state.monsterSystem.getPlayerEffects ? state.monsterSystem.getPlayerEffects() : null }; },
    setLook(yaw = 0, pitch = 0.2, fpPitch = null) {
      state.yaw = wrapYaw(Number(yaw) || 0);
      state.pitch = clamp(Number(pitch) || 0.2, 0.055, 0.92);
      state.fpPitch = clamp(fpPitch == null ? (state.fpPitch || 0) : Number(fpPitch) || 0, -1.32, 1.32);
      state.cameraSnap = true;
      updateCamera(0.016);
      return { yaw: state.yaw, pitch: state.pitch, fpPitch: state.fpPitch };
    },
    getInventory() {
      rebuildInventoryTotals();
      return {
        counts: { ...state.inventory },
        hotbar: state.hotbar.map((slot) => slot ? { id: slot.id, count: slot.count, ...(slot.id === 'flashlight' ? { batterySeconds: Number(Number(slot.batterySeconds || 0).toFixed(2)) } : {}) } : null),
        bag: state.bag.map((slot) => slot ? { id: slot.id, count: slot.count, ...(slot.id === 'flashlight' ? { batterySeconds: Number(Number(slot.batterySeconds || 0).toFixed(2)) } : {}) } : null),
        selected: state.hotbarSelected,
        bagUsed: state.bag.filter(Boolean).length,
        bagSize: BAG_SIZE,
      };
    },
    listChests() { return state.chests.map((c) => ({ id: c.id, name: c.name, pos_m: c.def.pos_m, opened: c.opened, lootGiven: c.lootGiven, world: { x: c.group.position.x, y: c.group.position.y, z: c.group.position.z } })); },
    listTorches() { if (!state.environment) return []; return state.environment.torches.map((t) => { const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(t.group.quaternion); return { x: t.group.position.x, z: t.group.position.z, nx: normal.x, nz: normal.z }; }); },
    getPlatform() { return state.platform; },
    getSkillInfo() {
      const meta = state.characterMeta || {};
      const skill = meta.skill || null;
      const remaining = skillRemainingCooldown();
      const hat = state.hatProjectile;
      const hatCast = state.hatCast;
      const charge = state.charging;
      let hatCenterWorld = null;
      let hatCenterVisualLocal = null;
      let hatHandWorld = null;
      if (state.playerVisual) state.playerVisual.updateMatrixWorld(true);
      if (state.hatModel) {
        const hp = new THREE.Vector3();
        state.hatModel.getWorldPosition(hp);
        hatCenterWorld = { x: Number(hp.x.toFixed(3)), y: Number(hp.y.toFixed(3)), z: Number(hp.z.toFixed(3)) };
        if (state.playerVisual) {
          const local = state.playerVisual.worldToLocal(hp.clone());
          hatCenterVisualLocal = { x: Number(local.x.toFixed(3)), y: Number(local.y.toFixed(3)), z: Number(local.z.toFixed(3)) };
        }
      }
      if (state.hatHandBone) {
        const handPos = new THREE.Vector3();
        state.hatHandBone.getWorldPosition(handPos);
        hatHandWorld = { x: Number(handPos.x.toFixed(3)), y: Number(handPos.y.toFixed(3)), z: Number(handPos.z.toFixed(3)) };
      }
      return {
        characterId: state.characterId,
        skill: skill ? { id: skill.id, name: skill.name } : null,
        cooldownSeconds: SKILL_COOLDOWN_SECONDS,
        remaining: Number(remaining.toFixed(3)),
        ready: remaining <= 0.01,
        attacking: !!state.attacking,
        attackClip: state.actions.attack ? state.actions.attack.getClip().name : null,
        attackTime: state.attackAction ? Number(state.attackAction.time.toFixed(3)) : null,
        attackEnd: Number((state.attackEnd || 0).toFixed(3)),
        hatModelPresent: !!state.hatModel,
        hatHandBone: state.hatHandBone ? state.hatHandBone.name : null,
        playerVisualVisible: state.playerVisual ? !!state.playerVisual.visible : null,
        hatCenterWorld,
        hatCenterVisualLocal,
        hatHandWorld,
        hatHeadLocal: state.hatHeadLocal ? { x: Number(state.hatHeadLocal.x.toFixed(3)), y: Number(state.hatHeadLocal.y.toFixed(3)), z: Number(state.hatHeadLocal.z.toFixed(3)) } : null,
        hatModelVisible: state.hatModel ? !!state.hatModel.visible : null,
        hatCast: hatCast ? {
          spawned: !!hatCast.spawned,
          released: !!hatCast.released,
          actionTime: hatCast.action ? Number(hatCast.action.time.toFixed(3)) : null,
          farPoint: { x: Number(hatCast.far.x.toFixed(2)), y: Number(hatCast.far.y.toFixed(2)), z: Number(hatCast.far.z.toFixed(2)) },
          direction: { x: Number(hatCast.dirX.toFixed(3)), z: Number(hatCast.dirZ.toFixed(3)) },
        } : null,
        hat: hat ? {
          age: Number((state.elapsed - hat.startedAt).toFixed(3)),
          outDuration: Number(hat.outDuration.toFixed(3)),
          returnDuration: Number(hat.returnDuration.toFixed(3)),
          phase: (state.elapsed - hat.startedAt) <= hat.outDuration ? 'outbound' : 'returning',
          farPoint: { x: Number(hat.far.x.toFixed(2)), z: Number(hat.far.z.toFixed(2)) },
          position: state.hatModel ? { x: Number(state.hatModel.position.x.toFixed(2)), y: Number(state.hatModel.position.y.toFixed(2)), z: Number(state.hatModel.position.z.toFixed(2)) } : null,
          hitCount: hat.hits,
          hitIds: Array.from(hat.hitIds),
        } : null,
        charge: charge ? {
          duration: Number(charge.duration.toFixed(3)),
          remaining: Number(Math.max(0, charge.duration - (state.elapsed - charge.startedAt)).toFixed(3)),
          speed: Number(charge.speed.toFixed(3)),
          lastStepSpeed: Number((charge.lastStepSpeed || 0).toFixed(3)),
          distance: Number((charge.distance || 0).toFixed(3)),
          direction: { x: Number(charge.dirX.toFixed(3)), z: Number(charge.dirZ.toFixed(3)) },
          hitCount: charge.hits,
        } : null,
        lastHatHit: state.lastHatHit ? { ...state.lastHatHit } : null,
        lastChargeHit: state.lastChargeHit ? { ...state.lastChargeHit } : null,
      };
    },
    useSkill() { return useCharacterSkill(); },
    debugSetSkillCooldown(seconds = 0) { state.skillReadyAt = state.elapsed + Math.max(0, Number(seconds) || 0); updateSkillHud(true); return skillRemainingCooldown(); },
    getMovementInfo() { return { viewMode: state.viewMode, moving: !!state.moving, running: !!state.running, sprintToggled: !!state.sprintToggled, sprintMode: settings.sprintMode, speed: (state.running ? RUN_SPEED : WALK_SPEED) * (state.blindActive ? BLIND_MOVE_FACTOR : 1), runSpeed: RUN_SPEED, walkSpeed: WALK_SPEED, chargeSpeedMultiplier: CHARGE_SPEED_MULTIPLIER, blind: !!state.blindActive, blindFactor: BLIND_MOVE_FACTOR, playerGroundY: state.playerGroundY }; },
    getCoreTowerInfo() {
      const t = state.coreTower;
      if (!t) return null;
      return { center: { x: t.center.x, z: t.center.z }, outerHalf: t.outerHalf, wallHeight: t.wallHeight, midY: t.midY, topY: t.topY, floors: t.floors, stairs: t.stairs, lights: t.lights.length, oldMeshesHidden: t.oldMeshes, pickMeshes: t.pickMeshes.length, solids: state.solids.filter((s) => (s.tag || '').startsWith('tower:')).length };
    },
    sampleGround(x, y, fromY = 0) { const px = x * MAZE_SCALE_XZ, pz = -y * MAZE_SCALE_XZ; return groundHeightAt(px, pz, fromY); },
    setTimeLeft(seconds) { const left = Math.max(0, Number(seconds) || 0); state.elapsed = clamp(TIME_LIMIT - left, 0, TIME_LIMIT); updateHud(); return TIME_LIMIT - state.elapsed; },
    advanceSimulation(seconds = 1, step = 0.05) {
      const total = Math.max(0, Math.min(180, Number(seconds) || 0));
      const dt = Math.max(0.005, Math.min(0.1, Number(step) || 0.05));
      const before = state.elapsed;
      let steps = 0;
      for (let t = 0; t < total - 1e-6; t += dt) {
        if (state.mode !== 'playing') break;
        state.elapsed += dt;
        updatePlayer(dt);
        updateDoors(dt);
        if (state.mixer) state.mixer.update(dt);
        updateHeroMotion(dt);
        updateShards(dt, state.elapsed);
        updateDroppedItems(dt);
        updateChests(dt);
        updatePrompt();
        updateMonsters(dt);
        checkBloodMoonTrigger();
        updateCamera(dt);
        updateFlashlightState(dt);
        updateAsh(dt);
        updateSpells(dt);
        steps += 1;
      }
      updateNightAtmosphere();
      // QA fast-forward helper: flush throttled HUD elements after simulated time so DOM checks are deterministic.
      updateMonsterHud(performance.now(), true);
      updateSkillHud(true);
      return { before, after: state.elapsed, steps, mode: state.mode, blind: !!state.blindActive };
    },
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
    setCamera(yaw, pitch, dist) { if (Number.isFinite(yaw)) state.yaw = wrapYaw(yaw); if (Number.isFinite(pitch)) state.pitch = clamp(pitch, 0.055, 0.92); if (Number.isFinite(dist)) state.camDist = clamp(dist, 3.1, 7.6); },
    look(dx, dy) { applyLookDelta(Number(dx) || 0, Number(dy) || 0); return { yaw: state.yaw, fpPitch: state.fpPitch, pitch: state.pitch }; },
    getViewAngles() { return { yaw: state.yaw, fpPitch: state.fpPitch, pitch: state.pitch, viewMode: state.viewMode }; },
    getCameraInfo() { return { viewMode: state.viewMode, yaw: state.yaw, pitch: state.pitch, fpPitch: state.fpPitch, camDist: state.camDist, camDistCurrent: state.camDistCurrent, camDistAllowed: state.cameraAllowedDist == null ? state.camDist : state.cameraAllowedDist, blocked: state.cameraAllowedDist != null && state.cameraAllowedDist < state.camDist - 0.01 }; },
    getCameraForward() { const v = new THREE.Vector3(); state.camera.getWorldDirection(v); return { x: v.x, y: v.y, z: v.z }; },
    aimFirstPersonAt3D(point) {
      if (!state.playerRoot || !Array.isArray(point)) return null;
      const target = new THREE.Vector3(point[0], point[1] || 0, point[2]);
      const p = state.playerRoot.position;
      const eye = new THREE.Vector3(p.x, p.y + FIRST_PERSON_EYE, p.z);
      const dx = target.x - eye.x, dy = target.y - eye.y, dz = target.z - eye.z;
      state.viewMode = 'first';
      state.yaw = wrapYaw(Math.atan2(-dx, -dz));
      state.fpPitch = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.32, 1.32);
      state.cameraSnap = true;
      updateViewVisuals();
      updateCamera(0.016);
      return { yaw: state.yaw, fpPitch: state.fpPitch, target: { x: target.x, y: target.y, z: target.z } };
    },
    aimFirstPersonAt(centerM) {
      if (!state.playerRoot || !Array.isArray(centerM)) return null;
      const target = layoutPoint(centerM);
      const p = state.playerRoot.position;
      const eye = new THREE.Vector3(p.x, p.y + FIRST_PERSON_EYE, p.z);
      const dx = target.x - eye.x, dy = target.y - eye.y, dz = target.z - eye.z;
      state.viewMode = 'first';
      state.yaw = wrapYaw(Math.atan2(-dx, -dz));
      state.fpPitch = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.32, 1.32);
      state.cameraSnap = true;
      updateViewVisuals();
      updateCamera(0.016);
      return { yaw: state.yaw, fpPitch: state.fpPitch, target: { x: target.x, y: target.y, z: target.z } };
    },
    lockPointer() { return requestPointerLock(); },
    unlockPointer() { releasePointerLockForUi(); syncPointerUi(); return true; },
    get pointerLocked() { return state.pointerLocked; },
    get pointerLockUnavailable() { return state.pointerLockUnavailable; },
    get altCursor() { return state.altCursor; },
    get fullscreen() { return isFullscreenNow(); },
    getMonsterInfo() {
      if (!state.monsterSystem) return null;
      const info = state.monsterSystem.getDebugInfo();
      if (info && typeof state.monsterSystem.getPlayerEffects === 'function') info.effects = state.monsterSystem.getPlayerEffects();
      return info;
    },
    setMonstersEnabled(enabled) { if (!state.monsterSystem) return false; state.monsterSystem.setEnabled(!!enabled); state.monstersEnabled = !!enabled; return true; },
    setMonsterVisionVisible(visible) { if (!state.monsterSystem) return false; state.monsterSystem.setVisionVisible(!!visible); state.monsterVisionVisible = !!visible; return true; },
    debugPlaceMonster(index, layoutX, layoutY, facingRad, freeze = false) { return state.monsterSystem ? state.monsterSystem.debugPlaceMonster(index, layoutX, layoutY, facingRad, freeze) : null; },
    debugTrapMonster(index, seconds = 2) { return state.monsterSystem ? state.monsterSystem.debugTrap(index, seconds) : false; },
    debugNavPath(fromX, fromZ, toX, toZ) { return state.monsterSystem && state.monsterSystem.debugNavPath ? state.monsterSystem.debugNavPath(fromX, fromZ, toX, toZ) : null; },
    simulateMonsterCapture(index = 0) { const m = state.monsterSystem && state.monsterSystem.monsters && state.monsterSystem.monsters[index]; if (!m) return false; return handleMonsterCapture(m); },
    getStealthInfo() { return { active: isStealthed(), remaining: getStealthRemaining(), armorCount: itemCount('revive_armor'), triggers: state.reviveArmorTriggers, captureCount: state.monsterCaptureCount, auraVisible: !!(state.stealthAura && state.stealthAura.mesh.visible), chaseCount: state.monsterChaseCount || 0, otherPlayersAlive: state.otherPlayersAlive || 0 }; },
    getAudioInfo() { return GameAudio.getAudioInfo(); },
    reviveDownedPlayer(target, reviver = null) { return reviveDownedPlayer(target, reviver); },
    getSettings() { return { ...settings }; },
    getDifficultyInfo() { return { id: DIFFICULTY.id, name: DIFFICULTY.name, timeLimitSeconds: TIME_LIMIT, hard: DIFFICULTY.id === 'hard' }; },
    getCharacter() {
      return {
        id: state.characterId, name: state.characterMeta ? state.characterMeta.name : '',
        label: state.characterMeta ? state.characterMeta.label : '',
        weapon: !!(state.characterMeta && state.characterMeta.weapon),
        weaponName: state.characterMeta ? (state.characterMeta.weaponName || null) : null,
        skillName: state.characterMeta && state.characterMeta.skill ? state.characterMeta.skill.name : null,
        presetOverlaysApplied: Number(state.presetOverlaysApplied || 0),
        visualVisible: state.playerVisual ? !!state.playerVisual.visible : null,
        bodyClass: document.body.className,
      };
    },
    getColliderSummary() {
      const out = {};
      for (const s of state.solids) {
        const key = (s.tag || 'other').split(':')[0];
        out[key] = (out[key] || 0) + 1;
      }
      return out;
    },
    getAnimationInfo() {
      return Object.fromEntries(Object.entries(state.actions).map(([key, action]) => [key, { clip: action.getClip().name, duration: Number(action.getClip().duration.toFixed(4)) }]));
    },
    getLightingInfo() {
      const env = state.environment;
      return {
        background: state.scene.background ? '#' + state.scene.background.getHexString() : null,
        fog: state.scene.fog ? state.scene.fog.constructor.name : null,
        fogDensity: state.scene.fog && state.scene.fog.density != null ? state.scene.fog.density : null,
        hemiIntensity: state.hemi ? state.hemi.intensity : null,
        sunIntensity: state.sun ? state.sun.intensity : null,
        fillIntensity: state.fill ? state.fill.intensity : null,
        playerLight: null,
        torchCount: env ? env.torches.length : 0,
        torchLightCount: env && env.torchLights ? env.torchLights.length : 0,
        torchExample: env && env.torchLights && env.torchLights[0] ? { baseIntensity: env.torchBaseIntensity, distance: env.torchLightDistance, decay: env.torchLightDecay, currentIntensity: env.torchLights[0].intensity } : null,
        torchPlacementCount: env && env.torchPlacementCount != null ? env.torchPlacementCount : null,
        torchEmberCount: env && env.torchEmberCount != null ? env.torchEmberCount : 0,
        environmentIntensity: state.scene.environmentIntensity,
        moonLightIntensity: state.sun ? state.sun.intensity : null,
        moonLightColor: state.sun ? '#' + state.sun.color.getHexString() : null,
        moonDirection: state.moonDir ? { x: Number(state.moonDir.x.toFixed(4)), y: Number(state.moonDir.y.toFixed(4)), z: Number(state.moonDir.z.toFixed(4)) } : null,
        skyPhase: Number(state.skyPhase.toFixed(4)),
        nightProgress: Number(state.nightProgress.toFixed(4)),
      };
    },
    useItem() { return useSelectedItem(); },
    getTorchEmberInfo() {
      const embers = state.environment && state.environment.torchEmbers;
      if (!embers) return null;
      const e = embers.entries && embers.entries[0];
      return { count: embers.count, mode: 'instanced', sampleOrigin: e ? [e.origin.x, e.origin.y, e.origin.z] : null, sampleDirection: e ? [e.dir.x, e.dir.y, e.dir.z] : null, material: embers.mesh ? { transparent: embers.mesh.material.transparent, depthTest: embers.mesh.material.depthTest, blending: embers.mesh.material.blending } : null };
    },
    getSkyInfo() {
      return {
        present: !!state.sky, phase: Number(state.skyPhase.toFixed(4)), elapsed: Number(state.elapsed.toFixed(2)), cycleSeconds: TIME_LIMIT, difficulty: DIFFICULTY.id,
        moonDirection: { x: Number(state.moonDir.x.toFixed(4)), y: Number(state.moonDir.y.toFixed(4)), z: Number(state.moonDir.z.toFixed(4)) },
        moonLightIntensity: state.sun ? state.sun.intensity : null, fogDensity: state.scene.fog ? state.scene.fog.density : null,
        fogBase: FOG_BASE_DENSITY, fogFinal: FOG_FINAL_DENSITY, visibilityProgress: Number(state.nightProgress.toFixed(4)),
        cloudTexture: !!state.sky?.cloudTex, moonTexture: !!state.sky?.moonTex,
        cloudLayers: state.sky?.cloudLayers || 0, cloudSampling: !!state.sky?.cloudData,
        cloudTextureSize: state.sky?.cloudTex?.image ? [state.sky.cloudTex.image.width || state.sky.cloudTex.image.naturalWidth || 0, state.sky.cloudTex.image.height || state.sky.cloudTex.image.naturalHeight || 0] : null,
        moonTransmission: state.sky?.moonTransmission == null ? 1 : Number(state.sky.moonTransmission.toFixed(4)),
        moonLightBase: MOON_BASE_INTENSITY, moonLightFloor: MOON_CLOUD_MIN,
      };
    },
    startBloodMoon(reason = 'qa') { return startBloodMoonEvent(String(reason || 'qa')); },
    setBloodMoonTime(seconds) {
      const ev = state.bloodMoon;
      if (!ev || !ev.started) return false;
      ev.startAt = state.elapsed - Math.max(0, Number(seconds) || 0);
      updateBloodMoonVisuals();
      updateNightAtmosphere();
      return true;
    },
    aimAtSkyTarget(target = 'face') {
      const ev = state.bloodMoon;
      if (!ev || !ev.started) return null;
      const dir = target === 'bloodMoon' ? ev.bloodMoonDir : target === 'whiteMoon' ? ev.whiteMoonDir : ev.faceDir;
      if (!dir) return null;
      state.viewMode = 'first';
      state.yaw = wrapYaw(Math.atan2(-dir.x, -dir.z));
      state.fpPitch = clamp(Math.asin(clamp(dir.y, -1, 1)), -1.32, 1.32);
      state.cameraSnap = true;
      updateViewVisuals();
      updateCamera(0.016);
      return { yaw: state.yaw, fpPitch: state.fpPitch, target: { x: Number(dir.x.toFixed(4)), y: Number(dir.y.toFixed(4)), z: Number(dir.z.toFixed(4)) } };
    },
    getBloodMoonInfo() {
      const ev = state.bloodMoon;
      const vec = (value) => value ? { x: Number(value.x.toFixed(4)), y: Number(value.y.toFixed(4)), z: Number(value.z.toFixed(4)) } : null;
      const types = state.monsterData && state.monsterData.types ? state.monsterData.types : {};
      const audio = GameAudio.getAudioInfo ? GameAudio.getAudioInfo() : {};
      return {
        active: !!(ev && ev.active), started: !!(ev && ev.started), reason: ev ? ev.reason : '',
        elapsed: ev && ev.started ? Number(Math.max(0, state.elapsed - ev.startAt).toFixed(2)) : 0,
        progress: {
          blood: Number(((ev && ev.blood) || 0).toFixed(4)), bloodFlow: Number(((ev && ev.bloodFlow) || 0).toFixed(4)),
          bloodMoonOpacity: Number(((ev && ev.bloodMoonOpacity) || 0).toFixed(4)),
          whiteMoonOpacity: Number((ev ? ev.whiteMoonOpacity : 1).toFixed(4)),
          faceReveal: Number(((ev && ev.faceReveal) || 0).toFixed(4)), cloudReveal: Number(((ev && ev.cloudReveal) || 0).toFixed(4)),
        },
        whiteMoonDir: vec(ev && ev.whiteMoonDir), bloodMoonDir: vec(ev && ev.bloodMoonDir), faceDir: vec(ev && ev.faceDir), lightDir: vec(ev && ev.lightDir),
        bloodMoonRadius: ev ? ev.bloodMoonRadius : null, faceSize: BLOOD_MOON_FACE_SIZE.slice(),
        buffSummary: ev && ev.buffSummary ? { ...ev.buffSummary } : null,
        ranges: {
          robotVisionM: types.robot_sentinel && types.robot_sentinel.vision ? types.robot_sentinel.vision.rangeM : null,
          ximangHearingM: types.ximang && types.ximang.hearing ? types.ximang.hearing.rangeM : null,
          xiyiDetectionM: types.xiyi && types.xiyi.ghost ? types.xiyi.ghost.detectionRangeM : null,
        },
        audio: {
          requested: !!audio.bloodMoonRequested,
          playing: !!audio.bloodMoonPlaying,
          ambientSuppressed: !!(window.AshenAmbient && window.AshenAmbient.getInfo && window.AshenAmbient.getInfo().suppressed),
        },
        skyTextures: { cloud: !!state.sky?.cloudTex, moon: !!state.sky?.moonTex, face: !!state.sky?.faceTex, bloodMoon: !!state.sky?.bloodMoonTex },
      };
    },
    getXrayState() {
      const overlays = state.xrayOverlays || [];
      const materials = overlays.map((overlay) => overlay.material).filter(Boolean);
      return {
        active: state.xrayActive,
        remaining: state.xrayActive ? Math.max(0, state.xrayUntil - state.elapsed) : 0,
        visible: !!(state.xrayGroup && state.xrayGroup.visible) && overlays.some((overlay) => overlay.visible),
        markers: state.xrayMarkers ? { ...state.xrayMarkers } : null,
        style: 'outline', labels: false,
        overlayCount: overlays.length,
        depthTestOff: materials.length > 0 && materials.every((material) => material.depthTest === false),
      };
    },
    setXrayRemaining(seconds) { if (state.xrayActive) { state.xrayUntil = state.elapsed + Math.max(0, Number(seconds) || 0); updateXrayHud(true); } return state.xrayActive; },
    getStats() {
      const info = state.renderer.info.render;
      return { difficulty: DIFFICULTY.id, timeLimitSeconds: TIME_LIMIT, calls: info.calls, triangles: info.triangles, points: info.points, lines: info.lines, elapsed: state.elapsed, shards: state.shardCount, openedDoors: state.openedDoors.size, mode: state.mode, spells: state.spells.length, ash: !!state.ash, score: state.score, timeLeft: Math.max(0, TIME_LIMIT - state.elapsed), pickables: state.pickables.length, viewMode: state.viewMode, chestsOpened: state.chests.filter((c) => c.opened).length, solids: state.solids.length, inventory: { ...state.inventory }, hotbar: state.hotbar.map((slot) => slot ? { id: slot.id, count: slot.count } : null), bagUsed: state.bag.filter(Boolean).length, selected: state.hotbarSelected, xrayActive: state.xrayActive, torches: state.environment ? state.environment.torches.length : 0, ivyLeaves: state.environment && state.environment.ivy ? state.environment.ivy.leaves : 0, wallTextures: state.environment && state.environment.wallTextures ? state.environment.wallTextures.replaced.length : 0, monstersEnabled: !!state.monstersEnabled, monsters: state.monsterSystem ? state.monsterSystem.monsters.length : 0, stealthRemaining: getStealthRemaining(), armorCount: itemCount('revive_armor') }; 
    },
    getGateSeals() { return { passThroughDoors: PASS_THROUGH_DOOR_IDS.slice(), zones: EXTRA_GATE_ZONES.map((z) => ({ zone: z.zone, name: z.nameZh, sealEdges: z.sealEdges.map((edge) => edge.join(':')) })), totalSealMeshes: state.sealedWallMeshes ? state.sealedWallMeshes.length : 0 }; },
    getSealedRooms() {
      return SEALED_ARMORY_ROOMS.map((room) => {
        const zone = (state.layout.zones || []).find((z) => z.id === room.zone);
        const door = state.doors.get(room.doorId);
        const chest = state.chestById.get(room.chestId);
        return {
          zone: room.zone, name: room.nameZh, doorId: room.doorId, chestId: room.chestId,
          sealEdges: room.sealEdges.map((edge) => edge.join(':')),
          boundsM: room.boundsM,
          doorEdge: door && door.rec.edge ? door.rec.edge.join(':') : null,
          doorOpen: !!(door && door.open),
          chestPos: chest && chest.def ? chest.def.pos_m : null,
          visualWalls: state.sealedWallMeshes ? state.sealedWallMeshes.filter((m) => m.userData.sealedRoomZone === room.zone).length : 0,
          allSealWalls: state.sealedWallMeshes ? state.sealedWallMeshes.length : 0,
          zoneCenter: zone && zone.center_m ? zone.center_m : null,
        };
      });
    },
    canStandAtBlender(x, y, fromY = 0) {
      const gx = x * MAZE_SCALE_XZ, gz = -y * MAZE_SCALE_XZ;
      const gy = groundHeightAt(gx, gz, fromY);
      return !collidesAt(gx, gz, PLAYER_RADIUS, gy);
    },
    getTarget() { return nextObjectiveTarget(); },
  };
  if (QA_FORCE_BLOOD_MOON) startBloodMoonEvent('qa');
  window.__ashenReady = true;
  if (new URLSearchParams(location.search).has('qa')) console.info('[ashen] qa mode');
}

init().catch((error) => {
  console.error(error);
  state.mode = 'error';
  stopLoaderPresentation();
  if (ui.loaderError) {
    ui.loaderError.textContent = '载入失败，请确认本地服务器正在运行并刷新重试。' + ((error && error.message) ? '\n' + error.message : '');
    ui.loaderError.hidden = false;
  }
});
