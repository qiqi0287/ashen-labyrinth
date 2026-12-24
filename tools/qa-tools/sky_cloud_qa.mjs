// 灰幕回廊 · 余烬试炼 headless sky/cloud QA（Edge CDP）
// Focus: no character-following light, full-sky cloud fill, volumetric moon lighting and
// intermittent cloud coverage of the moon with random transmitted light.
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
  await sleep(1200);
  await evaluate("window.__ashen.setMonstersEnabled(false); 'monsters disabled for sky-only QA'");

  // Stand on the open top of the core tower so the sky is unobstructed at every moon phase.
  await evaluate("(() => { const a = window.__ashen; a.teleportBlender(48, 45.25, 8.4); a.setView('first'); return a.getViewAngles(); })()");
  await sleep(800);

  const setHud = async (visible) => {
    await evaluate("(() => { const h = document.getElementById('hud'); if (h) h.style.display = " + (visible ? "''" : "'none'") + "; const t = document.getElementById('toast'); if (t) t.style.display = " + (visible ? "''" : "'none'") + "; })()");
  };
  const aimAtMoon = async () => evaluate("(() => { const a = window.__ashen; const p = a.player; const md = a.getSkyInfo().moonDirection; a.setView('first'); a.aimFirstPersonAt3D([p.x + md.x * 130, p.y + 1.62 + md.y * 130, p.z + md.z * 130]); return a.getViewAngles(); })()");

  console.log('START_SKY', JSON.stringify(await evaluate("({ sky: window.__ashen.getSkyInfo(), lighting: window.__ashen.getLightingInfo(), view: window.__ashen.getViewAngles() })")));
  await setHud(false);
  await aimAtMoon();
  await sleep(550);
  await screenshot('sky_cloud_qa_01_start_clean.png');
  const noPlayerLight = await evaluate("(() => { const a = window.__ashen; const info = a.getLightingInfo(); const p = a.player; const nearbyPointLights = []; a.scene.traverse((o) => { if (o.isPointLight) { const dx = o.position.x - p.x; const dz = o.position.z - p.z; const dy = o.position.y - (p.y + 1.75); if (Math.hypot(dx, dz) < 1.2 && Math.abs(dy) < 1.2) nearbyPointLights.push({ name: o.name, intensity: o.intensity, distance: o.distance, dy }); } }); return { playerLight: info.playerLight, nearbyPointLights }; })()");
  console.log('PLAYER_SELF_LIGHT_CHECK', JSON.stringify(noPlayerLight));
  check(noPlayerLight.playerLight === null, 'player-following-self-light-is-removed', JSON.stringify(noPlayerLight));

  // Sweep the 10-minute night in 10 s steps. The cloud field and the orbiting moon share the
  // same elapsed-clock sample as the shader, so transmission must vary smoothly across the cycle.
  const samples = [];
  for (let left = 590; left >= 30; left -= 10) {
    await evaluate("window.__ashen.setTimeLeft(" + left + "); 'ok'");
    await sleep(150);
    const sample = await evaluate("(() => { const a = window.__ashen; const s = a.getSkyInfo(); return { left: Math.round(a.getStats().timeLeft), phase: s.phase, elapsed: s.elapsed, transmission: s.moonTransmission, sun: s.moonLightIntensity, base: s.moonLightBase, floor: s.moonLightFloor, dirY: s.moonDirection.y }; })()");
    samples.push(sample);
  }
  console.log('TRANSMISSION_SWEEP', JSON.stringify(samples));
  const transmissions = samples.map((s) => s.transmission);
  const minT = Math.min(...transmissions);
  const maxT = Math.max(...transmissions);
  const minSample = samples[transmissions.indexOf(minT)];
  const maxSample = samples[transmissions.indexOf(maxT)];
  const targetMid = (minT + maxT) / 2;
  const midSample = samples.reduce((best, sample) => Math.abs(sample.transmission - targetMid) < Math.abs(best.transmission - targetMid) ? sample : best, samples[0]);
  const formulaErrors = samples.map((s) => Math.abs(s.sun - s.base * (s.floor + (1 - s.floor) * s.transmission)));
  const maxFormulaError = Math.max(...formulaErrors);
  console.log('TRANSMISSION_SUMMARY', JSON.stringify({ minT, maxT, range: Number((maxT - minT).toFixed(4)), maxFormulaError: Number(maxFormulaError.toFixed(6)), minLeft: minSample.left, maxLeft: maxSample.left, midLeft: midSample.left }));
  check(maxT - minT >= 0.12, 'clouds-vary-moonlight-transmission', JSON.stringify({ minT, maxT, range: maxT - minT }));
  check(maxFormulaError < 0.003, 'sunlight-follows-cloud-transmission', JSON.stringify({ maxFormulaError }));

  const shoot = async (name, sample, opts = {}) => {
    await evaluate("window.__ashen.setTimeLeft(" + sample.left + "); 'ok'");
    await sleep(160);
    if (opts.zenith) await evaluate("(() => { const a = window.__ashen; const p = a.player; a.setView('first'); a.aimFirstPersonAt3D([p.x + 0.01, p.y + 80, p.z + 0.01]); return a.getViewAngles(); })()");
    else await aimAtMoon();
    await sleep(550);
    const st = await evaluate("({ sky: window.__ashen.getSkyInfo(), sun: window.__ashen.getLightingInfo().sunIntensity, view: window.__ashen.getViewAngles() })");
    console.log('SHOT_STATE', name, JSON.stringify(st));
    await screenshot(name);
  };

  // Capture at times when the moon is high above the tower parapet, otherwise the wall hides
  // the whole sky event and the screenshot cannot show the clouds covering the moon.
  const highSamples = samples.filter((s) => s.dirY >= 0.69);
  const viewPool = highSamples.length >= 3 ? highSamples : samples;
  const clearView = viewPool.reduce((best, s) => s.transmission > best.transmission ? s : best, viewPool[0]);
  const coveredView = viewPool.reduce((best, s) => s.transmission < best.transmission ? s : best, viewPool[0]);
  const viewMid = (clearView.transmission + coveredView.transmission) / 2;
  const partialView = viewPool.reduce((best, s) => Math.abs(s.transmission - viewMid) < Math.abs(best.transmission - viewMid) ? s : best, viewPool[0]);
  console.log('CAPTURE_SAMPLES', JSON.stringify({ clear: clearView, partial: partialView, covered: coveredView }));
  await setHud(false);
  await shoot('sky_cloud_qa_02_clear_moon.png', clearView);
  await shoot('sky_cloud_qa_03_partial_moon.png', partialView);
  await shoot('sky_cloud_qa_04_blocked_moon.png', coveredView);
  await shoot('sky_cloud_qa_05_zenith_fill.png', partialView, { zenith: true });
  await setHud(true);
  await shoot('sky_cloud_qa_06_partial_moon_hud.png', partialView);
  await setHud(false);
  console.log('ISSUES', JSON.stringify(issues()));
  console.log('CHECKS', JSON.stringify({ failed: checksFailed }));
  process.exitCode = (issues().length || checksFailed) ? 1 : 0;
}
try { await main(); } catch (error) { console.error('QA_FAILED', error && error.stack ? error.stack : error); console.error('PAGE_ISSUES', JSON.stringify(ws ? issues() : [])); process.exitCode = 1; }
finally { try { if (ws) ws.close(); } catch {} try { if (child) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} await sleep(300); try { await rm(PROFILE, { recursive: true, force: true }); } catch {} try { await writeFile(path.join(OUT, 'sky_cloud_qa_log.txt'), captured.join('\n') + '\n', 'utf8'); } catch {} }
process.exit(process.exitCode || 0);

