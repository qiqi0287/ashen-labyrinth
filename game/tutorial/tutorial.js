import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const DATA_URL = new URL('../data/monsters.json', import.meta.url).href;
const MODEL_BASE = new URL('../assets/models/', import.meta.url).href;
const SEEN_KEY = 'ashen.tutorial.seen';
const TARGET_Z = 0.95;
const START_Z = -1.45;

const CHAPTERS = [
  { id: 'flow', kind: 'info', kicker: 'GAME FLOW', title: '先看清这一局要怎么走',
    lead: '目标很简单：在倒计时结束前，带着三枚余烬核心从撤离门离开；普通模式 10 分钟、困难模式 5 分钟，关卡与规则相同。途中可以开宝箱、用道具，并避开或控制怪物。',
    menuLabel: '整体流程', menuSmall: '选角 → 取三核 → 撤离' },
  { id: 'controls', kind: 'info', kicker: 'CONTROLS', title: '先学会这几个操作',
    lead: '所有操作只需要键盘和鼠标。右侧是可以亲自按一下的按键练习区。<kbd>F</kbd> 是角色专属技能：达妮娅水泡禁锢、菲八回旋礼帽、牛马蛮牛冲撞，冷却统一 10 秒。',
    menuLabel: '操作与视角', menuSmall: '移动 · 交互 · 物品 · 菜单' },
  { id: 'items', kind: 'info', kicker: 'LOOT & ITEMS', title: '开箱、带道具，然后活着撤离',
    lead: '回廊里藏着 7 个宝箱。每个箱子只出一件道具；看懂白眼、复活甲和手电筒，就能把怪物带来的压力降下来。',
    menuLabel: '宝箱与道具', menuSmall: '白眼 / 复活甲 / 手电筒' },
  { id: 'robot', kind: 'enemy', typeId: 'robot_sentinel', kicker: 'ATTACK DEMO 01 · SIGHT', title: '示警机器人：看见就追上来',
    menuLabel: '示警机器人', menuSmall: '视野 → 追击 → 抓捕' },
  { id: 'ximang', kind: 'enemy', typeId: 'ximang', kicker: 'ATTACK DEMO 02 · HEARING', title: '希盲：循声而来的抓击',
    menuLabel: '希盲', menuSmall: '听觉 → 奔袭 → 抓击' },
  { id: 'xiyi', kind: 'enemy', typeId: 'xiyi', kicker: 'ATTACK DEMO 03 · GHOST', title: '希夷：接触之后，视野只剩一条缝',
    menuLabel: '希夷', menuSmall: '核心感知 → 接触致盲' }
];

const MENU_GROUPS = [
  { id: 'flow', label: '游戏流程', eyebrow: 'FLOW & CONTROLS', ids: ['flow', 'controls', 'items'] },
  { id: 'enemy', label: '敌人攻击行为演示', eyebrow: 'ATTACK DEMOS', ids: ['robot', 'ximang', 'xiyi'] }
];

const KEY_INFO = {
  KeyW: { label: 'W', text: '向前移动（相对镜头方向）' },
  KeyA: { label: 'A', text: '向左移动' },
  KeyS: { label: 'S', text: '向后移动' },
  KeyD: { label: 'D', text: '向右移动' },
  ShiftLeft: { label: 'Shift', text: '奔跑；长按或按一次切换可在设置里选择' },
  KeyE: { label: 'E', text: '与最近的门、宝箱、核心、掉落物或撤离门交互' },
  KeyF: { label: 'F', text: '角色专属技能（冷却 10 秒）：达妮娅发射水泡；菲八掷出回旋礼帽；牛马低头冲撞（蛮牛冲撞）。示例机器人与糯糯暂无专属技能' },
  KeyR: { label: 'R', text: '使用当前快捷栏中的主动道具' },
  KeyG: { label: 'G', text: '丢弃当前快捷栏中的 1 个道具' },
  KeyB: { label: 'B', text: '打开或关闭 3×4 背包' },
  KeyZ: { label: 'Z', text: '第一 / 第三人称切换' },
  Digit1: { label: '1', text: '选择快捷栏第 1 格' },
  Digit2: { label: '2', text: '选择快捷栏第 2 格' },
  Digit3: { label: '3', text: '选择快捷栏第 3 格' },
  Digit4: { label: '4', text: '选择快捷栏第 4 格' },
  Escape: { label: 'Esc', text: '暂停并打开菜单（游戏中）' },
  KeyM: { label: 'M', text: '全局氛围音乐静音 / 开启' }
};

const state = {
  data: null,
  types: {},
  dataReady: false,
  dataError: null,
  initialized: false,
  currentId: null,
  currentDef: null,
  chapterToken: 0,
  seen: new Set(),
  menuButtons: new Map(),
  actors: new Map(),
  demo: null,
  viewer: {
    ready: false, renderer: null, scene: null, camera: null, pmrem: null,
    target: null, effects: null, floor: null, emberLight: null, spiritLight: null,
    resizeObserver: null, lastTime: 0, buildError: null
  },
  uiBound: false
};
const els = {};

function $(id) { return document.getElementById(id); }

function cacheEls() {
  els.app = document.querySelector('.tut-app');
  els.chapterMenu = $('tut-chapters');
  els.copy = $('lesson-copy');
  els.infoVisual = $('tut-info-visual');
  els.demoWrap = $('tut-demo-wrap');
  els.demoStage = $('tut-demo-stage');
  els.canvas = $('tut-demo-canvas');
  els.badge = $('tut-demo-badge');
  els.corner = $('tut-demo-corner');
  els.loading = $('tut-demo-loading');
  els.loadingText = $('tut-demo-loading-text');
  els.error = $('tut-demo-error');
  els.stepLabel = $('tut-demo-step');
  els.phaseTitle = $('tut-demo-phase-title');
  els.phaseCopy = $('tut-demo-phase-copy');
  els.steps = $('tut-demo-steps');
  els.replay = $('tut-demo-replay');
  els.prev = $('tut-prev');
  els.next = $('tut-next');
  els.page = $('tut-page');
  els.progressCount = $('tut-progress-count');
  els.progressFill = $('tut-progress-fill');
  els.kicker = $('lesson-kicker');
  els.title = $('lesson-title');
  els.lead = $('lesson-lead');
}

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
    if (ch === '&') return '&amp;';
    if (ch === '<') return '&lt;';
    if (ch === '>') return '&gt;';
    if (ch === '"') return '&quot;';
    return '&#39;';
  });
}
function pad2(value) { return value < 10 ? '0' + value : String(value); }
function num(value, fallback) { const n = Number(value); return Number.isFinite(n) ? n : fallback; }
function fmt(value, digits) {
  const d = digits == null ? 2 : digits;
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  const fixed = n.toFixed(d);
  return fixed.replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
}
function secs(value, digits) { return fmt(value, digits == null ? 2 : digits) + ' s'; }
function trapSeconds(def) {
  const level = Math.max(1, Math.round(num(def && def.weightLevel, 1)));
  const factor = level <= 1 ? 1 : Math.max(0.35, 1 - (level - 1) * 0.15);
  const base = def && Number.isFinite(Number(def.bubbleTrapSeconds)) ? Number(def.bubbleTrapSeconds) : num(state.data && state.data.bubbleTrapBaseSeconds, 2);
  return base * factor;
}
function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function getAi(def) { return def && def.ai ? def.ai : 'sight'; }
function getChapter(id) { return CHAPTERS.find(function (chapter) { return chapter.id === id; }) || null; }
function getDef(typeId) { return typeId && state.types ? state.types[typeId] || null : null; }
function chapterIndex(id) { return CHAPTERS.findIndex(function (chapter) { return chapter.id === id; }); }

function readSeen() {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
    const out = new Set();
    if (Array.isArray(raw)) {
      for (const id of raw) if (getChapter(id)) out.add(id);
    }
    return out;
  } catch (error) { return new Set(); }
}
function saveSeen() {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(Array.from(state.seen))); } catch (error) { /* storage can be unavailable */ }
}
function markSeen(id) {
  if (!getChapter(id) || state.seen.has(id)) return false;
  state.seen.add(id);
  saveSeen();
  return true;
}

function enemyLeadText(def) {
  if (!def) return '怪物数据读取失败。';
  const chase = def.chase || {};
  if (getAi(def) === 'sight') {
    const vision = def.vision || {};
    return '它用 ' + fmt(vision.rangeM, 0) + ' m / ' + fmt(num(vision.halfAngleDeg, 35) * 2, 0) + '° 的扇形视野搜寻目标；看到后追到约 ' +
      fmt(chase.captureRangeM || 1.9, 2) + ' m 处，蓄力 ' + secs(chase.captureWindupS == null ? 0.45 : chase.captureWindupS) + '再挥击。';
  }
  if (getAi(def) === 'hearing') {
    const hearing = def.hearing || {};
    return '它没有视觉，但 ' + fmt(hearing.rangeM || 80, 0) + ' m 内的任何脚步、开门和交互声都会让它以约 ' +
      fmt(chase.chaseSpeedMps || 8, 2) + ' m/s 循声冲来。';
  }
  const ghost = def.ghost || {};
  return '它通常被动；当你带着余烬核心进入 ' + fmt(ghost.detectionRangeM || 17.33, 0) + ' m，或被攻击后，它才会缓慢飘来，用接触让你致盲、减速。';
}

