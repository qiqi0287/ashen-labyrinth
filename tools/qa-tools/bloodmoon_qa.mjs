// Main-menu key-art QA: image freshness, no layout overflow, menu clickability (Edge CDP).
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROJECT = 'D:/软件工程设计/3D-Game-TermProject';
const OUT = path.join(PROJECT, 'docs', 'game');
const PORT = 9386;
const BASE = process.env.ASHEN_BASE_URL || 'http://127.0.0.1:8123';
const START_URL = BASE + '/game/';
const PROFILE = path.join(process.env.TEMP || 'C:/Users/qiqi/AppData/Local/Temp', 'ashen-bloodmoon-qa-' + Date.now());
const VIEWPORTS = [
  { name: 'desktop_1920x1080', width: 1920, height: 1080 },
  { name: 'laptop_1366x768', width: 1366, height: 768 },
  { name: 'mobile_390x844', width: 390, height: 844 },
];

class MiniWS {
  constructor(url) {
    this.url = new URL(url); this.nextId = 1; this.pending = new Map(); this.buffer = Buffer.alloc(0);
    this.fragments = []; this.handshake = false; this.events = [];
  }
  connect() {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      const socket = net.connect(Number(this.url.port), this.url.hostname);
      this.socket = socket; socket.setNoDelay(true);
      socket.on('connect', () => socket.write('GET ' + this.url.pathname + (this.url.search || '') + ' HTTP/1.1\r\nHost: ' + this.url.host + '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ' + key + '\r\nSec-WebSocket-Version: 13\r\n\r\n'));
      socket.on('data', (chunk) => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        if (!this.handshake) {
          const end = this.buffer.indexOf('\r\n\r\n');
          if (end < 0) return;
          const headers = this.buffer.subarray(0, end).toString('latin1');
          this.buffer = this.buffer.subarray(end + 4);
          if (!/^HTTP\/1\.1 101/i.test(headers)) return reject(new Error('WebSocket handshake failed: ' + headers));
          this.handshake = true; resolve();
        }
        this.drain();
      });
      socket.on('error', (e) => reject(e));
      socket.on('close', () => { for (const { reject } of this.pending.values()) reject(new Error('WebSocket closed')); this.pending.clear(); });
    });
  }
  drain() {
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0], b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0; const opcode = b0 & 0x0f; const masked = (b1 & 0x80) !== 0;
      let length = b1 & 0x7f; let offset = 2;
      if (length === 126) { if (this.buffer.length < 4) return; length = this.buffer.readUInt16BE(2); offset = 4; }
      else if (length === 127) { if (this.buffer.length < 10) return; const hi = this.buffer.readUInt32BE(2), lo = this.buffer.readUInt32BE(6); length = hi * 4294967296 + lo; offset = 10; }
      let maskKey = null; if (masked) { if (this.buffer.length < offset + 4) return; maskKey = this.buffer.subarray(offset, offset + 4); offset += 4; }
      if (this.buffer.length < offset + length) return;
      let payload = Buffer.from(this.buffer.subarray(offset, offset + length));
      if (masked) for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i % 4];
      this.buffer = this.buffer.subarray(offset + length);
      if (opcode === 0x01) { this.fragments.push(payload); if (fin) { const text = Buffer.concat(this.fragments).toString('utf8'); this.fragments = []; this.handleText(text); } }
      else if (opcode === 0x00) { this.fragments.push(payload); if (fin) { const text = Buffer.concat(this.fragments).toString('utf8'); this.fragments = []; this.handleText(text); } }
      else if (opcode === 0x08) this.socket.end();
      else if (opcode === 0x09) this.writeFrame(0x0a, payload);
    }
  }
  handleText(text) {
    let message; try { message = JSON.parse(text); } catch { return; }
    if (message.id && this.pending.has(message.id)) {
      const { resolve, reject } = this.pending.get(message.id); this.pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message + ' ' + JSON.stringify(message.error.data || ''))); else resolve(message.result);
    } else if (message.method) this.events.push(message);
  }
  frameHeader(opcode, length) {
    if (length < 126) return Buffer.from([0x80 | opcode, 0x80 | length]);
    if (length < 65536) { const b = Buffer.alloc(4); b[0] = 0x80 | opcode; b[1] = 0x80 | 126; b.writeUInt16BE(length, 2); return b; }
    const b = Buffer.alloc(10); b[0] = 0x80 | opcode; b[1] = 0x80 | 127; b.writeUInt32BE(0, 2); b.writeUInt32BE(length, 6); return b;
  }
  writeFrame(opcode, payload) {
    const mask = crypto.randomBytes(4); const masked = Buffer.alloc(payload.length);
    for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
    this.socket.write(Buffer.concat([this.frameHeader(opcode, payload.length), mask, masked]));
  }
  send(method, params = {}) {
    const id = this.nextId++; const text = JSON.stringify({ id, method, params });
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject }); this.writeFrame(0x01, Buffer.from(text, 'utf8'));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('CDP timeout for ' + method)); } }, 120000);
    });
  }
  close() { try { this.socket.end(); this.socket.destroy(); } catch {} }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let child = null; let ws = null;
