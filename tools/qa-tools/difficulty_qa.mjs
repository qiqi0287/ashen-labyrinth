// Main-menu key-art QA: image freshness, no layout overflow, menu clickability (Edge CDP).
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROJECT = 'D:/软件工程设计/3D-Game-TermProject';
const OUT = path.join(PROJECT, 'docs', 'game');
const PORT = 9389;
const BASE = process.env.ASHEN_BASE_URL || 'http://127.0.0.1:8123';
const START_URL = BASE + '/game/';
const PROFILE = path.join(process.env.TEMP || 'C:/Users/qiqi/AppData/Local/Temp', 'ashen-difficulty-qa-' + Date.now());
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

const GAME_QA_URL = BASE + '/game/play/?qa';
const GAME_QA_HARD_URL = BASE + '/game/play/?qa&difficulty=hard';
const MODAL_URL = START_URL + '?choose=1';
function startModalState() {
  const modal = document.getElementById('difficulty-modal');
  const options = modal ? Array.from(modal.querySelectorAll('[data-difficulty]')).map((b) => ({ id: b.dataset.difficulty, text: b.textContent.replace(/\s+/g, ' ').trim() })) : [];
  return { hidden: modal ? modal.hidden : null, options };
}
function gameInfo() {
  const A = window.__ashen;
  const stats = A.getStats();
  const sky = A.getSkyInfo();
  const badge = document.getElementById('difficulty-badge');
  const timer = document.getElementById('timer');
  return {
    difficulty: A.getDifficultyInfo(),
    timeLeft: stats.timeLeft,
    timer: timer ? timer.textContent : '',
    badge: badge ? badge.textContent : '',
    hardClass: document.body.classList.contains('difficulty-hard'),
    chests: A.listChests().length,
    shards: A.listShards().length,
    doors: A.listDoors().length,
    monsters: stats.monsters,
    lootRule: A.getLootData().chanceUnit + ':' + A.getLootData().rollMode,
    skyCycleSeconds: sky ? sky.cycleSeconds : null,
    skyPhase: sky ? sky.phase : null,
  };
}