function setupChapterHeading(chapter) {
  const def = chapter.typeId ? getDef(chapter.typeId) : null;
  state.currentDef = def || null;
  els.kicker.textContent = chapter.kicker;
  els.title.textContent = chapter.title;
  if (chapter.typeId) els.lead.textContent = def ? enemyLeadText(def) : '教程需要读取 game/data/monsters.json，但这次读取失败了。';
  else els.lead.textContent = chapter.lead;
}

function setupCopyAndVisual(chapter, def, token) {
  if (chapter.kind === 'info') {
    stopDemo();
    els.infoVisual.hidden = false;
    els.demoWrap.hidden = true;
    els.copy.innerHTML = infoCopyHtml(chapter);
    els.infoVisual.innerHTML = infoVisualHtml(chapter);
    if (chapter.id === 'controls') resetKeyReadout();
    return;
  }
  els.infoVisual.hidden = true;
  els.demoWrap.hidden = false;
  if (!def) {
    els.copy.innerHTML = '<p class="tut-warn">怪物数据读取失败，无法播放攻击演示。请刷新页面或检查 <code>game/data/monsters.json</code>。</p>';
    openEnemyError('无法读取怪物数据');
    return;
  }
  els.copy.innerHTML = enemyCopyHtml(def);
  openEnemyChapter(chapter, def, token);
}

function buildMenu() {
  if (!els.chapterMenu) return;
  els.chapterMenu.innerHTML = '';
  state.menuButtons = new Map();
  for (const group of MENU_GROUPS) {
    const groupEl = document.createElement('div');
    groupEl.className = 'tut-menu-group';
    const label = document.createElement('p');
    label.className = 'tut-group-label';
    label.innerHTML = '<span>' + esc(group.label) + '</span><small>' + esc(group.eyebrow) + '</small>';
    groupEl.appendChild(label);
    const list = document.createElement('div');
    list.className = 'tut-chapter-list';
    for (const id of group.ids) {
      const chapter = getChapter(id);
      if (!chapter) continue;
      const index = chapterIndex(chapter.id);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tut-chapter';
      button.dataset.chapter = chapter.id;
      button.innerHTML = '<span class="tut-chapter-index">' + pad2(index + 1) + '</span>' +
        '<span class="tut-chapter-copy"><strong>' + esc(chapter.menuLabel) + '</strong><small>' + esc(chapter.menuSmall) + '</small></span>' +
        '<span class="tut-chapter-check" aria-hidden="true"></span>';
      button.addEventListener('click', function () { setChapter(chapter.id, { scroll: true }); });
      list.appendChild(button);
      state.menuButtons.set(chapter.id, button);
    }
    groupEl.appendChild(list);
    els.chapterMenu.appendChild(groupEl);
  }
}

