// 灰幕回廊 · 余烬试炼 headless QA（Edge CDP）
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROJECT = 'D:/软件工程设计/3D-Game-TermProject';
const OUT = path.join(PROJECT, 'docs', 'game');
const PORT = 9335;
const PROFILE = path.join(process.env.TEMP || 'C:/Users/qiqi/AppData/Local/Temp', 'ashen-game-cdp-' + Date.now());
const ASHEN_BASE = process.env.ASHEN_BASE_URL || 'http://127.0.0.1:8123';
const GAME_URL = ASHEN_BASE + '/game/play/?qa';
const START_URL = ASHEN_BASE + '/game/';

class MiniWS {
  constructor(url) {
    this.url = new URL(url);
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.handshake = false;
    this.bound = null;
    this.events = [];
  }
  connect() {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      const socket = net.connect(Number(this.url.port), this.url.hostname);
      this.socket = socket;
      socket.setNoDelay(true);
      socket.on('connect', () => {
        socket.write(
          'GET ' + this.url.pathname + (this.url.search || '') + ' HTTP/1.1\r\n' +
          'Host: ' + this.url.host + '\r\n' +
          'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
          'Sec-WebSocket-Key: ' + key + '\r\nSec-WebSocket-Version: 13\r\n\r\n'
        );
      });
      socket.on('data', (chunk) => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        if (!this.handshake) {
          const end = this.buffer.indexOf('\r\n\r\n');
          if (end < 0) return;
          const headers = this.buffer.subarray(0, end).toString('latin1');
          this.buffer = this.buffer.subarray(end + 4);
          if (!/^HTTP\/1\.1 101/i.test(headers)) return reject(new Error('WebSocket handshake failed: ' + headers));
          this.handshake = true;
          resolve();
        }
        this.drain();
      });
      socket.on('error', (error) => reject(error));
      socket.on('close', () => {
        for (const { reject } of this.pending.values()) reject(new Error('WebSocket closed'));
        this.pending.clear();
      });
    });
  }
  drain() {
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0], b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let length = b1 & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2); offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        const high = this.buffer.readUInt32BE(2);
        const low = this.buffer.readUInt32BE(6);
        length = high * 4294967296 + low; offset = 10;
      }
      let maskKey = null;
      if (masked) {
        if (this.buffer.length < offset + 4) return;
        maskKey = this.buffer.subarray(offset, offset + 4); offset += 4;
      }
      if (this.buffer.length < offset + length) return;
      let payload = Buffer.from(this.buffer.subarray(offset, offset + length));
      if (masked) for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i % 4];
      this.buffer = this.buffer.subarray(offset + length);
      if (opcode === 0x01) {
        this.fragments.push(payload);
        if (fin) {
          const text = Buffer.concat(this.fragments).toString('utf8');
          this.fragments = [];
          this.handleText(text);
        }
      } else if (opcode === 0x00) {
        this.fragments.push(payload);
        if (fin) {
          const text = Buffer.concat(this.fragments).toString('utf8');
          this.fragments = [];
          this.handleText(text);
        }
      } else if (opcode === 0x08) {
        this.socket.end();
      } else if (opcode === 0x09) {
        this.writeFrame(0x0a, payload);
      }
    }
  }
  handleText(text) {
    let message;
    try { message = JSON.parse(text); } catch { return; }
    if (message.id && this.pending.has(message.id)) {
      const { resolve, reject } = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message + ' ' + JSON.stringify(message.error.data || '')));
      else resolve(message.result);
    } else if (message.method) {
      this.events.push(message);
    }
  }
  frameHeader(opcode, length) {
    if (length < 126) return Buffer.from([0x80 | opcode, 0x80 | length]);
    if (length < 65536) {
      const b = Buffer.alloc(4); b[0] = 0x80 | opcode; b[1] = 0x80 | 126; b.writeUInt16BE(length, 2); return b;
    }
    const b = Buffer.alloc(10); b[0] = 0x80 | opcode; b[1] = 0x80 | 127; b.writeUInt32BE(0, 2); b.writeUInt32BE(length, 6); return b;
  }
  writeFrame(opcode, payload) {
    const mask = crypto.randomBytes(4);
    const masked = Buffer.alloc(payload.length);
    for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
    this.socket.write(Buffer.concat([this.frameHeader(opcode, payload.length), mask, masked]));
  }
  send(method, params = {}) {
    const id = this.nextId++;
    const text = JSON.stringify({ id, method, params });
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.writeFrame(0x01, Buffer.from(text, 'utf8'));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error('CDP timeout for ' + method));
        }
      }, 90000);
    });
  }
  close() { try { this.socket.end(); this.socket.destroy(); } catch {} }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let child = null;