const checks = [];
const consoleBad = [];
function check(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail: detail === undefined ? null : detail });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : ' :: ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))));
}
async function getTargets() { return (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); }
async function evaluate(expression) {
  const result = await ws.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error('JS exception: ' + (result.exceptionDetails.text || JSON.stringify(result.exceptionDetails)));
  return result.result ? result.result.value : undefined;
}
async function waitFor(expression, label, timeout = 120000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await evaluate(expression)) return; } catch {}
    await sleep(300);
  }
  throw new Error('Timeout waiting for ' + label);
}
async function screenshot(file) {
  const shot = await ws.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  await writeFile(file, Buffer.from(shot.data, 'base64'));
  console.log('SHOT', file, shot.data.length);
}

const BASE_GAME_URL = BASE + '/game/play/?qa';
const EVENT_GAME_URL = BASE + '/game/play/?qa&bloodmoon=1&monsters=1';

function eventInfo() { return window.__ashen.getBloodMoonInfo(); }
function gameStats() { return window.__ashen.getStats(); }
function inventoryInfo() { return window.__ashen.getInventory(); }
function monsterDebug() { return window.__ashen.getMonsterInfo(); }
function audioDebug() { return window.__ashen.getAudioInfo(); }
function lootDebug() { return window.__ashen.getLootData(); }
function hudState() {
  const b = document.getElementById('bloodmoon-banner');
  const h = document.getElementById('bloodmoon-hint');
  return { bannerFound: !!b, hidden: b ? b.hidden : null, hint: h ? h.textContent : '' };
}
function skyTextures() {
  const s = window.__ashen.getBloodMoonInfo();
  return s ? s.skyTextures : null;
}
function coreSnapshot() {
  const a = window.__ashen;
  const inv = a.getInventory();
  const hot = inv.hotbar.filter((slot) => slot && slot.id === 'ember_core');
  const bag = inv.bag.filter((slot) => slot && slot.id === 'ember_core');
  const drops = a.getDrops ? a.getDrops() : [];
  return {
    counts: inv.counts,
    hotbarCoreSlots: hot,
    bagCoreSlots: bag,
    hotbarOccupied: inv.hotbar.filter(Boolean).length,
    bagUsed: inv.bagUsed,
    drops: drops.length,
    dropDetails: drops,
    shards: window.__ashen.getStats().shards,
    bloodmoon: window.__ashen.getBloodMoonInfo(),
  };
}

