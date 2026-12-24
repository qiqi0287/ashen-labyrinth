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

async function photo(name, cam, at) {
  const ok = await evaluate("(() => { const a=window.__ashen; a.renderer.setAnimationLoop(null); const c=a.camera; c.position.set(" + cam.join(',') + "); c.up.set(0,1,0); c.lookAt(" + at.join(',') + "); a.renderer.render(a.scene, c); return true; })()");
  await sleep(220);
  await screenshot(name);
}
async function main() {
  await mkdir(OUT, { recursive: true });
  child = spawn(EDGE, ['--headless=new', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--window-size=1600,1000', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let target = null;
  for (let i = 0; i < 80; i++) { try { const targets = await getTargets(); target = targets.find((t) => t.type === 'page'); if (target) break; } catch {} await sleep(500); }
  if (!target) throw new Error('Edge target not found');
  ws = new MiniWS(target.webSocketDebuggerUrl); await ws.connect();
  await ws.send('Runtime.enable'); await ws.send('Page.enable'); await ws.send('Log.enable');
  await ws.send('Page.navigate', { url: GAME_URL });
  await waitFor("window.__ashenReady === true && window.__ashen.mode === 'playing'", 'game ready', 300000);
  await sleep(900);
  console.log('TOWER_INFO', JSON.stringify(await evaluate("({ info: window.__ashen.getCoreTowerInfo(), shards: window.__ashen.listShards(), colliders: window.__ashen.getColliderSummary(), xray: window.__ashen.getXrayState(), stats: window.__ashen.getStats() })")));
  console.log('SAMPLES', JSON.stringify(await evaluate("({ groundInside: window.__ashen.sampleGround(48,48,0), midFloorLayer: window.__ashen.sampleGround(48,47.9,4.2), topFloorLayer: window.__ashen.sampleGround(48,47.9,8.4), stairALow: window.__ashen.sampleGround(43.75,44.5,0), stairBHigh: window.__ashen.sampleGround(52.05,49.75,4.2) })")));
  // Exterior approach (east portal) inside the core court.
  await evaluate("window.__ashen.teleportBlender(54.4, 48); window.__ashen.setView('third'); window.__ashen.setCamera(Math.PI/2, 0.18, 6.2); 'ok'");
  await sleep(700);
  await screenshot('tower_qa_01_east_approach.png');
  // Walk in through the east portal.
  await keyDown('KeyW', 'w', 87);
  for (let i = 0; i < 7; i++) { await sleep(450); console.log('WALK_E', i, JSON.stringify(await evaluate("window.__ashen.player"))); }
  await keyUp('KeyW', 'w', 87);
  await sleep(300);
  await screenshot('tower_qa_02_ground_inside.png');
  // Middle floor: walk up the west staircase.
  await evaluate("window.__ashen.teleportBlender(43.75, 44.0, 0); window.__ashen.setView('third'); window.__ashen.setCamera(0, 0.20, 5.0); 'ok'");
  await sleep(400);
  await keyDown('KeyW', 'w', 87);
  for (let i = 0; i < 8; i++) { await sleep(450); console.log('STAIR_A', i, JSON.stringify(await evaluate("window.__ashen.player"))); }
  await keyUp('KeyW', 'w', 87);
  await sleep(250);
  // Top floor: walk up the east staircase from the middle floor.
  await evaluate("window.__ashen.teleportBlender(52.05, 46.7, 4.2); window.__ashen.setView('third'); window.__ashen.setCamera(0, 0.18, 5.0); 'ok'");
  await sleep(400);
  await keyDown('KeyW', 'w', 87);
  for (let i = 0; i < 9; i++) { await sleep(450); console.log('STAIR_B', i, JSON.stringify(await evaluate("window.__ashen.player"))); }
  await keyUp('KeyW', 'w', 87);
  await sleep(250);
  console.log('ON_TOP', JSON.stringify(await evaluate("({ player: window.__ashen.player, shards: window.__ashen.listShards() })")));
  // View the second core from a few meters away (out of autopick range).
  await evaluate("window.__ashen.teleportBlender(48, 45.25, 8.4); window.__ashen.aimFirstPersonAt3D([96, 9.7, -96]); 'ok'");
  await sleep(600);
  console.log('CORE_VIEW', JSON.stringify(await evaluate("({ shards: window.__ashen.listShards(), prompt: window.__ashen.prompt(), target: window.__ashen.getTarget() })")));
  await screenshot('tower_qa_03_top_core_view.png');
  // Move close and verify the top floor auto-pick works.
  await evaluate("window.__ashen.teleportBlender(48, 47.35, 8.4); 'ok'");
  await sleep(500);
  console.log('AFTER_AUTOPICK', JSON.stringify(await evaluate("({ shards: window.__ashen.listShards(), stats: window.__ashen.getStats() })")));
  // Photo-mode passes (player loop stopped; manual renders show the new architecture).
  await photo('tower_qa_04_ground_interior.png', [96, 1.75, -88.8], [96, 1.15, -98]);
  await photo('tower_qa_05_mid_interior.png', [96, 5.8, -88.8], [96, 5.0, -100]);
  await photo('tower_qa_06_top_interior.png', [96, 11.0, -90.4], [96, 9.1, -96.8]);
  await photo('tower_qa_07_overview_south.png', [96, 17.5, -65.5], [96, 7.2, -96]);
  await photo('tower_qa_08_overview_se.png', [119, 13.0, -78], [96, 7.0, -96]);
  console.log('ISSUES', JSON.stringify(issues()));
}
try { await main(); } catch (error) { console.error('QA_FAILED', error && error.stack ? error.stack : error); console.error('PAGE_ISSUES', JSON.stringify(ws ? issues() : [])); process.exitCode = 1; }
finally { try { if (ws) ws.close(); } catch {} try { if (child) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} await sleep(300); try { await rm(PROFILE, { recursive: true, force: true }); } catch {} }
process.exit(process.exitCode || 0);
