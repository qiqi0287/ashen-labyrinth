// Loading-screen QA: gallery/TIPS rotation, layout fit, and normal loader hide (Edge CDP).
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROJECT = 'D:/软件工程设计/3D-Game-TermProject';
const OUT = path.join(PROJECT, 'docs', 'game');
const PORT = 9385;
const BASE = process.env.ASHEN_BASE_URL || 'http://127.0.0.1:8123';
const START_URL = BASE + '/game/';
const PROFILE = path.join(process.env.TEMP || 'C:/Users/qiqi/AppData/Local/Temp', 'ashen-loading-qa-' + Date.now());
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

const LOAD_URL = BASE + '/game/play/?qa&holdloader=1';
const NORMAL_URL = BASE + '/game/play/?qa';
const CHEST_WORDS = ['宝箱', '白眼', '复活甲', '手电筒', '快捷栏', '背包', '余烬核心'];
const CHASE_WORDS = ['示警机器人', '希盲', '希夷', '怪物'];

const sampleState = () => {
  const loader = document.getElementById('loader');
  const slides = Array.from(document.querySelectorAll('.loader-slide'));
  const activeIndex = slides.findIndex((slide) => slide.classList.contains('is-active'));
  const gallery = document.querySelector('.loader-gallery');
  const card = document.querySelector('.loader-card');
  const tipLabel = document.querySelector('.loader-tip-label');
  const tipText = document.getElementById('loader-tip-text');
  const percent = document.getElementById('loader-percent');
  const bar = document.getElementById('loader-progress');
  const error = document.getElementById('loader-error');
  const title = document.querySelector('.loader-card h1');
  const sub = document.querySelector('.loader-card .loader-sub');
  const overlayRect = loader ? loader.getBoundingClientRect() : null;
  const cardRect = card ? card.getBoundingClientRect() : null;
  const galleryRect = gallery ? gallery.getBoundingClientRect() : null;
  const images = slides.map((slide) => {
    const img = slide.querySelector('img');
    if (!img) return null;
    const style = getComputedStyle(img);
    return {
      complete: img.complete,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      currentSrc: img.currentSrc,
      src: img.src,
      objectFit: style.objectFit,
      objectPosition: style.objectPosition,
    };
  });
  return {
    ready: window.__ashenReady === true,
    loaderHidden: !!(loader && loader.hidden),
    loaderDisplay: loader ? getComputedStyle(loader).display : '',
    loaderRect: overlayRect ? { x: overlayRect.x, y: overlayRect.y, width: overlayRect.width, height: overlayRect.height } : null,
    cardRect: cardRect ? { x: cardRect.x, y: cardRect.y, width: cardRect.width, height: cardRect.height } : null,
    galleryRect: galleryRect ? { x: galleryRect.x, y: galleryRect.y, width: galleryRect.width, height: galleryRect.height } : null,
    viewport: { width: innerWidth, height: innerHeight },
    scroll: { bodyWidth: document.body.scrollWidth, bodyHeight: document.body.scrollHeight, docWidth: document.documentElement.scrollWidth, docHeight: document.documentElement.scrollHeight },
    slides: slides.length,
    activeIndex,
    activeCount: slides.filter((slide) => slide.classList.contains('is-active')).length,
    images,
    title: title ? title.textContent : '',
    subtitle: sub ? sub.textContent : '',
    tipLabel: tipLabel ? tipLabel.textContent : '',
    tipText: tipText ? tipText.textContent : '',
    percent: percent ? percent.textContent : '',
    barNow: bar ? bar.getAttribute('aria-valuenow') : null,
    barMax: bar ? bar.getAttribute('aria-valuemax') : null,
    barText: bar ? bar.getAttribute('aria-valuetext') : null,
    errorHidden: error ? error.hidden : null,
    legacyDetail: !!document.getElementById('loader-detail'),
    hudHidden: document.getElementById('hud') ? document.getElementById('hud').hidden : null,
  };
};

async function readState() {
  return evaluate('(' + sampleState.toString() + ')()');
}

async function waitForTransition(previous, label) {
  const started = Date.now();
  while (Date.now() - started < 10000) {
    await sleep(150);
    const current = await readState();
    if (current.activeIndex !== previous.activeIndex && current.tipText !== previous.tipText) return current;
  }
  throw new Error('Timeout waiting for loader transition: ' + label);
}

