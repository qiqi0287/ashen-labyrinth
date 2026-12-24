// Headless Edge/CDP renderer for the start-menu key art.
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROJECT = 'D:/软件工程设计/3D-Game-TermProject';
const OUT_DIR = path.join(PROJECT, 'docs', 'game');
const args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const configPath = arg('config', path.join(PROJECT, 'tools', 'start-bg', 'scene.json'));
const outPath = arg('out', path.join(OUT_DIR, 'start_bg_preview.png'));
const width = Number(arg('width', 1920));
const height = Number(arg('height', 1080));
const port = Number(arg('port', 9367));
const pageUrl = arg('url', 'http://127.0.0.1:8123/tools/start-bg/render.html');
const pageMode = arg('mode', 'bg') === 'page';
const waitExpression = arg('wait', pageMode ? "document.readyState === 'complete' && !!(document.querySelector('.start-scene img') && document.querySelector('.start-scene img').complete && document.querySelector('.start-scene img').naturalWidth > 0)" : 'window.__bgReady === true || window.__bgError');
const profile = path.join(process.env.TEMP || 'C:/Users/qiqi/AppData/Local/Temp', 'ashen-start-bg-' + Date.now());
const configInput = JSON.parse(await readFile(configPath, 'utf8'));
const configs = Array.isArray(configInput) ? configInput : [configInput];

class MiniWS {
  constructor(url) {
    this.url = new URL(url); this.nextId = 1; this.pending = new Map(); this.buffer = Buffer.alloc(0);
    this.fragments = []; this.handshake = false; this.bound = null; this.events = [];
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
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('CDP timeout for ' + method)); } }, 300000);
    });
  }
  close() { try { this.socket.end(); this.socket.destroy(); } catch {} }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let child = null; let ws = null;
async function getTargets() { const r = await fetch('http://127.0.0.1:' + port + '/json/list'); return r.json(); }
async function evaluate(expression) {
  const result = await ws.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error('JS exception: ' + JSON.stringify(result.exceptionDetails));
  return result.result ? result.result.value : undefined;
}
async function waitFor(expression, label, timeout = 300000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try { if (await evaluate(expression)) return true; } catch {}
    await sleep(350);
  }
  throw new Error('Timeout waiting for ' + label);
}
try {
  await mkdir(path.dirname(outPath), { recursive: true });
  child = spawn(EDGE, [
    '--headless=new', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--enable-webgl', '--ignore-gpu-blocklist', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--window-size=' + width + ',' + height,
    '--remote-debugging-port=' + port, '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: 'ignore', windowsHide: true });
  let target = null;
  for (let i = 0; i < 100; i++) { try { target = (await getTargets()).find((t) => t.type === 'page'); if (target) break; } catch {} await sleep(300); }
  if (!target) throw new Error('Edge target not found');
  ws = new MiniWS(target.webSocketDebuggerUrl); await ws.connect();
  await ws.send('Runtime.enable'); await ws.send('Page.enable'); await ws.send('Log.enable');
  await ws.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await ws.send('Page.bringToFront').catch(() => {});
  await ws.send('Page.navigate', { url: pageUrl });
  await waitFor(waitExpression, 'page ready', 300000);
  if (!pageMode) {
    const initError = await evaluate('window.__bgError || null');
    if (initError) throw new Error('page init: ' + initError);
  }
  console.log('CONNECTED', pageUrl, width + 'x' + height);
  if (pageMode) {
    await sleep(Number(arg('delay', 900)));
    const shot = await ws.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    await writeFile(outPath, Buffer.from(shot.data, 'base64'));
    console.log('SHOT', outPath, shot.data.length);
  } else {
    for (let i = 0; i < configs.length; i++) {
      const applied = await evaluate('window.__bg.applyConfig(' + JSON.stringify(configs[i]) + ')');
      console.log('APPLIED', i + 1, JSON.stringify(applied));
      await sleep(700);
      const shot = await ws.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
      const file = configs.length > 1 ? outPath.replace(/(\.[a-z0-9]+)$/i, '_' + String(i + 1).padStart(2, '0') + '$1') : outPath;
      await writeFile(file, Buffer.from(shot.data, 'base64'));
      console.log('SHOT', file, shot.data.length);
    }
    const info = await evaluate('window.__bg.getInfo()');
    console.log('INFO', JSON.stringify(info));
  }
  for (const event of ws.events) {
    if (event.method === 'Runtime.exceptionThrown') console.log('PAGE_EXCEPTION', JSON.stringify(event.params.exceptionDetails.text || ''));
    if (event.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(event.params.type)) console.log('PAGE_CONSOLE_' + event.params.type.toUpperCase(), event.params.args.map((a) => a.value || a.description || '').join(' '));
  }
} catch (error) {
  console.error('CAPTURE_ERROR', error && error.stack || error);
  if (ws) for (const event of ws.events) {
    if (event.method === 'Runtime.exceptionThrown') console.error('PAGE_EXCEPTION', JSON.stringify(event.params.exceptionDetails));
    if (event.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(event.params.type)) console.error('PAGE_CONSOLE', event.params.type, event.params.args.map((a) => a.value || a.description || '').join(' '));
  }
  process.exitCode = 1;
} finally {
  try { if (ws) ws.close(); } catch {}
  try { if (child) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch {}
  await sleep(400);
  try { await rm(profile, { recursive: true, force: true }); } catch {}
}
process.exit(process.exitCode || 0);