function refreshMenuState() {
  for (const [id, button] of state.menuButtons) {
    const active = id === state.currentId;
    button.classList.toggle('is-active', active);
    button.classList.toggle('is-seen', state.seen.has(id));
    if (active) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
  const pageLabel = state.currentId ? getChapter(state.currentId) : null;
  if (els.app) els.app.dataset.chapter = state.currentId || '';
  if (pageLabel) els.app.dataset.chapterKind = pageLabel.kind;
}
function updateProgress() {
  const total = CHAPTERS.length;
  const count = CHAPTERS.filter(function (chapter) { return state.seen.has(chapter.id); }).length;
  if (els.progressCount) els.progressCount.textContent = count + ' / ' + total;
  if (els.progressFill) els.progressFill.style.width = (count / total * 100).toFixed(1) + '%';
}

function updatePager(chapter) {
  const index = CHAPTERS.indexOf(chapter);
  if (els.prev) {
    els.prev.disabled = index <= 0;
    els.prev.dataset.chapter = index > 0 ? CHAPTERS[index - 1].id : '';
  }
  if (els.next) {
    els.next.disabled = index >= CHAPTERS.length - 1;
    els.next.dataset.chapter = index < CHAPTERS.length - 1 ? CHAPTERS[index + 1].id : '';
  }
  if (els.page) els.page.textContent = pad2(index + 1) + ' / ' + pad2(CHAPTERS.length);
}

function setHash(id) {
  try {
    const target = '#' + encodeURIComponent(id);
    if (location.hash !== target) history.replaceState(null, '', target);
  } catch (error) { /* file:// or restricted history */ }
}

function setChapter(id, options) {
  options = options || {};
  const chapter = getChapter(id) || getChapter('flow');
  if (!chapter) return;
  if (state.currentId === chapter.id && !options.force) return;
  state.currentId = chapter.id;
  state.chapterToken += 1;
  const token = state.chapterToken;
  markSeen(chapter.id);
  setupChapterHeading(chapter);
  refreshMenuState();
  updateProgress();
  clearKeyHighlights();
  setupCopyAndVisual(chapter, chapter.typeId ? getDef(chapter.typeId) : null, token);
  updatePager(chapter);
  document.title = chapter.menuLabel + ' · 教程关 · 灰幕回廊';
  if (options.updateHash !== false) setHash(chapter.id);
  if ((options.scroll || options.initial) && !options.initial && window.scrollY > 80) {
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (error) { window.scrollTo(0, 0); }
  }
}

function initialChapterId() {
  let raw = '';
  try { raw = decodeURIComponent((location.hash || '').replace(/^#/, '')); } catch (error) { raw = ''; }
  return getChapter(raw) ? raw : 'flow';
}

function bindUiEvents() {
  if (state.uiBound) return;
  state.uiBound = true;
  if (els.prev) els.prev.addEventListener('click', function () { if (els.prev.dataset.chapter) setChapter(els.prev.dataset.chapter, { scroll: true }); });
  if (els.next) els.next.addEventListener('click', function () { if (els.next.dataset.chapter) setChapter(els.next.dataset.chapter, { scroll: true }); });
  if (els.replay) els.replay.addEventListener('click', function () {
    if (state.demo) {
      state.demo.startedAt = nowSeconds();
      state.demo.phaseIndex = -1;
      state.demo.hitActive = false;
      applyDemoPhase(state.demo, 0, true);
    }
  });
  window.addEventListener('keydown', onTesterKeyDown);
  window.addEventListener('keyup', onTesterKeyUp);
  window.addEventListener('blur', clearKeyHighlights);
  document.addEventListener('click', onKeycapClick);
  window.addEventListener('hashchange', function () {
    let id = '';
    try { id = decodeURIComponent((location.hash || '').replace(/^#/, '')); } catch (error) { id = ''; }
    if (id && getChapter(id) && id !== state.currentId) setChapter(id, { updateHash: false, scroll: false });
  });
}

function nowSeconds() { return performance.now() / 1000; }

function stopDemo() {
  state.demo = null;
  hideAllActors();
  hideAllDemoEffects();
  if (state.viewer.target) state.viewer.target.visible = false;
  if (els.demoStage) els.demoStage.classList.remove('is-blinded', 'is-hit');
  if (els.loading) els.loading.hidden = true;
  if (els.error) els.error.hidden = true;
}

function openEnemyChapter(chapter, def, token) {
  stopDemo();
  if (els.infoVisual) els.infoVisual.hidden = true;
  if (els.demoWrap) els.demoWrap.hidden = false;
  if (els.error) { els.error.hidden = true; els.error.textContent = ''; }
  if (els.loading) {
    els.loading.hidden = false;
    els.loadingText.textContent = '正在读取 ' + (def.name || '怪物') + ' 的演示模型…';
  }
  if (els.badge) els.badge.textContent = 'ATTACK DEMO · ' + (def.name || '');
  if (els.corner) els.corner.textContent = '3D LIVE GLB';
  if (els.stepLabel) els.stepLabel.textContent = '演示步骤';
  if (els.phaseTitle) els.phaseTitle.textContent = def.name + ' · 攻击行为演示';
  if (els.phaseCopy) els.phaseCopy.textContent = '';
  if (els.steps) els.steps.innerHTML = '';
  let viewerOk = true;
  try { ensureViewer(); } catch (error) { viewerOk = false; openEnemyError('三维演示初始化失败：' + (error && error.message ? error.message : String(error))); }
  if (!viewerOk) return;
  const plan = buildPlan(def);
  getOrLoadActor(def).then(function (actor) {
    if (state.chapterToken !== token || state.currentId !== chapter.id) return;
    beginDemo(def, plan, actor, chapter);
  }).catch(function (error) {
    if (state.chapterToken !== token || state.currentId !== chapter.id) return;
    openEnemyError('模型载入失败：' + (error && error.message ? error.message : String(error)));
  });
}

function openEnemyError(message) {
  if (els.loading) els.loading.hidden = true;
  if (els.error) { els.error.hidden = false; els.error.textContent = message; }
  if (els.phaseTitle) els.phaseTitle.textContent = '演示暂不可用';
  if (els.phaseCopy) els.phaseCopy.textContent = message;
}

function clearKeyHighlights() {
  document.querySelectorAll('.tut-key.is-down').forEach(function (key) { key.classList.remove('is-down'); });
}

function resetKeyReadout() {
  const readout = document.getElementById('tut-key-readout');
  if (readout) readout.innerHTML = '<span class="muted">按下一个按键，这里会显示它的作用。</span>';
}
function showKeyInfo(code) {
  const info = KEY_INFO[code];
  if (!info) return;
  const readout = document.getElementById('tut-key-readout');
  if (!readout) return;
  readout.innerHTML = '<b>' + esc(info.label) + '</b> · ' + esc(info.text);
}
function normalizeKeyCode(code) {
  if (code === 'ShiftRight') return 'ShiftLeft';
  return code;
}
function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}
function onTesterKeyDown(event) {
  if (state.currentId !== 'controls') return;
  const code = normalizeKeyCode(event.code);
  if (!KEY_INFO[code]) return;
  if (event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return;
  const keys = document.querySelectorAll('.tut-key[data-code="' + code + '"]');
  if (!keys.length) return;
  keys.forEach(function (key) { key.classList.add('is-down'); });
  showKeyInfo(code);
  if (code !== 'Escape') event.preventDefault();
}
function onTesterKeyUp(event) {
  if (state.currentId !== 'controls') return;
  const code = normalizeKeyCode(event.code);
  if (!KEY_INFO[code]) return;
  document.querySelectorAll('.tut-key[data-code="' + code + '"]').forEach(function (key) { key.classList.remove('is-down'); });
}
function onKeycapClick(event) {
  if (state.currentId !== 'controls') return;
  const target = event.target && event.target.closest ? event.target.closest('.tut-key[data-code]') : null;
  if (!target) return;
  const code = target.dataset.code;
  if (!KEY_INFO[code]) return;
  target.classList.add('is-down');
  showKeyInfo(code);
  window.setTimeout(function () { target.classList.remove('is-down'); }, 180);
}

function infoCopyHtml(chapter) {
  if (chapter.id === 'flow') return flowCopyHtml();
  if (chapter.id === 'controls') return controlsCopyHtml();
  return itemsCopyHtml();
}
function infoVisualHtml(chapter) {
  if (chapter.id === 'flow') return flowVisualHtml();
  if (chapter.id === 'controls') return controlsVisualHtml();
  return itemsVisualHtml();
}

function flowCopyHtml() {
  const steps = [
    { title: '选好角色', body: '在开始界面的 <strong>角色预览</strong> 里挑选角色。达妮娅、菲八、牛马分别拥有 <kbd>F</kbd> 水泡禁锢 / 回旋礼帽 / 蛮牛冲撞，冷却统一 10 秒；示例机器人与糯糯暂无专属技能。选好后点“选择确定”。' },
    { title: '进入回廊', body: '从“开始游戏”进入对局，按提示选择普通或困难模式。用 <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 移动、<kbd>Shift</kbd> 奔跑；点击画面锁定鼠标转动视角。' },
    { title: '搜刮宝箱', body: '回廊中有 <strong>7 个宝箱</strong>：靠近按 <kbd>E</kbd> 或对准后点击左键开启。每个宝箱只出 <strong>1 件</strong>道具——白眼、复活甲或手电筒。' },
    { title: '取齐三枚余烬核心', body: '三枚核心分别在 <strong>匠坊院</strong>、<strong>核心塔顶</strong> 与 <strong>撤离门前</strong>。走近即可拾取；集齐三枚后撤离门解除封锁。' },
    { title: '避开 / 控制怪物', body: '对局共 5 只怪物：3 台示警机器人、1 只希盲、1 只希夷。它们分别靠视野、听觉、核心与攻击激怒感知来锁定你；用 <kbd>F</kbd> 专属技能（水泡禁锢 / 回旋礼帽 / 蛮牛冲撞）、隐匿、手电筒与复活甲应对，菜单后半部分有逐只演示。技能冷却统一 10 秒。' },
    { title: '从撤离门离开', body: '三枚核心集齐后，前往最近的撤离门，按 <kbd>E</kbd> 或对准后点击左键完成撤离。' }
  ];
  let html = '<div class="tut-goal"><span>通关目标</span><strong>在倒计时结束前（普通 10:00 / 困难 05:00）集齐三枚余烬核心，并从撤离门离开。</strong></div>';
  html += '<ol class="tut-flow-steps">';
  for (let i = 0; i < steps.length; i += 1) {
    html += '<li class="tut-flow-step"><span class="tut-flow-step-index">' + pad2(i + 1) + '</span><div><strong>' + steps[i].title + '</strong><p>' + steps[i].body + '</p></div></li>';
  }
  html += '</ol>';
  html += '<p class="tut-warn"><strong>失败条件：</strong>倒计时归零；或者被示警机器人 / 希盲抓住且身上没有复活甲。</p>';
  html += '<p class="tut-note">左上角目标卡会显示下一枚核心或撤离门的名称与直线距离；对局中随时按 <kbd>Esc</kbd> 查看操作。</p>';
  return html;
}

function flowVisualHtml() {
  const nodes = [
    ['01', '选角', '角色预览 → 选择确定'],
    ['02', '进局', 'WASD + Shift · 点击锁定视角'],
    ['03', '搜刮', '7 个宝箱 · 每箱 1 件'],
    ['04', '三核', '匠坊院 / 核心塔顶 / 撤离门前'],
    ['05', '避怪', '视野 / 听觉 / 核心感知'],
    ['06', '撤离', '集齐三核 · E / 左键']
  ];
  let html = '<div class="tut-infographic-head"><p class="eyebrow">ROUTE MAP</p><h2>一局流程一览</h2><p>把目标记成一条路线：先拿核心，再去撤离门。</p></div><div class="flow-map">';
  for (const node of nodes) {
    html += '<div class="flow-node"><span>' + node[0] + '</span><strong>' + node[1] + '</strong><small>' + node[2] + '</small></div>';
  }
  html += '</div><p class="tut-visual-note">路线不是固定的：三枚核心可以按任意顺序取得，只要在倒计时结束前从撤离门离开。</p>';
  return html;
}

function controlsCopyHtml() {
  function row(keys, text) {
    return '<div class="tut-key-list-row"><span class="tut-key-list-keys">' + keys + '</span><span>' + text + '</span></div>';
  }
  let html = '<p>开始后先点击画面锁定鼠标；按住 <kbd>Alt</kbd> 可临时显示光标。右侧的按键练习区会响应键盘输入。</p>';
  html += '<h3>移动与视角</h3><div class="tut-key-list">';
  html += row('<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>', '相对镜头方向移动');
  html += row('<kbd>Shift</kbd>', '奔跑（长按或按一次切换可在设置里选择）');
  html += row('<kbd>鼠标</kbd> + <kbd>鼠标左键</kbd>', '转动视角；左键用于准星交互 / 拾取，也可开关选中的手电筒');
  html += row('<kbd>Alt</kbd>', '按住临时显示鼠标，松开后重新锁定');
  html += row('<kbd>Z</kbd>', '第一 / 第三人称切换');
  html += '</div>';
  html += '<h3>交互与战斗</h3><div class="tut-key-list">';
  html += row('<kbd>E</kbd>', '与最近的门、宝箱、核心、掉落物或撤离门交互');
  html += row('<kbd>F</kbd>', '角色专属技能（冷却 10 秒）：达妮娅向前发射水泡；菲八掷出回旋礼帽；牛马低头冲刺（蛮牛冲撞）。示例机器人与糯糯暂无专属技能');
  html += row('<kbd>R</kbd>', '使用当前快捷栏中的主动道具（白眼、手电筒等）');
  html += row('<kbd>G</kbd>', '丢弃当前快捷栏中的 1 个道具');
  html += '</div>';
  html += '<h3>物品与菜单</h3><div class="tut-key-list">';
  html += row('<kbd>1</kbd>–<kbd>4</kbd>', '选择快捷栏');
  html += row('<kbd>B</kbd> 或右下角行囊图标', '打开 / 关闭 3×4 背包');
  html += row('<kbd>Esc</kbd>', '暂停并打开菜单（设置 / 操作 / 画面 / 玩法介绍）');
  html += row('<kbd>M</kbd>', '全局氛围音乐静音 / 开启');
  html += '</div>';
  html += '<p class="tut-note">复活甲是携带生效的被动道具，不用按 <kbd>R</kbd>；打开背包后可以右键道具，或把它拖到丢弃区。角色专属技能使用后统一冷却 10 秒；水泡的禁锢时间会随怪物重量等级变化。</p>';
  return html;
}

function controlsVisualHtml() {
  function key(label, code, wide) {
    return '<span class="tut-key' + (wide ? ' wide' : '') + '" data-code="' + code + '">' + label + '</span>';
  }
  let html = '<div class="tut-infographic-head"><p class="eyebrow">PRESS & LEARN</p><h2>按一下试试</h2><p>点击页面后按下这些按键，键帽会亮起并解释作用；也可以直接用鼠标点亮它们。</p></div>';
  html += '<div class="keyboard-showcase">';
  html += '<div class="keyboard-panel"><div class="keyboard-slots">';
  html += '<div class="key-row">' + key('W', 'KeyW') + '</div>';
  html += '<div class="key-row">' + key('A', 'KeyA') + key('S', 'KeyS') + key('D', 'KeyD') + '</div>';
  html += '<div class="key-row">' + key('Shift', 'ShiftLeft', true) + key('E', 'KeyE') + key('F', 'KeyF') + key('R', 'KeyR') + key('G', 'KeyG') + '</div>';
  html += '<div class="key-row">' + key('1', 'Digit1') + key('2', 'Digit2') + key('3', 'Digit3') + key('4', 'Digit4') + key('B', 'KeyB') + key('Z', 'KeyZ') + '</div>';
  html += '<div class="key-row">' + key('Esc', 'Escape', true) + key('M', 'KeyM', true) + '</div>';
  html += '</div><p class="keyboard-hint">移动、奔跑、交互、道具和菜单按键都可以在这里试按。</p></div>';
  html += '<div class="mouse-diagram"><span class="mouse-shape" aria-hidden="true"></span><span>鼠标：转动视角 / 按左键交互；按住 Alt 时显示光标。</span></div>';
  html += '<p id="tut-key-readout" class="key-readout" aria-live="polite"><span class="muted">按下一个按键，这里会显示它的作用。</span></p>';
  html += '</div>';
  return html;
}

function itemIcon(kind) {
  if (kind === 'eye') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.6 12c3-4.9 6.8-7.1 9.4-7.1s6.4 2.2 9.4 7.1c-3 4.9-6.8 7.1-9.4 7.1S5.6 16.9 2.6 12Z"/><circle cx="12" cy="12" r="2.7"/><path d="M12 4.9v1.4M12 17.7v1.4M4.7 8.1l1.2.8M18.1 8.1l-1.2.8M4.7 15.9l1.2-.8M18.1 15.9l-1.2-.8"/></svg>';
  }
  if (kind === 'armor') {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8 19 5.9v5.2c0 4.4-2.8 7.7-7 10.1-4.2-2.4-7-5.7-7-10.1V5.9L12 2.8Z"/><path d="M8.3 10h7.4M12 7.3v8.6"/></svg>';
  }
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 2.8h8.8l-1.7 6.1H9L7 2.8Z"/><path d="M12 8.9v11.2M8.6 13.2h6.8M10.4 20.1h3.2M16.8 5.7l2.1-1.2M17.4 8.2l2.4.3"/></svg>';
}

function itemsCopyHtml() {
  let html = '<p>回廊中有 <strong>7 个宝箱</strong>。靠近后按 <kbd>E</kbd> 或对准点击左键打开，每个宝箱只掉 <strong>1 件</strong>道具：白眼、复活甲或手电筒。</p>';
  html += '<div class="tut-item-rules">';
  html += '<div class="tut-item-rule"><b>白眼</b>：选中后按 <kbd>R</kbd>，30 秒内透视所有余烬核心、房门、关键建筑和撤离门。</div>';
  html += '<div class="tut-item-rule"><b>复活甲</b>：携带即生效的被动道具。第一次被怪物抓住时自动消耗 1 件，并进入 5 秒隐匿。</div>';
  html += '<div class="tut-item-rule"><b>手电筒</b>：满电可累计照明 20 秒，选中后按鼠标左键或 <kbd>R</kbd> 开关。照住希夷约 2 秒可把它驱散。</div>';
  html += '</div>';
  html += '<h3>快捷栏与背包</h3>';
  html += '<p>快捷栏 4 格、背包 3×4 格。按 <kbd>1</kbd>–<kbd>4</kbd> 选择快捷栏；快捷栏满了以后，新道具会自动进入背包。按 <kbd>B</kbd> 打开背包。</p>';
  html += '<p>按 <kbd>G</kbd> 可丢弃手中的 1 个道具；背包内可右键选择丢弃 1 个 / 全部，或拖到下方丢弃区丢掉整叠。丢弃会发出声音，可能惊动希盲；丢下全部余烬核心可以解除希夷的核心索敌。</p>';
  html += '<p class="tut-note">当前每个宝箱从三件道具里只随机出一件；快捷栏与背包的格子容量已按新规则更新。</p>';
  return html;
}

function itemsVisualHtml() {
  let html = '<div class="tut-infographic-head"><p class="eyebrow">LOOT</p><h2>每箱三选一</h2><p>每个宝箱只出 1 件，三件道具分别解决“看见、保命、驱散”。</p></div>';
  html += '<div class="item-grid">';
  html += '<article class="item-tile glyph-divine"><span class="item-glyph">' + itemIcon('eye') + '</span><strong>白眼</strong><small>30 秒透视</small><small>主动 · R</small></article>';
  html += '<article class="item-tile glyph-guard"><span class="item-glyph">' + itemIcon('armor') + '</span><strong>复活甲</strong><small>抵挡一次死亡</small><small>被动携带</small></article>';
  html += '<article class="item-tile glyph-light"><span class="item-glyph">' + itemIcon('flashlight') + '</span><strong>手电筒</strong><small>20 秒电量</small><small>左键 / R</small></article>';
  html += '</div>';
  html += '<div class="inventory-sketch"><div class="inventory-head"><strong>快捷栏与背包</strong><span class="sketch-label">4 + 3×4 格</span></div>';
  html += '<div class="hotbar-sketch"><span data-slot="1"></span><span data-slot="2"></span><span data-slot="3"></span><span data-slot="4"></span></div>';
  html += '<div class="bag-sketch">';
  for (let i = 0; i < 12; i += 1) html += '<span></span>';
  html += '</div></div>';
  html += '<p class="tut-visual-note">按 B 打开 3×4 背包；打开后可用右键菜单或拖拽丢弃。</p>';
  return html;
}

function statHtml(label, value) {
  return '<div class="tut-stat"><span>' + esc(label) + '</span><strong>' + esc(value) + '</strong></div>';
}
function enemyStats(def) {
  const chase = def.chase || {};
  if (getAi(def) === 'sight') {
    const vision = def.vision || {};
    const half = num(vision.halfAngleDeg, 35);
    return [
      ['视野', fmt(vision.rangeM, 0) + ' m / ' + fmt(half * 2, 0) + '°'],
      ['追击速度', fmt(chase.chaseSpeedMps, 2) + ' m/s'],
      ['捕获距离', fmt(chase.captureRangeM, 2) + ' m'],
      ['蓄力前摇', secs(chase.captureWindupS == null ? 0.45 : chase.captureWindupS)],
      ['视野记忆', secs(def.sightMemorySeconds == null ? 2 : def.sightMemorySeconds)],
      ['水泡禁锢', secs(trapSeconds(def), 1)]
    ];
  }
  if (getAi(def) === 'hearing') {
    const hearing = def.hearing || {};
    return [
      ['听觉半径', fmt(hearing.rangeM, 0) + ' m'],
      ['冲刺速度', fmt(chase.chaseSpeedMps, 2) + ' m/s'],
      ['抓捕距离', fmt(chase.captureRangeM, 2) + ' m'],
      ['抓击前摇', secs(chase.captureWindupS == null ? 0.25 : chase.captureWindupS)],
      ['静默脱离', secs(hearing.graceSeconds == null ? 0.5 : hearing.graceSeconds)],
      ['水泡禁锢', secs(trapSeconds(def), 1)]
    ];
  }
  const ghost = def.ghost || {};
  return [
    ['感知半径', fmt(ghost.detectionRangeM, 0) + ' m'],
    ['接触半径', fmt(ghost.contactRadiusM, 2) + ' m'],
    ['索敌速度', fmt(ghost.aggroSpeedMps, 2) + ' m/s'],
    ['攻击激怒', secs(ghost.attackAggroSeconds == null ? 8 : ghost.attackAggroSeconds)],
    ['光照驱散', secs(ghost.lightExposureSeconds == null ? 2 : ghost.lightExposureSeconds)],
    ['重生延迟', secs(ghost.lightRespawnSeconds == null ? 5 : ghost.lightRespawnSeconds)]
  ];
}
function enemyAttackHtml(def) {
  const chase = def.chase || {};
  if (getAi(def) === 'sight') {
    const vision = def.vision || {};
    const half = num(vision.halfAngleDeg, 35);
    return '它先以朝向为轴的 <b>' + fmt(half * 2, 0) + '° / ' + fmt(vision.rangeM, 0) + ' m</b> 扇形视野锁定目标；离开视野后仍保留 <b>' +
      secs(def.sightMemorySeconds == null ? 2 : def.sightMemorySeconds) + '</b> 记忆。追到约 <b>' + fmt(chase.captureRangeM, 2) +
      ' m</b> 处会蓄力 <b>' + secs(chase.captureWindupS == null ? 0.45 : chase.captureWindupS) + '</b>，然后挥击抓捕。没有复活甲的目标会被抓住并失败。';
  }
  if (getAi(def) === 'hearing') {
    const hearing = def.hearing || {};
    return '它没有视觉。半径 <b>' + fmt(hearing.rangeM, 0) + ' m</b> 内听见任何声音后，就会以约 <b>' + fmt(chase.chaseSpeedMps, 2) +
      ' m/s</b> 循路绕过墙体和关闭的门冲来。贴近到约 <b>' + fmt(chase.captureRangeM, 2) + ' m</b> 时，前摇 <b>' +
      secs(chase.captureWindupS == null ? 0.25 : chase.captureWindupS) + '</b> 后抓击；没有复活甲的目标会被抓住并失败。最后一声后静默 <b>' +
      secs(hearing.graceSeconds == null ? 0.5 : hearing.graceSeconds) + '</b> 它才会失去目标。';
  }
  const ghost = def.ghost || {};
  return '它平时并不主动伤人；但当你携带至少一枚余烬核心进入 <b>' + fmt(ghost.detectionRangeM, 0) +
    ' m</b>，或在被攻击后 <b>' + secs(ghost.attackAggroSeconds == null ? 8 : ghost.attackAggroSeconds) + '</b> 内，它会开始索敌。它无视墙体和门，以约 <b>' +
    fmt(ghost.aggroSpeedMps, 2) + ' m/s</b> 缓慢飘近；在 <b>' + fmt(ghost.contactRadiusM, 2) + ' m</b> 内接触后，只会让目标<b>视野收缩、移速减半</b>，不造成生命伤害。';
}
function enemyCopyHtml(def) {
  const ai = getAi(def);
  const aiLabel = ai === 'sight' ? '视觉追猎' : (ai === 'hearing' ? '听觉追猎' : '幽魂感知');
  const chips = '<div class="tut-legend-row"><span class="tut-chip">类型 <b>' + esc(aiLabel) + '</b></span><span class="tut-chip">重量 <b>' +
    esc(def.weightLabel || (String(def.weightLevel || 1) + ' 级')) + '</b></span><span class="tut-chip">水泡禁锢 <b>' + secs(trapSeconds(def), 1) + '</b></span></div>';
  let html = '<p class="tut-enemy-desc">' + esc(def.description || '') + '</p>' + chips;
  html += '<div class="tut-stat-grid">';
  for (const pair of enemyStats(def)) html += statHtml(pair[0], pair[1]);
  html += '</div>';
  html += '<div class="tut-subblock"><h2>攻击行为</h2><p>' + enemyAttackHtml(def) + '</p>';
  const labels = def.animationLabels || {};
  const anims = def.animations || {};
  if (ai === 'ghost') {
    html += '<span class="tut-attack-tag">演示动画：<b>' + esc(labels.chase || '索敌') + ' / ' + esc(anims.chase || 'Loom') + '</b> → <b>' + esc(labels.dispel || '驱散') + ' / ' + esc(anims.dispel || 'Dispel') + '</b></span>';
  } else {
    html += '<span class="tut-attack-tag">演示动作：<b>' + esc(labels.capture || '抓捕') + ' / ' + esc(anims.capture || 'Capture') + '</b></span>';
  }
  html += '</div>';
  html += '<div class="tut-tip"><strong>应对建议</strong><p>' + esc(def.counterplay || '') + '</p>';
  if (def.ghost) html += '<p class="tut-note">它通常被动；被攻击激怒约 ' + secs(def.ghost.attackAggroSeconds == null ? 8 : def.ghost.attackAggroSeconds) + '，之后会失去目标。手电筒照满 ' + secs(def.ghost.lightExposureSeconds == null ? 2 : def.ghost.lightExposureSeconds) + ' 可驱散，' + secs(def.ghost.lightRespawnSeconds == null ? 5 : def.ghost.lightRespawnSeconds) + ' 后随机重生。</p>';
  html += '</div>';
  html += '<p class="tut-note">右侧是行为演示，实际判定、碰撞与动画演出以对局为准。更多能力与弱点可在 <a href="../monsters/" style="color:#ffd8ae;text-decoration:underline">怪物档案</a> 中查看。</p>';
  return html;
}

function buildPlan(def) {
  const id = def.id;
  const chase = def.chase || {};
  if (id === 'robot_sentinel' || getAi(def) === 'sight') {
    const vision = def.vision || {};
    const half = num(vision.halfAngleDeg, 35);
    const range = num(vision.rangeM, 14);
    const memory = num(def.sightMemorySeconds, 2);
    const speed = num(chase.chaseSpeedMps, 3.55);
    const capture = num(chase.captureRangeM, 1.9);
    const windup = num(chase.captureWindupS, 0.45);
    const phases = [
      { id: 'sight', start: 0, end: 0.8, anim: 'idle', title: '发现目标',
        copy: range + ' m / ' + fmt(half * 2, 0) + '° 扇形视野发现目标；墙体和关闭的门会挡住视线。', cone: true },
      { id: 'chase', start: 0.8, end: 2.0, anim: 'chase', move: true, title: '追击',
        copy: '以约 ' + fmt(speed, 2) + ' m/s 追来；离开视野后还有 ' + secs(memory) + ' 记忆。', cone: true },
      { id: 'capture', start: 2.0, end: 2.95, anim: 'capture', oneShot: true, title: '近身抓捕',
        copy: '进入约 ' + fmt(capture, 2) + ' m 后蓄力 ' + secs(windup) + '并挥击；没有复活甲会失败。', cone: true },
      { id: 'counter', start: 2.95, end: 4.4, anim: 'idle', title: '应对',
        copy: '断开视线 ' + secs(memory) + '；或用水泡禁锢约 ' + secs(trapSeconds(def), 1) + '；菲八礼帽可击退它，牛马冲撞可顶飞它（技能冷却 10 秒）；也可依靠隐匿。', cone: true }
    ];
    return { cycle: 4.4, startZ: START_Z, endZ: -0.25, targetZ: TARGET_Z, hitAt: 2.0 + windup, phases: phases };
  }
  if (id === 'ximang' || getAi(def) === 'hearing') {
    const hearing = def.hearing || {};
    const range = num(hearing.rangeM, 80);
    const grace = num(hearing.graceSeconds, 0.5);
    const speed = num(chase.chaseSpeedMps, 8);
    const capture = num(chase.captureRangeM, 1.8);
    const windup = num(chase.captureWindupS, 0.25);
    const phases = [
      { id: 'hear', start: 0, end: 0.9, anim: 'idle', title: '听见声音',
        copy: '没有视觉；约 ' + fmt(range, 0) + ' m 内的脚步、开门与交互声都会被听见，声音不会被墙阻挡。', noise: true },
      { id: 'rush', start: 0.9, end: 1.9, anim: 'chase', move: true, title: '循声奔袭',
        copy: '以约 ' + fmt(speed, 2) + ' m/s 沿寻路绕过墙体和关闭的门冲来。', noise: true },
      { id: 'attack', start: 1.9, end: 3.5, anim: 'capture', oneShot: true, title: '近身抓击',
        copy: '进入约 ' + fmt(capture, 2) + ' m 后前摇 ' + secs(windup) + '抓击；没有复活甲会失败。' },
      { id: 'counter', start: 3.5, end: 5.2, anim: 'idle', title: '应对',
        copy: '停止奔跑与交互，静默 ' + secs(grace) + ' 它就会脱离；水泡禁锢约 ' + secs(trapSeconds(def), 1) + '；礼帽击退与牛马冲撞也能把它送走（冷却 10 秒）。' }
    ];
    return { cycle: 5.2, startZ: START_Z, endZ: -0.25, targetZ: TARGET_Z, hitAt: 1.9 + windup, phases: phases };
  }
  const ghost = def.ghost || {};
  const detection = num(ghost.detectionRangeM, 17.33);
  const aggroSpeed = num(ghost.aggroSpeedMps, 1.7);
  const attackAggro = num(ghost.attackAggroSeconds, 8);
  const contact = num(ghost.contactRadiusM, 1.2);
  const exposure = num(ghost.lightExposureSeconds, 2);
  const respawn = num(ghost.lightRespawnSeconds, 5);
  const phases = [
    { id: 'sense', start: 0, end: 0.9, anim: 'idle', title: '感知核心',
      copy: '携带余烬核心进入 ' + fmt(detection, 0) + ' m 范围，或被攻击后 ' + secs(attackAggro) + ' 内，就会被它锁定。', core: true, detection: true },
    { id: 'loom', start: 0.9, end: 2.5, anim: 'chase', move: true, title: '缓慢飘近',
      copy: '无视墙体和门，以约 ' + fmt(aggroSpeed, 2) + ' m/s 飘来；丢下全部核心可解除核心索敌。', core: true, detection: true },
    { id: 'touch', start: 2.5, end: 3.7, anim: 'chase', title: '接触致盲',
      copy: '进入 ' + fmt(contact, 2) + ' m 接触范围：视野收缩、移速减半；不造成生命伤害。', core: true, detection: true, blind: true },
    { id: 'flash', start: 3.7, end: 5.8, anim: 'dispel', oneShot: true, title: '手电筒驱散',
      copy: '手电筒持续照射约 ' + secs(exposure) + '，它会消散；' + secs(respawn) + ' 后会在别处随机重生。', core: true, beam: true },
    { id: 'respawn', start: 5.8, end: 7.3, title: '随机重生',
      copy: '演示压缩：' + secs(respawn) + ' 后它会随机出现在场上别处。', hideActor: true }
  ];
  return { cycle: 7.3, startZ: START_Z, endZ: -0.2, targetZ: TARGET_Z, hitAt: null, phases: phases };
}

function getOrLoadActor(def) {
  if (state.actors.has(def.id)) return state.actors.get(def.id).promise;
  const rec = { def: def, status: 'loading', actor: null, error: null, promise: null };
  rec.promise = (async function () {
    try {
      const actor = await createActor(def);
      rec.actor = actor;
      rec.status = 'ready';
      return actor;
    } catch (error) {
      rec.status = 'error';
      rec.error = error && error.message ? error.message : String(error);
      throw error;
    }
  })();
  state.actors.set(def.id, rec);
  return rec.promise;
}

function modelUrl(def) {
  return new URL(def.model || 'RobotExpressive.glb', MODEL_BASE).href;
}

async function createActor(def) {
  if (!state.viewer.ready) throw new Error('三维演示尚未初始化');
  const url = modelUrl(def);
  const gltf = await new GLTFLoader().loadAsync(url);
  const ai = getAi(def);
  const ghost = ai === 'ghost';
  const root = new THREE.Group();
  root.name = 'TutorialActor_' + def.id;
  const model = gltf.scene;
  model.name = 'TutorialModel_' + def.id;
  let box = new THREE.Box3().setFromObject(model);
  let height = box.max.y - box.min.y;
  if (!(height > 0.001)) height = 1;
  const scale = num(def.heightM, 1.68) / height;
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
        if (material.map) material.map.anisotropy = Math.min(8, state.viewer.renderer.capabilities.getMaxAnisotropy());
        if (material.emissiveMap) material.emissiveMap.anisotropy = Math.min(8, state.viewer.renderer.capabilities.getMaxAnisotropy());
      }
    }
  });
  root.add(model);
  root.visible = false;
  root.position.set(0, 0, START_Z);
  const actor = {
    def: def, root: root, model: model, gltf: gltf, mixer: new THREE.AnimationMixer(model),
    actions: {}, clips: {}, activeAction: null, activeSlot: null, height: height,
    visionCone: null, detectionRing: null
  };
  const aiAnims = def.animations || {};
  for (const slot of Object.keys(aiAnims)) {
    const wanted = aiAnims[slot];
    const clip = gltf.animations.find(function (item) { return item.name === wanted; }) ||
      gltf.animations.find(function (item) { return item.name.toLowerCase() === String(wanted).toLowerCase(); });
    if (clip) actor.clips[slot] = clip;
  }
  if (ai === 'sight') {
    actor.visionCone = makeVisionCone(def);
    if (actor.visionCone) root.add(actor.visionCone);
  }
  if (ghost) {
    actor.detectionRing = makeDetectionRing();
    root.add(actor.detectionRing);
  }
  state.viewer.scene.add(root);
  return actor;
}

function makeLabelSprite(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(4,7,11,.78)';
  ctx.fillRect(8, 12, 240, 40);
  ctx.strokeStyle = 'rgba(255,181,111,.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 12, 240, 40);
  ctx.font = '700 25px "Microsoft YaHei UI", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffe2c6';
  ctx.fillText(text, 128, 33);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(1.18, 0.3, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function createTargetDummy() {
  const group = new THREE.Group();
  group.name = 'TutorialTarget';
  group.position.set(0, 0, TARGET_Z);
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x14202a, roughness: 0.68, metalness: 0.45 });
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x26343f, roughness: 0.58, metalness: 0.32, emissive: 0x3a1d0d, emissiveIntensity: 0.32 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0x354651, roughness: 0.55, metalness: 0.3, emissive: 0x3a1d0d, emissiveIntensity: 0.22 });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0xffc07a, emissive: 0xff8a37, emissiveIntensity: 1.3, roughness: 0.3, metalness: 0.3 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.52, 0.08, 40), baseMat);
  base.position.y = 0.04;
  base.receiveShadow = true;
  group.add(base);
  const footRing = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.022, 8, 64),
    new THREE.MeshBasicMaterial({ color: 0xffb56f, transparent: true, opacity: 0.62 }));
  footRing.rotation.x = Math.PI / 2;
  footRing.position.y = 0.09;
  group.add(footRing);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.62, 6, 14), bodyMat);
  body.position.y = 0.88;
  body.castShadow = true;
  group.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 20, 16), headMat);
  head.position.y = 1.52;
  head.castShadow = true;
  group.add(head);
  const chest = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), glowMat);
  chest.position.set(0, 1.04, 0.245);
  group.add(chest);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.014, 6, 48),
    new THREE.MeshBasicMaterial({ color: 0xffd09a, transparent: true, opacity: 0.45 }));
  halo.rotation.x = Math.PI / 2;
  halo.position.set(0, 1.66, 0);
  group.add(halo);
  const label = makeLabelSprite('目标');
  label.position.set(0, 1.98, 0);
  group.add(label);
  return group;
}