async function main() {
  await mkdir(OUT, { recursive: true });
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

  // Page A: main menu -> start -> difficulty modal -> hard.
  await ws.send('Page.navigate', { url: START_URL });
  await waitFor("document.readyState === 'complete' && !!document.getElementById('start-button')", 'start page', 60000);
  const beforeModal = await evaluate('(' + startModalState.toString() + ')()');
  check('start menu: difficulty modal starts hidden', beforeModal.hidden === true, beforeModal);
  await evaluate("document.getElementById('start-button').click(); 'clicked'");
  await waitFor("document.getElementById('difficulty-modal') && !document.getElementById('difficulty-modal').hidden", 'difficulty modal visible', 5000);
  await sleep(250);
  const openModal = await evaluate('(' + startModalState.toString() + ')()');
  check('start menu: clicking Start Game opens Normal / Hard choices', openModal.hidden === false && openModal.options.length === 2 && openModal.options.some((o) => o.id === 'normal' && o.text.includes('普通模式') && o.text.includes('10:00')) && openModal.options.some((o) => o.id === 'hard' && o.text.includes('困难模式') && o.text.includes('05:00')), openModal);
  await screenshot(path.join(OUT, 'difficulty_qa_modal.png'));
  await evaluate("document.querySelector('#difficulty-modal [data-difficulty=\"hard\"]').click(); 'hard'");
  await waitFor("location.pathname.includes('/game/play') && location.search.includes('difficulty=hard')", 'hard navigation', 30000);
  await waitFor("window.__ashenReady === true", 'hard game ready', 300000);
  await sleep(500);
  const hard = await evaluate('(' + gameInfo.toString() + ')()');
  check('hard: URL carries difficulty=hard', await evaluate("location.search.includes('difficulty=hard')"), await evaluate('location.href'));
  check('hard: difficulty info and clock are five minutes', hard.difficulty.id === 'hard' && hard.difficulty.name === '困难' && hard.difficulty.timeLimitSeconds === 300 && Math.abs(hard.timeLeft - 300) < 6 && /^0[45]:\d\d$/.test(hard.timer) && hard.badge.trim() === '困难' && hard.hardClass === true, hard);
  check('hard: HUD page still shows all core content counts', hard.chests === 7 && hard.shards === 3 && hard.monsters === 5, hard);
  await screenshot(path.join(OUT, 'difficulty_qa_hard_hud.png'));

  // Page B: tutorial-style ?choose=1 auto-open -> normal.
  await ws.send('Page.navigate', { url: MODAL_URL });
  await waitFor("document.readyState === 'complete' && !!document.getElementById('start-button')", 'start page via choose', 60000);
  await waitFor("document.getElementById('difficulty-modal') && !document.getElementById('difficulty-modal').hidden", 'difficulty modal auto-opened', 5000);
  await sleep(200);
  check('tutorial CTA path: ?choose=1 opens the difficulty modal automatically', await evaluate("!document.getElementById('difficulty-modal').hidden"), await evaluate('location.href'));
  await evaluate("document.querySelector('#difficulty-modal [data-difficulty=\"normal\"]').click(); 'normal'");
  await waitFor("location.pathname.includes('/game/play') && location.search.includes('difficulty=normal')", 'normal navigation', 30000);
  await waitFor("window.__ashenReady === true", 'normal game ready', 300000);
  await sleep(400);
  const normal = await evaluate('(' + gameInfo.toString() + ')()');
  check('normal: ten-minute clock and normal badge', normal.difficulty.id === 'normal' && normal.difficulty.name === '普通' && normal.difficulty.timeLimitSeconds === 600 && Math.abs(normal.timeLeft - 600) < 6 && /^(10:00|09:5\d)$/.test(normal.timer) && normal.badge.trim() === '普通' && normal.hardClass === false, normal);
  check('normal and hard differ only in timing; content counts remain equal', normal.chests === hard.chests && normal.shards === hard.shards && normal.doors === hard.doors && normal.monsters === hard.monsters, { normal, hard });

  // Page C: deterministic hard-mode time limit, event threshold and lose overlay.
  await ws.send('Page.navigate', { url: GAME_QA_HARD_URL });
  await waitFor("window.__ashenReady === true && window.__ashen.mode === 'playing'", 'hard QA game ready', 300000);
  const hardQa = await evaluate('(' + gameInfo.toString() + ')()');
  check('hard QA: time limit is 300s before any simulation', hardQa.difficulty.id === 'hard' && hardQa.difficulty.timeLimitSeconds === 300 && Math.abs(hardQa.timeLeft - 300) < 6, hardQa);
  await evaluate('window.__ashen.setTimeLeft(121.5)');
  const beforeEvent = await evaluate('window.__ashen.getBloodMoonInfo()');
  await evaluate('window.__ashen.advanceSimulation(2)');
  const afterEvent = await evaluate('window.__ashen.getBloodMoonInfo()');
  check('hard: blood-moon timer threshold still uses the last two minutes', beforeEvent.started === false && afterEvent.started === true && afterEvent.reason === 'timer', { before: beforeEvent.started, after: { started: afterEvent.started, reason: afterEvent.reason, elapsed: afterEvent.elapsed } });
  await evaluate('window.__ashen.setTimeLeft(0.4)');
  await waitFor("window.__ashen.mode === 'lost' && document.getElementById('lose').hidden === false", 'hard lose overlay', 8000);
  const lost = await evaluate("({ mode: window.__ashen.mode, timeLeft: window.__ashen.getStats().timeLeft, loseHidden: document.getElementById('lose').hidden, loseShards: document.getElementById('lose-shards').textContent, difficulty: window.__ashen.getDifficultyInfo() })");
  check('hard: hitting the hard time limit ends the round with the lose overlay', lost.mode === 'lost' && lost.timeLeft <= 0.05 && lost.loseHidden === false && lost.difficulty.id === 'hard', lost);
  await screenshot(path.join(OUT, 'difficulty_qa_hard_lost.png'));

  // Page D: default QA URL stays normal ten minutes.
  await ws.send('Page.navigate', { url: GAME_QA_URL });
  await waitFor("window.__ashenReady === true && window.__ashen.mode === 'playing'", 'default QA game ready', 300000);
  const defaultQa = await evaluate('(' + gameInfo.toString() + ')()');
  check('default /game/play/?qa remains normal mode (600s)', defaultQa.difficulty.id === 'normal' && defaultQa.difficulty.timeLimitSeconds === 600 && Math.abs(defaultQa.timeLeft - 600) < 6, defaultQa);

  for (const event of ws.events) {
    if (event.method === 'Runtime.exceptionThrown') consoleBad.push('exception: ' + (event.params.exceptionDetails.text || ''));
    if (event.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(event.params.type)) consoleBad.push('console.' + event.params.type + ': ' + event.params.args.map((a) => a.value || a.description || '').join(' '));
  }
  check('no page exceptions or console errors', consoleBad.length === 0, consoleBad);
  const failed = checks.filter((c) => !c.ok);
  console.log('DIFFICULTY_QA', failed.length ? 'FAIL' : 'PASS', (checks.length - failed.length) + '/' + checks.length);
  await writeFile(path.join(OUT, 'difficulty_qa_report.json'), JSON.stringify({ checkedAt: new Date().toISOString(), baseUrl: BASE, summary: { total: checks.length, failed: failed.length, passed: checks.length - failed.length }, checks, normal, hard, consoleMessages: consoleBad }, null, 2), 'utf8');
  if (failed.length) process.exitCode = 1;
}

try { await main(); }
catch (error) { console.error('QA_ERROR', error && error.stack || error); process.exitCode = 1; }
finally {
  try { if (ws) ws.close(); } catch {}
  try { if (child) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch {}
  await sleep(400);
  try { await rm(PROFILE, { recursive: true, force: true }); } catch {}
}
process.exit(process.exitCode || 0);