async function evalFn(fn) {
  return evaluate('(' + fn.toString() + ')()');
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const assetSizes = {};
  for (const name of ['blood_face.webp', 'blood_moon.png']) assetSizes['sky/' + name] = (await stat(path.join(PROJECT, 'game', 'assets', 'sky', name))).size;
  assetSizes['audio/blood_moon_bgm.mp3'] = (await stat(path.join(PROJECT, 'game', 'assets', 'audio', 'blood_moon_bgm.mp3'))).size;
  console.log('ASSETS', JSON.stringify(assetSizes));
  const nightSource = await readFile(path.join(PROJECT, 'game', 'play', 'nightSky.js'), 'utf8');
  const normalMoonIndex = nightSource.indexOf('float moonRadius = 0.048;');
  const bloodMoonIndex = nightSource.indexOf('if (uBloodMoonOpacity > 0.001)');
  const cloudIndex = nightSource.indexOf('// Layered clouds: planar ray intersections at several virtual heights.');
  check('sky: blood moon is in the same moon layer before the cloud layers', normalMoonIndex > 0 && bloodMoonIndex > normalMoonIndex && bloodMoonIndex < cloudIndex, { normalMoonIndex, bloodMoonIndex, cloudIndex });
  child = spawn(EDGE, [
    '--headless=new', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--enable-webgl', '--ignore-gpu-blocklist', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--window-size=1600,900',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, 'about:blank',
  ], { stdio: 'ignore', windowsHide: true });
  let target = null;
  for (let i = 0; i < 100; i++) { try { target = (await getTargets()).find((t) => t.type === 'page'); if (target) break; } catch {} await sleep(300); }
  if (!target) throw new Error('Edge target not found');
  ws = new MiniWS(target.webSocketDebuggerUrl); await ws.connect();
  await ws.send('Runtime.enable'); await ws.send('Page.enable'); await ws.send('Log.enable');
  await ws.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

  // ---------------------------------------------------------------------------------------------
  // Page A: base rules, timer trigger (no cores collected).
  // ---------------------------------------------------------------------------------------------
  await ws.send('Page.navigate', { url: BASE_GAME_URL });
  await waitFor("window.__ashenReady === true && !!window.__ashen.getBloodMoonInfo", 'A ready', 180000);
  const baseEvent = await evaluate('window.__ashen.getBloodMoonInfo()');
  const baseLoot = await evalFn(lootDebug);
  const baseHud = await evalFn(hudState);
  check('base: event does not start at 10:00', baseEvent.started === false && baseEvent.ranges.robotVisionM === 14 && baseEvent.ranges.ximangHearingM === 80 && Math.abs(baseEvent.ranges.xiyiDetectionM - 17.33) < 0.02, baseEvent);
  const slots = (baseLoot.tables.chest_default && baseLoot.tables.chest_default.slots) || [];
  const active = slots.filter((s) => s && s.item);
  check('base: chest weights are one third each', active.length === 3 && active.every((s) => s.chance === 1) && baseLoot.chanceUnit === 'weight' && baseLoot.rollMode === 'weighted_pick', active);
  check('base: event HUD banner starts hidden', baseHud.bannerFound && baseHud.hidden === true, baseHud);
  await evaluate('window.__ashen.advanceSimulation(180)');
  await evaluate('window.__ashen.advanceSimulation(180)');
  await evaluate('window.__ashen.advanceSimulation(118)');
  const nearTimer = await evaluate('window.__ashen.getBloodMoonInfo()');
  check('timer: event does not fire before the last two minutes', nearTimer.started === false, { elapsed: (await evaluate('window.__ashen.getStats().timeLeft')) });
  await evaluate('window.__ashen.advanceSimulation(3)');
  const timerEvent = await evaluate('window.__ashen.getBloodMoonInfo()');
  check('timer: event fires when two minutes remain', timerEvent.started === true && timerEvent.reason === 'timer', { reason: timerEvent.reason, elapsed: timerEvent.elapsed });
  const timerHud = await evalFn(hudState);
  check('timer: event banner becomes visible', timerHud.bannerFound && timerHud.hidden === false && timerHud.hint.includes('Z'), timerHud);
  await screenshot(path.join(OUT, 'bloodmoon_qa_timer_trigger.png'));

  // ---------------------------------------------------------------------------------------------
  // Page B: stackable cores, single drop and all-cores trigger.
  // ---------------------------------------------------------------------------------------------
  await ws.send('Page.navigate', { url: BASE_GAME_URL });
  await waitFor("window.__ashenReady === true && !!window.__ashen.getBloodMoonInfo", 'B ready', 180000);
  await evaluate('window.__ashen.collectShard(0)');
  await evaluate('window.__ashen.collectShard(1)');
  const stack2 = await evalFn(coreSnapshot);
  check('cores: two collected cores occupy one stack', (stack2.counts.ember_core || 0) === 2 && stack2.hotbarCoreSlots.length + stack2.bagCoreSlots.length === 1 && stack2.bloodmoon.started === false, stack2);
  await evaluate('window.__ashen.collectShard(2)');
  await sleep(250);
  const stack3 = await evalFn(coreSnapshot);
  check('cores: three collected cores stack in one slot and trigger the blood moon', (stack3.counts.ember_core || 0) === 3 && stack3.hotbarCoreSlots.length + stack3.bagCoreSlots.length === 1 && stack3.bloodmoon.started === true && stack3.bloodmoon.reason === 'cores', stack3);
  const dropIndex = stack3.hotbarCoreSlots.length ? (await evaluate('window.__ashen.getInventory().hotbar.findIndex((s) => s && s.id === "ember_core")')) : -1;
  if (dropIndex >= 0) await evaluate('window.__ashen.dropItemFromSlot("hotbar", ' + dropIndex + ', 3)');
  else await evaluate('window.__ashen.dropItemFromSlot("bag", ' + (await evaluate('window.__ashen.getInventory().bag.findIndex((s) => s && s.id === "ember_core")')) + ', 3)');
  const dropped = await evalFn(coreSnapshot);
  check('cores: dropping a stack restores exactly one core to the world', (dropped.counts.ember_core || 0) === 2 && dropped.shards === 2 && dropped.drops === 0, dropped);
  await screenshot(path.join(OUT, 'bloodmoon_qa_cores.png'));

  // ---------------------------------------------------------------------------------------------
  // Page C: forced event visual/monster/audio state.
  // ---------------------------------------------------------------------------------------------
  await ws.send('Page.navigate', { url: EVENT_GAME_URL });
  await waitFor("window.__ashenReady === true && !!window.__ashen.getBloodMoonInfo().started", 'C ready', 180000);
  await waitFor("window.__ashen.getAudioInfo().ready === true || window.__ashen.getAudioInfo().failed === true", 'C audio', 30000).catch(() => {});
  await sleep(600);
  const eventInfo0 = await evalFn(eventInfo);
  const eventHud = await evalFn(hudState);
  const skyTex = await evalFn(skyTextures);
  const monsterInfo = await evalFn(monsterDebug);
  const audioInfo = await evalFn(audioDebug);
  check('event: forced event starts from all-cores/QA path', eventInfo0.started && eventInfo0.active, { reason: eventInfo0.reason, progress: eventInfo0.progress });
  check('event: sky face and blood moon textures are loaded', !!skyTex && skyTex.face === true && skyTex.bloodMoon === true && skyTex.cloud === true && skyTex.moon === true, skyTex);
  check('event: blood-moon BGM replaces chase/ambient', audioInfo.loadedTracks.includes('bloodMoon') && audioInfo.bloodMoonRequested === true && audioInfo.bloodMoonPlaying === true && audioInfo.musicPlaying === false && eventInfo0.audio.ambientSuppressed === true, { ready: audioInfo.ready, failed: audioInfo.failed, requested: audioInfo.bloodMoonRequested, playing: audioInfo.bloodMoonPlaying, loaded: audioInfo.loadedTracks, ambientSuppressed: eventInfo0.audio.ambientSuppressed });
  const mon = (monsterInfo && monsterInfo.monsters) || [];
  const robot = mon.find((m) => m.ai === 'sight');
  const ximang = mon.find((m) => m.ai === 'hearing');
  const xiyi = mon.find((m) => m.ai === 'ghost');
  check('event: all monsters receive larger senses', !!robot && robot.visionRangeM === 28 && !!ximang && ximang.hearingRangeM === 140 && !!xiyi && xiyi.detectionRangeM === 26, { robot: robot && robot.visionRangeM, ximang: ximang && ximang.hearingRangeM, xiyi: xiyi && xiyi.detectionRangeM });
  check('event: monster movement speed is slightly increased', !!eventInfo0.buffSummary && eventInfo0.buffSummary.robotChaseSpeedMps > 3.55 && eventInfo0.buffSummary.ximangChaseSpeedMps > 8 && eventInfo0.buffSummary.xiyiAggroSpeedMps > 1.7, eventInfo0.buffSummary);
  check('event: banner is visible and gives the sky-view hint', eventHud.bannerFound && eventHud.hidden === false && eventHud.hint.includes('Z'), eventHud);
  await evaluate('window.__ashen.setMonstersEnabled(false)');
  await evaluate('window.__ashen.setBloodMoonTime(0)');
  const stage0 = await evalFn(eventInfo);
  check('sky: white moon starts at current moon and event begins uncolored', stage0.progress.blood < 0.01 && stage0.progress.bloodMoonOpacity < 0.01 && stage0.progress.whiteMoonOpacity > 0.99 && stage0.whiteMoonDir && stage0.bloodMoonDir, stage0.progress);
  await evaluate('window.__ashen.setBloodMoonTime(12)');
  const stage12 = await evalFn(eventInfo);
  check('sky: white moon descends while blood moon rises', stage12.whiteMoonDir.y < stage0.whiteMoonDir.y && stage12.bloodMoonDir.y > stage0.bloodMoonDir.y && stage12.progress.blood > 0.7, { white0: stage0.whiteMoonDir.y, white12: stage12.whiteMoonDir.y, blood0: stage0.bloodMoonDir.y, blood12: stage12.bloodMoonDir.y, progress: stage12.progress });
  await evaluate('window.__ashen.setBloodMoonTime(16)');
  const stage16 = await evalFn(eventInfo);
  check('sky: blood moon is at the top before the face reveal', stage16.progress.bloodMoonOpacity === 1 && stage16.progress.bloodFlow === 1 && stage16.progress.faceReveal === 0 && stage16.progress.cloudReveal === 0 && stage16.whiteMoonDir.y < 0.01, { progress: stage16.progress, whiteY: stage16.whiteMoonDir.y, bloodY: stage16.bloodMoonDir.y });
  await evaluate('window.__ashen.setBloodMoonTime(20)');
  const stage20 = await evalFn(eventInfo);
  check('sky: clouds begin to part and the face starts to emerge', stage20.progress.cloudReveal > 0 && stage20.progress.faceReveal > 0 && stage20.progress.faceReveal <= 1, stage20.progress);
  await evaluate('window.__ashen.setBloodMoonTime(28)');
  const stage28 = await evalFn(eventInfo);
  check('sky: face is fully revealed after the moon reaches the top', stage28.progress.faceReveal === 1 && stage28.progress.cloudReveal === 1 && stage28.bloodMoonRadius > 0.129 && stage28.faceDir && stage28.bloodMoonDir, stage28);
  await evaluate('window.__ashen.setView("third")');
  const hintThird = await evalFn(hudState);
  await evaluate('window.__ashen.setView("first")');
  const hintFirst = await evalFn(hudState);
  check('event: HUD hint follows first/third-person mode', hintThird.hint.includes('Z') && hintFirst.hint.includes('抬头'), { third: hintThird.hint, first: hintFirst.hint });
  await evaluate('window.__ashen.setView("first")');

  // Visual captures at meaningful phases.
  await evaluate('window.__ashen.setBloodMoonTime(5)');
  await evaluate('window.__ashen.aimAtSkyTarget("whiteMoon")');
  await sleep(250);
  await screenshot(path.join(OUT, 'bloodmoon_qa_stage_white_moon.png'));
  await evaluate('window.__ashen.setBloodMoonTime(8)');
  await evaluate('window.__ashen.aimAtSkyTarget("bloodMoon")');
  await sleep(250);
  await screenshot(path.join(OUT, 'bloodmoon_qa_stage_blood_moon.png'));
  await evaluate('window.__ashen.setBloodMoonTime(16.6)');
  await evaluate('window.__ashen.aimAtSkyTarget("face")');
  await sleep(250);
  await screenshot(path.join(OUT, 'bloodmoon_qa_stage_cloud_cover.png'));
  await evaluate('window.__ashen.setBloodMoonTime(21)');
  await evaluate('window.__ashen.aimAtSkyTarget("face")');
  await sleep(250);
  await screenshot(path.join(OUT, 'bloodmoon_qa_stage_reveal_mid.png'));
  await evaluate('window.__ashen.setBloodMoonTime(28)');
  await evaluate('window.__ashen.aimAtSkyTarget("face")');
  await sleep(250);
  await screenshot(path.join(OUT, 'bloodmoon_qa_stage_face.png'));

  for (const event of ws.events) {
    if (event.method === 'Runtime.exceptionThrown') consoleBad.push('exception: ' + (event.params.exceptionDetails.text || ''));
    if (event.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(event.params.type)) consoleBad.push('console.' + event.params.type + ': ' + event.params.args.map((a) => a.value || a.description || '').join(' '));
  }
  check('no page exceptions or console errors', consoleBad.length === 0, consoleBad);
  const failed = checks.filter((c) => !c.ok);
  console.log('BLOODMOON_QA', failed.length ? 'FAIL' : 'PASS', (checks.length - failed.length) + '/' + checks.length);
  const report = {
    checkedAt: new Date().toISOString(),
    baseUrl: BASE,
    summary: { total: checks.length, failed: failed.length, passed: checks.length - failed.length },
    assets: assetSizes,
    checks,
    consoleMessages: consoleBad,
  };
  await writeFile(path.join(OUT, 'bloodmoon_qa_report.json'), JSON.stringify(report, null, 2), 'utf8');
  if (failed.length) process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error('QA_ERROR', error && error.stack || error);
  process.exitCode = 1;
} finally {
  try { if (ws) ws.close(); } catch {}
  try { if (child) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch {}
  await sleep(400);
  try { await rm(PROFILE, { recursive: true, force: true }); } catch {}
}
process.exit(process.exitCode || 0);