function tipMatches(slideState) {
  const img = slideState.images[slideState.activeIndex];
  if (!img) return false;
  const src = img.currentSrc || '';
  if (src.includes('loading-chest')) return CHEST_WORDS.some((word) => slideState.tipText.includes(word));
  if (src.includes('loading-chase')) return CHASE_WORDS.some((word) => slideState.tipText.includes(word));
  return false;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const assetSizes = {};
  for (const name of ['loading-chest.webp', 'loading-chest.jpg', 'loading-chase.webp', 'loading-chase.jpg']) {
    assetSizes[name] = (await stat(path.join(PROJECT, 'game', 'assets', 'ui', name))).size;
  }
  console.log('ASSETS', JSON.stringify(assetSizes));
  child = spawn(EDGE, [
    '--headless=new', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--enable-webgl', '--ignore-gpu-blocklist', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--window-size=1920,1080',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, 'about:blank',
  ], { stdio: 'ignore', windowsHide: true });
  let target = null;
  for (let i = 0; i < 100; i++) { try { target = (await getTargets()).find((t) => t.type === 'page'); if (target) break; } catch {} await sleep(300); }
  if (!target) throw new Error('Edge target not found');
  ws = new MiniWS(target.webSocketDebuggerUrl); await ws.connect();
  await ws.send('Runtime.enable'); await ws.send('Page.enable'); await ws.send('Log.enable');
  const results = [];
  for (const vp of VIEWPORTS) {
    await ws.send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: 1, mobile: vp.name.startsWith('mobile') });
    await ws.send('Page.navigate', { url: LOAD_URL });
    await waitFor("document.readyState === 'complete' && !!document.querySelector('.loader-gallery')", 'loader page ' + vp.name, 60000);
    await waitFor("window.__ashenReady === true && !!document.getElementById('loader') && !document.getElementById('loader').hidden", 'held loader ' + vp.name, 180000);
    await waitFor("Array.from(document.querySelectorAll('.loader-slide img')).every(img => img.complete && img.naturalWidth > 0)", 'loader images ' + vp.name, 60000);
    await sleep(900);
    const first = await readState();
    const title = vp.name + ' loader';
    check(title + ' is visible and game is ready', first.ready && first.loaderHidden === false && first.loaderDisplay !== 'none', { ready: first.ready, hidden: first.loaderHidden, display: first.loaderDisplay });
    check(title + ' shows two decoded WebP key-art slides', first.slides === 2 && first.images.every((img) => img && img.complete && img.naturalWidth === 1600 && img.naturalHeight === 900 && /\.webp(?:$|[?#])/.test(img.currentSrc) && img.objectFit === 'cover'), first.images);
    check(title + ' has exactly one active slide', first.activeCount === 1 && first.activeIndex >= 0, { activeIndex: first.activeIndex, activeCount: first.activeCount });
    check(title + ' displays the 100% progress and percent text', first.percent === '100%' && first.barNow === '100' && first.barMax === '100', { percent: first.percent, barNow: first.barNow, barText: first.barText });
    check(title + ' uses TIPS label instead of the old detail line', first.tipLabel.includes('TIPS') && first.tipText.length > 10 && first.legacyDetail === false, { tipLabel: first.tipLabel, legacyDetail: first.legacyDetail });
    check(title + ' has the expected title and error state', first.title === '灰幕回廊' && first.errorHidden === true, { title: first.title, errorHidden: first.errorHidden });
    check(title + ' pairs slide and tip category', tipMatches(first), { activeIndex: first.activeIndex, tip: first.tipText });
    const fits = first.cardRect && first.cardRect.x >= -1 && first.cardRect.y >= -1 && (first.cardRect.x + first.cardRect.width) <= vp.width + 1 && (first.cardRect.y + first.cardRect.height) <= vp.height + 1;
    check(title + ' card fits the viewport', fits, first.cardRect);
    check(title + ' has no document overflow', first.scroll.docWidth <= vp.width + 1 && first.scroll.docHeight <= vp.height + 1, first.scroll);
    const galleryAspect = first.galleryRect ? first.galleryRect.width / first.galleryRect.height : 0;
    check(title + ' keeps the 16:9 gallery aspect', Math.abs(galleryAspect - 16 / 9) < 0.05, { width: first.galleryRect && first.galleryRect.width, height: first.galleryRect && first.galleryRect.height, aspect: galleryAspect });
    const shotName = 'loading_screen_qa_' + vp.name + '.png';
    await screenshot(path.join(OUT, shotName));
    const second = await waitForTransition(first, vp.name + ' first transition');
    check(title + ' advances slide and tip together', second.activeIndex !== first.activeIndex && second.tipText !== first.tipText, { fromSlide: first.activeIndex, toSlide: second.activeIndex, fromTip: first.tipText, toTip: second.tipText });
    check(title + ' keeps paired category after transition', tipMatches(second), { activeIndex: second.activeIndex, tip: second.tipText });
    const third = await waitForTransition(second, vp.name + ' second transition');
    check(title + ' advances again and returns to the other slide', third.activeIndex === first.activeIndex && third.tipText !== second.tipText, { fromSlide: second.activeIndex, toSlide: third.activeIndex, fromTip: second.tipText, toTip: third.tipText });
    check(title + ' stays paired after second transition', tipMatches(third), { activeIndex: third.activeIndex, tip: third.tipText });
    results.push({ viewport: vp, first, second, third });
  }
  await ws.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await ws.send('Page.navigate', { url: NORMAL_URL });
  await waitFor("window.__ashenReady === true && document.getElementById('loader') && document.getElementById('loader').hidden", 'normal loader hide', 180000);
  await sleep(400);
  const normal = await readState();
  check('normal game hides the loader and starts play', normal.ready && normal.loaderHidden === true && normal.hudHidden !== true, { ready: normal.ready, loaderHidden: normal.loaderHidden, hudHidden: normal.hudHidden });
  const normalShot = 'loading_screen_qa_normal_game.png';
  await screenshot(path.join(OUT, normalShot));
  results.push({ normal, shot: path.join('docs', 'game', normalShot) });
  for (const event of ws.events) {
    if (event.method === 'Runtime.exceptionThrown') consoleBad.push('exception: ' + (event.params.exceptionDetails.text || ''));
    if (event.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(event.params.type)) consoleBad.push('console.' + event.params.type + ': ' + event.params.args.map((a) => a.value || a.description || '').join(' '));
  }
  check('no page exceptions or console errors', consoleBad.length === 0, consoleBad);
  const failed = checks.filter((c) => !c.ok);
  console.log('LOADING_SCREEN_QA', failed.length ? 'FAIL' : 'PASS', (checks.length - failed.length) + '/' + checks.length);
  const report = {
    checkedAt: new Date().toISOString(),
    baseUrl: BASE,
    summary: { total: checks.length, failed: failed.length, passed: checks.length - failed.length },
    assets: assetSizes,
    checks,
    results,
    consoleMessages: consoleBad,
  };
  await writeFile(path.join(OUT, 'loading_screen_qa_report.json'), JSON.stringify(report, null, 2), 'utf8');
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