let ws = null;

async function getTargets() {
  const response = await fetch('http://127.0.0.1:' + PORT + '/json/list');
  return response.json();
}
async function evaluate(expression) {
  const result = await ws.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error('JS exception: ' + (result.exceptionDetails.text || JSON.stringify(result.exceptionDetails)));
  return result.result ? result.result.value : undefined;
}
async function waitFor(expression, label, timeout = 180000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try { if (await evaluate(expression)) return true; } catch (error) {}
    await sleep(350);
  }
  throw new Error('Timeout waiting for ' + label);
}
async function screenshot(name) {
  const result = await ws.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const file = path.join(OUT, name);
  await writeFile(file, Buffer.from(result.data, 'base64'));
  console.log('SHOT', name, result.data.length);
  return file;
}
function issues() {
  const out = [];
  for (const event of ws.events) {
    if (event.method === 'Runtime.exceptionThrown') out.push('exception: ' + JSON.stringify(event.params.exceptionDetails.text || event.params.exceptionDetails.exception?.description || ''));
    if (event.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(event.params.type)) {
      out.push('console.' + event.params.type + ': ' + event.params.args.map((a) => a.value || a.description || '').join(' '));
    }
  }
  return out;
}
async function keyDown(code, key, vk) {
  await ws.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
}
async function keyUp(code, key, vk) {
  await ws.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
}
async function pressKey(code, key, vk, ms = 800) {
  await keyDown(code, key, vk);
  await sleep(ms);
  await keyUp(code, key, vk);
}
async function holdKey(code, key, vk, ms) {
  await keyDown(code, key, vk);
  await sleep(ms);
  await keyUp(code, key, vk);
}