function makeVisionCone(def) {
  const half = THREE.MathUtils.degToRad(num(def.vision && def.vision.halfAngleDeg, 35));
  const radius = 2.65;
  const segments = 48;
  const positions = [0, 0, 0];
  const arcPoints = [];
  const indices = [];
  for (let i = 0; i <= segments; i += 1) {
    const angle = -half + (2 * half) * (i / segments);
    const px = Math.sin(angle) * radius;
    const pz = Math.cos(angle) * radius;
    positions.push(px, 0, pz);
    arcPoints.push([px, 0, pz]);
  }
  for (let i = 1; i <= segments; i += 1) indices.push(0, i, i + 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshBasicMaterial({ color: 0xff9140, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = 0.035;
  mesh.renderOrder = 2;
  mesh.visible = false;
  const edgePositions = [0, 0, 0, arcPoints[0][0], 0, arcPoints[0][2], 0, 0, 0, arcPoints[segments][0], 0, arcPoints[segments][2]];
  for (let i = 0; i < segments; i += 1) {
    edgePositions.push(arcPoints[i][0], 0, arcPoints[i][2], arcPoints[i + 1][0], 0, arcPoints[i + 1][2]);
  }
  const edgeGeometry = new THREE.BufferGeometry();
  edgeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(edgePositions, 3));
  const edgeLine = new THREE.LineSegments(edgeGeometry, new THREE.LineBasicMaterial({ color: 0xffc68a, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }));
  edgeLine.renderOrder = 3;
  mesh.add(edgeLine);
  return mesh;
}

function makeDetectionRing() {
  const material = new THREE.MeshBasicMaterial({ color: 0x8fdcff, transparent: true, opacity: 0.46, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.RingGeometry(2.54, 2.66, 96), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.035;
  mesh.renderOrder = 2;
  mesh.visible = false;
  return mesh;
}

function makeFlashlightBeam() {
  const material = new THREE.MeshBasicMaterial({ color: 0xffe7c0, transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false, depthTest: false, toneMapped: false });
  const geometry = new THREE.CylinderGeometry(0.62, 0.055, 1, 28, 1, true);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  return mesh;
}

function makeNoiseRings() {
  const group = new THREE.Group();
  group.position.set(0, 0.035, TARGET_Z);
  group.visible = false;
  const rings = [];
  for (let i = 0; i < 3; i += 1) {
    const material = new THREE.MeshBasicMaterial({ color: 0xf0c2d0, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.7, 64), material);
    ring.rotation.x = -Math.PI / 2;
    ring.userData.phase = i / 3;
    group.add(ring);
    rings.push(ring);
  }
  return { group: group, rings: rings };
}

function makeCoreMarker() {
  const group = new THREE.Group();
  group.position.set(0.38, 1.36, TARGET_Z);
  group.visible = false;
  const material = new THREE.MeshStandardMaterial({ color: 0xffc27a, emissive: 0xff8a37, emissiveIntensity: 1.8, roughness: 0.24, metalness: 0.38 });
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), material);
  group.add(crystal);
  const haloMat = new THREE.MeshBasicMaterial({ color: 0xffb56f, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.012, 6, 40), haloMat);
  halo.rotation.x = Math.PI / 2;
  group.add(halo);
  return { group: group, crystal: crystal };
}

function initViewer() {
  if (state.viewer.ready) return;
  if (!els.canvas) throw new Error('缺少 3D 画布');
  const renderer = new THREE.WebGLRenderer({ canvas: els.canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setClearColor(0x000000, 0);
  state.viewer.renderer = renderer;
  const scene = new THREE.Scene();
  scene.background = null;
  scene.fog = new THREE.FogExp2(0x070a0f, 0.035);
  state.viewer.scene = scene;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.68;
  state.viewer.pmrem = pmrem;
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 80);
  camera.position.set(4.1, 3.0, 4.9);
  camera.lookAt(0, 1.0, 0.0);
  state.viewer.camera = camera;
  const hemi = new THREE.HemisphereLight(0x9cbbf0, 0x201712, 0.8);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffe4c0, 2.5);
  key.position.set(3.8, 6.2, 4.5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 20;
  key.shadow.camera.left = -4.5;
  key.shadow.camera.right = 4.5;
  key.shadow.camera.top = 4.5;
  key.shadow.camera.bottom = -4.5;
  key.shadow.bias = -0.0004;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x7cb9ff, 1.45);
  rim.position.set(-4.2, 2.8, -4.4);
  scene.add(rim);
  const ember = new THREE.PointLight(0xff924f, 6, 9, 2);
  ember.position.set(0.4, 0.45, -1.0);
  scene.add(ember);
  state.viewer.emberLight = ember;
  const spirit = new THREE.PointLight(0x7de1ff, 0, 7.5, 2);
  spirit.position.set(-0.6, 1.55, -0.9);
  scene.add(spirit);
  state.viewer.spiritLight = spirit;
  const floor = new THREE.Mesh(
    new THREE.CylinderGeometry(2.95, 3.08, 0.14, 64),
    new THREE.MeshStandardMaterial({ color: 0x121820, roughness: 0.72, metalness: 0.35 })
  );
  floor.position.y = -0.08;
  floor.receiveShadow = true;
  scene.add(floor);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.96, 0.026, 8, 96),
    new THREE.MeshBasicMaterial({ color: 0x8a6a45, transparent: true, opacity: 0.8 }));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -0.005;
  scene.add(ring);
  const inner = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.012, 6, 96),
    new THREE.MeshBasicMaterial({ color: 0x5d6f7f, transparent: true, opacity: 0.22 }));
  inner.rotation.x = Math.PI / 2;
  inner.position.y = 0.005;
  scene.add(inner);
  const target = createTargetDummy();
  target.visible = false;
  scene.add(target);
  state.viewer.target = target;
  const noise = makeNoiseRings();
  scene.add(noise.group);
  const beam = makeFlashlightBeam();
  scene.add(beam);
  const spotlight = new THREE.SpotLight(0xd9f2ff, 0, 7.5, 0.38, 0.55, 1.2);
  spotlight.position.set(0.3, 1.3, TARGET_Z);
  scene.add(spotlight);
  scene.add(spotlight.target);
  const core = makeCoreMarker();
  scene.add(core.group);
  state.viewer.effects = { noiseRings: noise, beam: beam, spotlight: spotlight, coreMarker: core };
  const resize = function () {
    if (!state.viewer.renderer || !state.viewer.camera) return;
    const w = els.demoStage ? els.demoStage.clientWidth : 0;
    const h = els.demoStage ? els.demoStage.clientHeight : 0;
    if (!w || !h) return;
    state.viewer.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    state.viewer.renderer.setSize(w, h, false);
    state.viewer.camera.aspect = w / h;
    state.viewer.camera.updateProjectionMatrix();
  };
  state.viewer.resize = resize;
  resize();
  if ('ResizeObserver' in window) {
    state.viewer.resizeObserver = new ResizeObserver(resize);
    state.viewer.resizeObserver.observe(els.demoStage);
  } else {
    window.addEventListener('resize', resize);
  }
  state.viewer.ready = true;
  state.viewer.lastTime = nowSeconds();
  renderer.setAnimationLoop(animate);
}

