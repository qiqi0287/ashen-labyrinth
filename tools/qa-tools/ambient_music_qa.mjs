// Global ambient music QA: four pages, first-gesture start, loop, mute key, cross-page offset, chase ducking.
// Run from project root: node tools/qa-tools/ambient_music_qa.mjs
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROJECT = 'D:/软件工程设计/3D-Game-TermProject';
const OUT = path.join(PROJECT, 'docs', 'game');
const PORT = 9349;
const PROFILE = path.join(process.env.TEMP || 'C:/Users/qiqi/AppData/Local/Temp', 'ashen-ambient-qa-' + Date.now());
const ASHEN_BASE = process.env.ASHEN_BASE_URL || 'http://127.0.0.1:8123';
const URLS = {
  start: ASHEN_BASE + '/game/',
  characters: ASHEN_BASE + '/game/characters/',
  monsters: ASHEN_BASE + '/game/monsters/',
  play: ASHEN_BASE + '/game/play/?qa',
};
const qaLogLines = [];
const originalLog = console.log.bind(console);
const originalError = console.error.bind(console);
console.log = (...args) => { const line = args.map((a) => typeof a === 'string' ? a : JSON.stringify(a)).join(' '); qaLogLines.push(line); originalLog(...args); };
console.error = (...args) => { const line = args.map((a) => typeof a === 'string' ? a : JSON.stringify(a)).join(' '); qaLogLines.push('[stderr] ' + line); originalError(...args); };
const checks = [];
let failed = 0;
function check(name, ok, detail) {
  checks.push({ name, ok: !!ok });
  if (!ok) failed += 1;
  console.log((ok ? 'CHECK PASS ' : 'CHECK FAIL ') + name + (detail === undefined ? '' : ' ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))));
}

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


async function getAmbient() {
  return await evaluate('window.AshenAmbient ? window.AshenAmbient.getInfo() : null');
}
async function goto(url, label) {
  await ws.send('Page.navigate', { url });
  await waitFor("document.readyState !== 'loading' && !!window.AshenAmbient", label + ' ambient manager', 90000);
  await waitFor("window.AshenAmbient && window.AshenAmbient.getInfo().ready === true", label + ' music decoded', 120000);
}
async function gestureClick() {
  // A real pointer click is the canonical user-activation gesture in headless Edge.
  await ws.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 1200, y: 820, button: 'left', clickCount: 1 });
  await ws.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 1200, y: 820, button: 'left', clickCount: 1 });
  await sleep(120);
}
async function pressM() {
  await keyDown('KeyM', 'm', 77);
  await sleep(90);
  await keyUp('KeyM', 'm', 77);
}
async function waitStart(label) {
  await waitFor("window.AshenAmbient && window.AshenAmbient.getInfo().started === true && window.AshenAmbient.getInfo().contextState === 'running'", label + ' started', 30000);
  await sleep(850);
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

  // --- start menu: autoplay stays suspended until a gesture, then source starts ---
  await goto(URLS.start, 'start');
  const before0 = await getAmbient();
  console.log('START_BEFORE_GESTURE', JSON.stringify(before0));
  check('start page ambient manager ready', before0 && before0.ready);
  check('start page does not auto-start before a user gesture', before0 && before0.started === false && before0.gestureSeen === false);
  check('ambient track is a 60-second loop', before0 && Math.abs(before0.duration - 60) < 0.05 && before0.loop === true, before0 && before0.duration);
  await gestureClick();
  await waitStart('start');
  const start1 = await getAmbient();
  console.log('START_PLAYING', JSON.stringify(start1));
  check('first gesture starts ambient playback', start1.started === true && start1.contextState === 'running');
  check('start page gain fades toward base volume', start1.targetGain === start1.baseVolume && start1.currentGain > 0.1, { target: start1.targetGain, current: start1.currentGain });
  const off1 = start1.offset;
  await sleep(1500);
  const start2 = await getAmbient();
  check('ambient offset advances while playing', start2.offset !== off1, { from: off1, to: start2.offset });
  // Mute / unmute with M.
  await pressM();
  await sleep(650);
  const muted = await getAmbient();
  console.log('START_MUTED', JSON.stringify(muted));
  check('M mutes global music', muted.muted === true && muted.targetGain === 0, { muted: muted.muted, target: muted.targetGain });
  check('mute state is persisted', await evaluate("localStorage.getItem('ashen.ambient.muted') === '1'"));
  await pressM();
  await sleep(750);
  const unmuted = await getAmbient();
  check('M unmutes global music', unmuted.muted === false && unmuted.targetGain === unmuted.baseVolume, { muted: unmuted.muted, target: unmuted.targetGain });
  const savedOffset = unmuted.offset;

  // --- character preview: same global manager, restores position from sessionStorage ---
  await goto(URLS.characters, 'characters');
  const chars0 = await getAmbient();
  console.log('CHARACTERS_BEFORE_GESTURE', JSON.stringify(chars0));
  check('character preview has ambient manager', chars0 && chars0.ready === true);
  check('position is carried across character page navigation', Math.abs(chars0.offset - savedOffset) < 3.0, { savedOffset, newOffset: chars0.offset });
  await gestureClick();
  await waitStart('characters');
  const chars1 = await getAmbient();
  check('character preview starts ambient after gesture', chars1.started === true && chars1.contextState === 'running');

  // --- monster archive ---
  await goto(URLS.monsters, 'monsters');
  const monsters0 = await getAmbient();
  console.log('MONSTERS_BEFORE_GESTURE', JSON.stringify(monsters0));
  check('monster archive has ambient manager', monsters0 && monsters0.ready === true);
  await gestureClick();
  await waitStart('monsters');
  const monsters1 = await getAmbient();
  check('monster archive starts ambient after gesture', monsters1.started === true && monsters1.contextState === 'running');

  // --- gameplay: GameAudio chase music should duck ambient, then restore it ---
  await goto(URLS.play, 'play');
  await waitFor("window.__ashenReady === true && window.__ashen && window.__ashen.mode === 'playing'", 'game ready', 300000);
  const play0 = await getAmbient();
  console.log('PLAY_BEFORE_GESTURE', JSON.stringify(play0));
  check('gameplay has ambient manager', play0 && play0.ready === true);
  await gestureClick();
  await waitStart('play');
  const play1 = await getAmbient();
  console.log('PLAY_PLAYING', JSON.stringify(play1));
  check('gameplay starts ambient after gesture', play1.started === true && play1.contextState === 'running');
  const chaseOn = await evaluate("(async () => { const m = await import(new URL('./audio.js', location.href).href); m.setChaseMusic(true); return { audio: window.__ashen.getAudioInfo(), ambient: window.AshenAmbient.getInfo() }; })()");
  await sleep(700);
  const ducked = await getAmbient();
  console.log('CHASE_ON', JSON.stringify({ chaseOn, ambient: ducked }));
  check('setChaseMusic(true) marks chase requested', chaseOn && chaseOn.audio && chaseOn.audio.chaseRequested === true);
  check('chase music ducks the ambient bus', ducked.ducked === true && ducked.targetGain === ducked.duckVolume, { ducked: ducked.ducked, target: ducked.targetGain });
  const chaseOff = await evaluate("(async () => { const m = await import(new URL('./audio.js', location.href).href); m.setChaseMusic(false); return { audio: window.__ashen.getAudioInfo(), ambient: window.AshenAmbient.getInfo() }; })()");
  await sleep(700);
  const restored = await getAmbient();
  console.log('CHASE_OFF', JSON.stringify({ chaseOff, ambient: restored }));
  check('stopping chase restores the ambient volume', restored.ducked === false && restored.targetGain === restored.baseVolume, { ducked: restored.ducked, target: restored.targetGain });

  const allIssues = issues();
  console.log('ISSUES', JSON.stringify(allIssues));
  console.log('RESULTS', JSON.stringify({ checks: checks.length, failed, failedChecks: checks.filter((c) => !c.ok).map((c) => c.name) }));
  await writeFile(path.join(OUT, 'ambient_music_qa_log.txt'), qaLogLines.join('\n') + '\n', 'utf8');
  await writeFile(path.join(OUT, 'ambient_music_qa_report.json'), JSON.stringify({ generatedAt: new Date().toISOString(), checks, failed, issues: allIssues }, null, 2) + '\n', 'utf8');
  process.exitCode = failed || allIssues.length ? 1 : 0;
}
try { await main(); } catch (error) { console.error('QA_FAILED', error && error.stack ? error.stack : error); console.error('PAGE_ISSUES', JSON.stringify(ws ? issues() : [])); try { await writeFile(path.join(OUT, 'ambient_music_qa_log.txt'), qaLogLines.join('\n') + '\n', 'utf8'); } catch {} process.exitCode = 1; }
finally { try { if (ws) ws.close(); } catch {} try { if (child) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} await sleep(300); try { await rm(PROFILE, { recursive: true, force: true }); } catch {} }
process.exit(process.exitCode || 0);
