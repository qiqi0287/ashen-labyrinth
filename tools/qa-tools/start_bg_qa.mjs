// Main-menu key-art QA: image freshness, no layout overflow, menu clickability (Edge CDP).
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROJECT = 'D:/软件工程设计/3D-Game-TermProject';
const OUT = path.join(PROJECT, 'docs', 'game');
const PORT = 9374;
const BASE = process.env.ASHEN_BASE_URL || 'http://127.0.0.1:8123';
const START_URL = BASE + '/game/';
const PROFILE = path.join(process.env.TEMP || 'C:/Users/qiqi/AppData/Local/Temp', 'ashen-start-bg-qa-' + Date.now());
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
const STATE_EXPR = `(() => {
  const scene = document.querySelector('.start-scene');
  const img = scene ? scene.querySelector('img') : null;
  const btn = document.getElementById('start-button');
  const sr = scene ? scene.getBoundingClientRect() : null;
  const br = btn ? btn.getBoundingClientRect() : null;
  const hit = br ? document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2) : null;
  const cs = img ? getComputedStyle(img) : null;
  const scs = scene ? getComputedStyle(scene) : null;
  const panel = document.querySelector('.start-panel');
  const pr = panel ? panel.getBoundingClientRect() : null;
  return {
    imageFound: !!img,
    imageComplete: !!(img && img.complete),
    imageWidth: img ? img.naturalWidth : 0,
    imageHeight: img ? img.naturalHeight : 0,
    currentSrc: img ? img.currentSrc : '',
    srcAttr: img ? img.getAttribute('src') : '',
    objectFit: cs ? cs.objectFit : '',
    animationName: cs ? cs.animationName : '',
    sceneDisplay: scs ? scs.display : '',
    scenePointerEvents: scs ? scs.pointerEvents : '',
    sceneRect: sr ? { x: sr.x, y: sr.y, width: sr.width, height: sr.height } : null,
    buttonClickable: !!(btn && hit && (hit === btn || btn.contains(hit))),
    buttonDisabled: !!(btn && btn.disabled),
    panel: pr ? { x: pr.x, y: pr.y, width: pr.width, height: pr.height } : null,
    modalHiddenBefore: document.getElementById('settings-modal') ? document.getElementById('settings-modal').hidden : null,
    viewport: { width: innerWidth, height: innerHeight },
    scroll: { bodyWidth: document.body.scrollWidth, bodyHeight: document.body.scrollHeight, docWidth: document.documentElement.scrollWidth, docHeight: document.documentElement.scrollHeight }
  };
})()`;

async function main() {
  await mkdir(OUT, { recursive: true });
  const assetSizes = {
    webp: (await stat(path.join(PROJECT, 'game', 'assets', 'ui', 'start-bg.webp'))).size,
    jpg: (await stat(path.join(PROJECT, 'game', 'assets', 'ui', 'start-bg.jpg'))).size,
    sourcePng: (await stat(path.join(PROJECT, 'docs', 'game', 'start_bg_final.png'))).size,
  };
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
    await ws.send('Page.navigate', { url: START_URL });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('start-button')", 'start page ' + vp.name, 60000);
    await waitFor("!!document.querySelector('.start-scene img') && document.querySelector('.start-scene img').complete && document.querySelector('.start-scene img').naturalWidth > 0", 'background image ' + vp.name, 120000);
    await sleep(650);
    const st = await evaluate(STATE_EXPR);
    const shotName = 'start_bg_qa_' + vp.name + '.png';
    await screenshot(path.join(OUT, shotName));
    const covers = st.sceneRect && Math.abs(st.sceneRect.x) < 1 && Math.abs(st.sceneRect.y) < 1 && st.sceneRect.width >= vp.width - 1 && st.sceneRect.height >= vp.height - 1;
    const noOverflow = st.scroll.docWidth <= vp.width + 1 && st.scroll.docHeight <= vp.height + 1;
    check(vp.name + ' background image present and decoded', st.imageFound && st.imageComplete && st.imageWidth > 0 && st.imageHeight > 0, { width: st.imageWidth, height: st.imageHeight, currentSrc: st.currentSrc });
    check(vp.name + ' uses WebP key art', /start-bg\.webp(?:$|[?#])/.test(st.currentSrc), st.currentSrc);
    check(vp.name + ' artwork is 2560x1440', st.imageWidth === 2560 && st.imageHeight === 1440, [st.imageWidth, st.imageHeight]);
    check(vp.name + ' backdrop covers viewport', covers, st.sceneRect);
    check(vp.name + ' backdrop does not capture pointer events', st.scenePointerEvents === 'none', st.scenePointerEvents);
    check(vp.name + ' cover crop is active', st.objectFit === 'cover', st.objectFit);
    check(vp.name + ' main menu button is hittable', st.buttonClickable && st.buttonDisabled === false, { buttonClickable: st.buttonClickable, buttonDisabled: st.buttonDisabled });
    check(vp.name + ' no document overflow', noOverflow, st.scroll);
    check(vp.name + ' settings modal starts hidden', st.modalHiddenBefore === true, st.modalHiddenBefore);
    await evaluate("document.getElementById('settings-button').click(); 'opened'");
    await sleep(250);
    const modalOpen = await evaluate("document.getElementById('settings-modal') ? document.getElementById('settings-modal').hidden === false : false");
    check(vp.name + ' menu interaction still opens settings', modalOpen, modalOpen);
    await evaluate("document.getElementById('settings-done').click(); 'closed'");
    await sleep(150);
    const modalClosed = await evaluate("document.getElementById('settings-modal') ? document.getElementById('settings-modal').hidden === true : false");
    check(vp.name + ' settings modal closes', modalClosed, modalClosed);
    results.push({ viewport: vp, shot: path.join('docs', 'game', shotName), state: st });
    await ws.send('Emulation.setEmulatedMedia', { features: [] }).catch(() => {});
  }
  for (const event of ws.events) {
    if (event.method === 'Runtime.exceptionThrown') consoleBad.push('exception: ' + (event.params.exceptionDetails.text || ''));
    if (event.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(event.params.type)) consoleBad.push('console.' + event.params.type + ': ' + event.params.args.map((a) => a.value || a.description || '').join(' '));
  }
  check('no page exceptions or console errors', consoleBad.length === 0, consoleBad);
  const failed = checks.filter((c) => !c.ok);
  console.log('START_BG_QA', failed.length ? 'FAIL' : 'PASS', (checks.length - failed.length) + '/' + checks.length);
  const report = {
    checkedAt: new Date().toISOString(),
    baseUrl: BASE,
    summary: { total: checks.length, failed: failed.length, passed: checks.length - failed.length },
    assets: assetSizes,
    checks,
    results,
    consoleMessages: consoleBad,
  };
  await writeFile(path.join(OUT, 'start_bg_qa_report.json'), JSON.stringify(report, null, 2), 'utf8');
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