function ensureViewer() {
  if (state.viewer.ready) return;
  if (state.viewer.buildError) throw new Error(state.viewer.buildError);
  try { initViewer(); } catch (error) {
    state.viewer.buildError = error && error.message ? error.message : String(error);
    throw error;
  }
}

function hideAllActors() {
  for (const rec of state.actors.values()) {
    if (rec.actor) {
      rec.actor.root.visible = false;
      if (rec.actor.visionCone) rec.actor.visionCone.visible = false;
      if (rec.actor.detectionRing) rec.actor.detectionRing.visible = false;
    }
  }
}
function hideAllDemoEffects() {
  const fx = state.viewer.effects;
  if (!fx) return;
  fx.noiseRings.group.visible = false;
  for (const ring of fx.noiseRings.rings) ring.material.opacity = 0;
  fx.beam.visible = false;
  fx.spotlight.visible = false;
  fx.coreMarker.group.visible = false;
  if (els.demoStage) els.demoStage.classList.remove('is-blinded', 'is-hit');
}
function clearStageEffects() {
  if (els.demoStage) els.demoStage.classList.remove('is-blinded', 'is-hit');
}

function buildStepChips(plan) {
  if (!els.steps) return;
  els.steps.innerHTML = '';
  for (const phase of plan.phases) {
    const chip = document.createElement('span');
    chip.className = 'tut-demo-step-chip';
    chip.dataset.phase = phase.id;
    chip.textContent = phase.title;
    els.steps.appendChild(chip);
  }
}