const captured = [];
const originalLog = console.log.bind(console);
const originalError = console.error.bind(console);
console.log = (...args) => { const line = args.map((v) => typeof v === 'string' ? v : JSON.stringify(v)).join(' '); captured.push(line); originalLog(...args); };
console.error = (...args) => { const line = args.map((v) => typeof v === 'string' ? v : JSON.stringify(v)).join(' '); captured.push(line); originalError(...args); };
let checksFailed = 0;
function check(condition, label, detail) {
  console.log((condition ? 'PASS ' : 'FAIL ') + label + (detail ? ' ' + detail : ''));
  if (!condition) checksFailed += 1;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  child = spawn(EDGE, [
    '--headless=new', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--enable-webgl', '--ignore-gpu-blocklist', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--window-size=1600,1000',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, 'about:blank'
  ], { stdio: 'ignore', windowsHide: true });
  let target = null;
  for (let i = 0; i < 80; i++) { try { const targets = await getTargets(); target = targets.find((t) => t.type === 'page'); if (target) break; } catch {} await sleep(500); }
  if (!target) throw new Error('Edge target not found');
  ws = new MiniWS(target.webSocketDebuggerUrl); await ws.connect();
  await ws.send('Runtime.enable'); await ws.send('Page.enable'); await ws.send('Log.enable');
  await ws.send('Page.navigate', { url: GAME_URL });
  await waitFor("window.__ashenReady === true && window.__ashen.mode === 'playing'", 'game ready', 300000);
  await sleep(1000);
  await evaluate("window.__ashen.setView('third'); 'ok'");
  await sleep(500);
  console.log('CAMERA_START', JSON.stringify(await evaluate("({ view: window.__ashen.getViewAngles(), camera: window.__ashen.getCameraInfo() })")));
  // The camera bug happened when orbiting next to the two treasure-pod/supply props around the landing courtyard.
  // These positions are 1.72 m from the pod centre; the player can walk right up to this collider.
  const dropSpots = [
    { name: 'pod_south', x: 6, y: 6.86 },
    { name: 'pod_east', x: 6.86, y: 6 },
  ];
  const sweepSpot = async (spot, pitch, dist) => {
    await evaluate("window.__ashen.teleportBlender(" + spot.x + ", " + spot.y + "); 'ok'");
    await sleep(350);
    const rows = [];
    for (let deg = 0; deg < 360; deg += 20) {
      await evaluate("window.__ashen.setCamera(" + (deg * Math.PI / 180) + ", " + pitch + ", " + dist + "); 'ok'");
      await sleep(110);
      const ci = await evaluate("window.__ashen.getCameraInfo()");
      rows.push({ deg, allowed: Number(ci.camDistAllowed.toFixed(3)), current: Number(ci.camDistCurrent.toFixed(3)), blocked: !!ci.blocked });
    }
    return rows;
  };
  for (const spot of dropSpots) {
    const rows = await sweepSpot(spot, 0.27, 5.2);
    const min = rows.reduce((a, b) => a.allowed < b.allowed ? a : b);
    const blocked = rows.filter((r) => r.blocked);
    console.log('DROP_POD_SWEEP', JSON.stringify({ spot: spot.name, min, blockedCount: blocked.length, rows }));
    check(blocked.length === 0 && min.allowed >= 4.95, 'camera-keeps-full-distance-beside-drop-pod-' + spot.name, JSON.stringify({ min, blockedCount: blocked.length }));
  }
  // Still prove the camera can shorten against structural geometry (a wall / building / ruin).
  // This position is close to the courtyard edge and still blocks at two yaw angles on the new build.
  const structuralRows = await sweepSpot({ name: 'courtyard-edge', x: 5.4, y: 6.6 }, 0.27, 5.2);
  const structuralBlocked = structuralRows.filter((r) => r.blocked);
  const structuralMin = structuralRows.reduce((a, b) => a.allowed < b.allowed ? a : b);
  console.log('STRUCTURAL_SWEEP', JSON.stringify({ min: structuralMin, blockedCount: structuralBlocked.length, blocked: structuralBlocked }));
  check(structuralBlocked.length > 0 && structuralMin.allowed < 4.9, 'camera-still-clears-structural-obstacles', JSON.stringify({ blockedCount: structuralBlocked.length, min: structuralMin }));

  // Same yaw (0, i.e. camera directly toward the pod) and same player position that produced the
  // 1.05 m close-up before the fix. The after screenshot should keep normal framing.
  await evaluate("window.__ashen.teleportBlender(6, 6.86); window.__ashen.setCamera(0, 0.27, 5.2); 'ok'");
  await sleep(650);
  const after = await evaluate("({ view: window.__ashen.getViewAngles(), camera: window.__ashen.getCameraInfo(), player: window.__ashen.player })");
  console.log('AFTER_FIX_STATE', JSON.stringify(after));
  await screenshot('camera_zoom_qa_01_after.png');
  console.log('ISSUES', JSON.stringify(issues()));
  console.log('CHECKS', JSON.stringify({ failed: checksFailed }));
  process.exitCode = (issues().length || checksFailed) ? 1 : 0;
  await writeFile(path.join(OUT, 'camera_zoom_qa_log.txt'), captured.join('\n') + '\n', 'utf8');
}
try { await main(); } catch (error) { console.error('CAMERA_QA_FAILED', error && error.stack ? error.stack : error); console.error('PAGE_ISSUES', JSON.stringify(ws ? issues() : [])); process.exitCode = 1; try { await writeFile(path.join(OUT, 'camera_zoom_qa_log.txt'), captured.join('\n') + '\n', 'utf8'); } catch {} }
finally { try { if (ws) ws.close(); } catch {} try { if (child) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} await sleep(300); try { await rm(PROFILE, { recursive: true, force: true }); } catch {} }
process.exit(process.exitCode || 0);