function beginDemo(def, plan, actor, chapter) {
  if (!state.viewer.ready) return;
  hideAllActors();
  hideAllDemoEffects();
  for (const rec of state.actors.values()) {
    if (rec.actor && rec.actor !== actor) rec.actor.root.visible = false;
  }
  actor.root.visible = true;
  actor.root.position.set(0, 0, plan.startZ);
  actor.activeSlot = null;
  if (actor.visionCone) actor.visionCone.visible = false;
  if (actor.detectionRing) actor.detectionRing.visible = false;
  state.viewer.target.visible = true;
  state.viewer.effects.spotlight.visible = false;
  if (state.viewer.spiritLight) state.viewer.spiritLight.intensity = getAi(def) === 'ghost' ? 5.5 : 0.35;
  state.demo = {
    chapterId: chapter.id, def: def, plan: plan, actor: actor,
    startedAt: nowSeconds(), phaseIndex: -1, elapsed: 0, phase: null, hitActive: false
  };
  if (els.loading) els.loading.hidden = true;
  if (els.error) els.error.hidden = true;
  if (els.badge) els.badge.textContent = 'ATTACK DEMO · ' + (def.name || '');
  if (els.corner) els.corner.textContent = '3D LIVE GLB';
  buildStepChips(plan);
  if (state.viewer.resize) state.viewer.resize();
  clearStageEffects();
  applyDemoPhase(state.demo, 0, true);
  if (state.viewer.renderer) state.viewer.renderer.render(state.viewer.scene, state.viewer.camera);
}

function playSlot(actor, slot, oneShot) {
  const clip = actor.clips[slot];
  if (!clip) return false;
  let action = actor.actions[slot];
  if (!action) {
    action = actor.mixer.clipAction(clip);
    actor.actions[slot] = action;
  }
  action.reset();
  action.enabled = true;
  action.setEffectiveTimeScale(1);
  action.setEffectiveWeight(1);
  if (oneShot) {
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
  } else {
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = false;
  }
  action.fadeIn(0.15).play();
  if (actor.activeAction && actor.activeAction !== action) actor.activeAction.fadeOut(0.15);
  actor.activeAction = action;
  actor.activeSlot = slot;
  return true;
}

function applyDemoPhase(demo, index, forceAnimation) {
  const phase = demo.plan.phases[index];
  if (!phase) return;
  demo.phase = phase;
  demo.phaseIndex = index;
  const actor = demo.actor;
  actor.root.visible = !phase.hideActor;
  if (actor.visionCone) actor.visionCone.visible = !!phase.cone;
  if (actor.detectionRing) actor.detectionRing.visible = !!phase.detection;
  const fx = state.viewer.effects;
  if (fx) {
    fx.noiseRings.group.visible = !!phase.noise;
    fx.coreMarker.group.visible = !!phase.core;
    fx.beam.visible = !!phase.beam;
    fx.spotlight.visible = !!phase.beam;
  }
  if (els.demoStage) els.demoStage.classList.toggle('is-blinded', !!phase.blind);
  if (phase.anim) {
    if (forceAnimation || actor.activeSlot !== phase.anim) playSlot(actor, phase.anim, !!phase.oneShot);
  }
  if (els.stepLabel) els.stepLabel.textContent = '演示步骤 ' + pad2(index + 1) + ' / ' + pad2(demo.plan.phases.length) + ' · 自动循环';
  if (els.phaseTitle) els.phaseTitle.textContent = phase.title;
  if (els.phaseCopy) els.phaseCopy.textContent = phase.copy;
  if (els.steps) {
    const chips = els.steps.querySelectorAll('.tut-demo-step-chip');
    chips.forEach(function (chip, chipIndex) {
      chip.classList.toggle('is-active', chipIndex === index);
      chip.classList.toggle('is-done', chipIndex < index);
    });
  }
}

function updateDemoEffects(demo, nowSession) {
  const actor = demo.actor;
  const phase = demo.phase;
  const fx = state.viewer.effects;
  if (!phase || !fx) return;
  if (actor.visionCone && actor.visionCone.visible) {
    actor.visionCone.material.opacity = 0.33 + 0.06 * Math.sin(nowSession * 3.2) + (phase.id === 'sight' ? 0.05 : 0);
  }
  if (actor.detectionRing && actor.detectionRing.visible) {
    actor.detectionRing.material.opacity = 0.38 + 0.1 * Math.sin(nowSession * 2.4);
  }
  if (fx.noiseRings.group.visible) {
    for (const ring of fx.noiseRings.rings) {
      const progress = (nowSession * 0.55 + ring.userData.phase) % 1;
      const scale = 0.28 + progress * 3.2;
      ring.scale.setScalar(scale);
      ring.material.opacity = (1 - progress) * (1 - progress) * 0.8;
    }
  }
  if (fx.beam.visible) {
    const from = new THREE.Vector3(0.34, 1.25, TARGET_Z);
    const to = new THREE.Vector3(0, 1.15, actor.root.position.z - 0.05);
    const dir = new THREE.Vector3().subVectors(to, from);
    const length = dir.length();
    if (length > 0.01) {
      fx.beam.position.copy(from).addScaledVector(dir, 0.5);
      fx.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      fx.beam.scale.set(1, length, 1);
      fx.beam.material.opacity = 0.32 + 0.06 * Math.sin(nowSession * 12);
      if (fx.spotlight) {
        fx.spotlight.position.copy(from);
        fx.spotlight.target.position.copy(to);
        fx.spotlight.intensity = 30 + 4 * Math.sin(nowSession * 12);
      }
    }
  }
  if (fx.coreMarker.group.visible) {
    fx.coreMarker.group.rotation.y += 0.015;
    fx.coreMarker.group.position.y = 1.36 + Math.sin(nowSession * 2.2) * 0.045;
    fx.coreMarker.crystal.rotation.x = nowSession * 0.5;
  }
}

function findPhaseIndex(plan, elapsed) {
  for (let i = 0; i < plan.phases.length; i += 1) {
    if (elapsed >= plan.phases[i].start && elapsed < plan.phases[i].end) return i;
  }
  return plan.phases.length - 1;
}
function updateDemoActorPosition(demo, elapsed) {
  const actor = demo.actor;
  const plan = demo.plan;
  let z = plan.startZ;
  let movingPhase = null;
  for (const phase of plan.phases) {
    if (phase.move) { movingPhase = phase; break; }
  }
  if (movingPhase) {
    if (elapsed >= movingPhase.start && elapsed < movingPhase.end) {
      const t = (elapsed - movingPhase.start) / Math.max(0.001, movingPhase.end - movingPhase.start);
      z = lerp(plan.startZ, plan.endZ, t);
    } else if (elapsed >= movingPhase.end) {
      z = plan.endZ;
    }
  } else {
    z = plan.endZ;
  }
  actor.root.position.z = z;
  actor.root.position.x = 0;
}

function animate(nowMs) {
  if (!state.viewer.ready) return;
  const demo = state.demo;
  if (!demo || !demo.actor) {
    state.viewer.lastTime = nowSeconds();
    return;
  }
  const now = (typeof nowMs === 'number' ? nowMs : performance.now()) / 1000;
  const dt = clamp(now - (state.viewer.lastTime || now), 0.001, 0.05);
  state.viewer.lastTime = now;
  const cycle = demo.plan.cycle;
  let elapsed = (now - demo.startedAt) % cycle;
  if (elapsed < 0) elapsed += cycle;
  demo.elapsed = elapsed;
  const index = findPhaseIndex(demo.plan, elapsed);
  if (index !== demo.phaseIndex) applyDemoPhase(demo, index, false);
  updateDemoActorPosition(demo, elapsed);
  if (demo.actor.mixer) demo.actor.mixer.update(dt);
  updateDemoEffects(demo, now);
  if (demo.plan.hitAt != null) {
    const hitWindow = elapsed >= demo.plan.hitAt && elapsed < demo.plan.hitAt + 0.34;
    if (hitWindow !== demo.hitActive) {
      demo.hitActive = hitWindow;
      if (els.demoStage) els.demoStage.classList.toggle('is-hit', hitWindow);
    }
  } else if (demo.hitActive) {
    demo.hitActive = false;
    if (els.demoStage) els.demoStage.classList.remove('is-hit');
  }
  if (state.viewer.renderer) state.viewer.renderer.render(state.viewer.scene, state.viewer.camera);
}

function getEffectInfo(demo) {
  if (!demo) return null;
  return {
    cone: demo.actor.visionCone ? { visible: demo.actor.visionCone.visible, opacity: Number(demo.actor.visionCone.material.opacity.toFixed(3)) } : null,
    detectionRing: demo.actor.detectionRing ? { visible: demo.actor.detectionRing.visible, opacity: Number(demo.actor.detectionRing.material.opacity.toFixed(3)) } : null,
    noise: state.viewer.effects ? { visible: state.viewer.effects.noiseRings.group.visible, opacities: state.viewer.effects.noiseRings.rings.map(function (ring) { return Number(ring.material.opacity.toFixed(3)); }) } : null,
    beam: state.viewer.effects ? { visible: state.viewer.effects.beam.visible, opacity: Number(state.viewer.effects.beam.material.opacity.toFixed(3)) } : null,
    spotlight: state.viewer.effects ? { visible: state.viewer.effects.spotlight.visible, intensity: Number(state.viewer.effects.spotlight.intensity.toFixed(2)) } : null,
    core: state.viewer.effects ? { visible: state.viewer.effects.coreMarker.group.visible } : null
  };
}

function getInfo() {
  const demo = state.demo;
  const actor = demo ? demo.actor : null;
  return {
    initialized: state.initialized,
    dataReady: state.dataReady,
    dataError: state.dataError,
    chapterId: state.currentId,
    chapterIndex: state.currentId ? chapterIndex(state.currentId) : -1,
    totalChapters: CHAPTERS.length,
    viewed: Array.from(state.seen),
    viewedCount: CHAPTERS.filter(function (chapter) { return state.seen.has(chapter.id); }).length,
    viewerReady: state.viewer.ready,
    viewerError: state.viewer.buildError,
    loading: !!(els.loading && !els.loading.hidden),
    error: els.error && !els.error.hidden ? els.error.textContent : null,
    enemy: demo ? {
      typeId: demo.def.id,
      name: demo.def.name,
      model: demo.def.model,
      clipNames: Object.keys(demo.actor.clips),
      allClips: demo.actor.gltf.animations.map(function (clip) { return clip.name; }),
      activeSlot: demo.actor.activeSlot,
      activeClip: demo.actor.activeAction && demo.actor.activeAction.getClip ? demo.actor.activeAction.getClip().name : null,
      phaseId: demo.phase ? demo.phase.id : null,
      phaseTitle: demo.phase ? demo.phase.title : null,
      phaseIndex: demo.phaseIndex,
      cycle: demo.plan.cycle,
      elapsed: Number(demo.elapsed.toFixed(3)),
      actorVisible: demo.actor.root.visible,
      actorZ: Number(demo.actor.root.position.z.toFixed(3)),
      hit: !!demo.hitActive,
      blind: !!(els.demoStage && els.demoStage.classList.contains('is-blinded')),
      effects: getEffectInfo(demo)
    } : null,
    effects: state.demo ? getEffectInfo(state.demo) : null,
    actors: Array.from(state.actors.entries()).map(function (pair) {
      return { typeId: pair[0], status: pair[1].status, error: pair[1].error };
    }),
    stepCount: els.steps ? els.steps.querySelectorAll('.tut-demo-step-chip').length : 0
  };
}

async function init() {
  cacheEls();
  state.seen = readSeen();
  if (!state.data) {
    try {
      const response = await fetch(DATA_URL);
      if (!response.ok) throw new Error('HTTP ' + response.status);
      state.data = await response.json();
      state.types = state.data.types || {};
      state.dataReady = true;
    } catch (error) {
      state.dataError = error && error.message ? error.message : String(error);
      try { console.error('[ashen tutorial] monster data failed', error); } catch (consoleError) { /* noop */ }
    }
  }
  buildMenu();
  bindUiEvents();
  state.initialized = true;
  updateProgress();
  setChapter(initialChapterId(), { initial: true, force: true });
}

window.AshenTutorial = {
  getInfo: getInfo,
  goTo: function (id) { setChapter(id, { scroll: true, force: true }); return getInfo(); }
};

init().catch(function (error) {
  try { console.error('[ashen tutorial] init failed', error); } catch (consoleError) { /* noop */ }
  if (els.copy) els.copy.innerHTML = '<p class="tut-warn">教程关载入失败。请刷新页面后重试。</p>';
});
