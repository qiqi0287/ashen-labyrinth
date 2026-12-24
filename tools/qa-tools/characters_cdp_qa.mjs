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
const CHAR_URL = ASHEN_BASE + '/game/characters/';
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

async function main() {
  await mkdir(OUT, { recursive: true });
  child = spawn(EDGE, [
    '--headless=new', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--enable-webgl', '--ignore-gpu-blocklist', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--window-size=1600,1000',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, 'about:blank'
  ], { stdio: 'ignore', windowsHide: true });

  let target = null;
  for (let i = 0; i < 80; i++) {
    try {
      const targets = await getTargets();
      target = targets.find((t) => t.type === 'page');
      if (target) break;
    } catch {}
    await sleep(500);
  }
  if (!target) throw new Error('Edge remote debugging target not found');
  ws = new MiniWS(target.webSocketDebuggerUrl);
  await ws.connect();
  await ws.send('Runtime.enable');
  await ws.send('Page.enable');
  await ws.send('Log.enable');
  await ws.send('Page.navigate', { url: CHAR_URL });

  await waitFor("document.readyState === 'complete' && !!document.getElementById('avatar-dania')", 'characters page', 120000);
  await waitFor("window.__charactersReady === true", 'characters ready', 300000);
  await sleep(1200);
  console.log('CHAR_READY', JSON.stringify(await evaluate("({path: location.pathname, state: window.__characters.getState(), title: document.querySelector('.stage-label span')?.textContent, cards: document.querySelectorAll('.avatar-card').length, loadingHidden: document.getElementById('char-loading').hidden, avatarDania: !document.getElementById('avatar-dania').hidden, avatarRobot: !document.getElementById('avatar-robot').hidden})")));
  await screenshot('characters_qa_01_dania.png');

  await evaluate("document.querySelector('.avatar-card[data-character=robot]').click(); 'ok'");
  await sleep(1400);
  console.log('ROBOT_SELECTED', JSON.stringify(await evaluate("({state: window.__characters.getState(), title: document.querySelector('.stage-label span')?.textContent, selected: document.querySelector('.avatar-card.selected')?.dataset.character})")));
  await screenshot('characters_qa_02_robot.png');

  await evaluate("document.querySelector('.avatar-card[data-character=dania]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); 'ok'");
  await sleep(900);
  console.log('CUSTOM_OPEN', JSON.stringify(await evaluate("({state: window.__characters.getState(), customHidden: document.getElementById('custom-panel').hidden, listHidden: document.getElementById('character-list-panel').hidden, hint: document.getElementById('stage-hint').textContent})")));
  await screenshot('characters_qa_03_custom_dania.png');

  const rect = await evaluate("(() => { const r = document.querySelector('#char-canvas-wrap canvas').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()");
  await evaluate("window.__characters.setPaused(true); 'paused'");
  // ---------------------------------------------------------- v4: parts, tools, cursor, eraser, undo/redo
  console.log('DANIA_RECORDS', JSON.stringify(await evaluate("({parts: Array.from(new Set(window.__characters.records().map(r => r.partLabel))), records: window.__characters.records().map(r => ({part: r.partLabel, mesh: r.meshName, material: r.materialName, index: r.materialIndex}))})")));
  console.log('TOOLS_UI', JSON.stringify(await evaluate("(() => { const q = (id) => document.getElementById(id); const b = q('brush-size'); return { toolLabels: ['tool-brush','tool-eraser','undo-paint','redo-paint'].map(id => q(id).textContent.trim()), buttonIcons: ['tool-brush','tool-eraser','undo-paint','redo-paint'].map(id => q(id).querySelectorAll('svg').length), undoDisabled: q('undo-paint').disabled, redoDisabled: q('redo-paint').disabled, brushMin: b.min, brushMax: b.max, brushValue: b.value, brushOut: q('brush-size-out').textContent, cursorStyle: getComputedStyle(q('tool-brush').closest('.char-app').querySelector('#char-canvas-wrap canvas')).cursor, cursorHidden: q('brush-cursor').hidden, partRule: document.querySelector('.paint-rule').textContent.slice(0, 80) }; })()")));
  await ws.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(rect.x + rect.w * 0.5), y: Math.round(rect.y + rect.h * 0.55), button: 'none', buttons: 0 });
  await sleep(350);
  console.log('BRUSH_CURSOR_DEFAULT', JSON.stringify(await evaluate("(() => { const c = document.getElementById('brush-cursor'); const s = window.__characters.getState(); const r = c.getBoundingClientRect(); return { hidden: c.hidden, width: c.style.width, height: c.style.height, left: Math.round(r.left), top: Math.round(r.top), overPart: c.classList.contains('is-over-part'), part: s.partReadout, stateSize: s.brushSize, stateCursor: s.cursorSize }; })()")));
  await evaluate("(() => { const b = document.getElementById('brush-size'); b.value = '120'; b.dispatchEvent(new Event('input', {bubbles:true})); return b.value; })()");
  await ws.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(rect.x + rect.w * 0.5), y: Math.round(rect.y + rect.h * 0.55), button: 'none', buttons: 0 });
  await sleep(220);
  console.log('BRUSH_CURSOR_BIG', JSON.stringify(await evaluate("(() => { const c = document.getElementById('brush-cursor'); const s = window.__characters.getState(); return { hidden: c.hidden, width: c.style.width, height: c.style.height, tool: s.tool, brushSize: s.brushSize, out: document.getElementById('brush-size-out').textContent }; })()")));
  console.log('PAINT_SAMPLES_BEFORE', JSON.stringify(await evaluate("(() => { const c = document.querySelector('.char-stage').getBoundingClientRect(); const x = c.left + c.width * 0.5, y = c.top + c.height * 0.55; return { center: window.__characters.sampleAt(x, y), records: window.__characters.getState() }; })()")));

  // Find a screen-space point on Hair next to a point on Face within 45 px, so the 120px brush circle spans both parts.
  const pair = await evaluate(`(() => {
    const stage = document.querySelector('.char-stage').getBoundingClientRect();
    const maxD = 45;
    const maxSteps = 2200;
    let fallback = null;
    let steps = 0;
    const regions = [
      { x0: 0.36, x1: 0.66, y0: 0.28, y1: 0.52, step: 8 },
      { x0: 0.30, x1: 0.80, y0: 0.05, y1: 0.85, step: 14 }
    ];
    for (const region of regions) {
      const startX = stage.left + stage.width * region.x0;
      const endX = stage.left + stage.width * region.x1;
      const startY = stage.top + stage.height * region.y0;
      const endY = stage.top + stage.height * region.y1;
      const step = region.step;
      const pts = [];
      for (let y = startY; y <= endY; y += step) {
        for (let x = startX; x <= endX; x += step) {
          if (++steps > maxSteps) break;
          const p = window.__characters.pickAt(x, y);
          if (!p) continue;
          for (const q of pts) {
            if (q.label === p.partLabel) continue;
            const d = Math.hypot(q.x - x, q.y - y);
            if (d > maxD) continue;
            const labs = [q.label, p.partLabel].sort().join('|');
            if (labs === '头发|面部五官') {
              const hair = p.partLabel === '头发' ? { x, y } : { x: q.x, y: q.y };
              const face = p.partLabel === '头发' ? { x: q.x, y: q.y } : { x, y };
              return { preferred: true, distance: d, center: { x: hair.x, y: hair.y, label: '头发', uv: (window.__characters.pickAt(hair.x, hair.y) || {}).uv }, other: { x: face.x, y: face.y, label: '面部五官', uv: (window.__characters.pickAt(face.x, face.y) || {}).uv }, steps };
            }
            if (!fallback) fallback = { preferred: false, distance: d, center: { x, y, label: p.partLabel }, other: { x: q.x, y: q.y, label: q.label }, steps };
          }
          pts.push({ x, y, label: p.partLabel });
        }
        if (steps > maxSteps) break;
      }
    }
    return fallback;
  })()`);
  console.log('PART_PAIR', JSON.stringify(pair));
  if (pair) {
    const px = Math.round(pair.center.x), py = Math.round(pair.center.y);
    await ws.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px, y: py, button: 'none', buttons: 0 });
    await sleep(200);
    await ws.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: px, y: py, button: 'left', clickCount: 1 });
    await ws.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: px, y: py, button: 'left', clickCount: 1 });
    await sleep(600);
    console.log('PART_ISOLATION', JSON.stringify(await evaluate("({ center: window.__characters.sampleAt(" + pair.center.x + "," + pair.center.y + "), other: window.__characters.sampleAt(" + pair.other.x + "," + pair.other.y + "), state: window.__characters.getState() })")));
    await screenshot('characters_qa_08_part_isolation.png');
    await evaluate("document.getElementById('undo-paint').click(); 'ok'");
    await sleep(350);
    console.log('UNDO_BUTTON', JSON.stringify(await evaluate("({ state: window.__characters.getState(), center: window.__characters.sampleAt(" + pair.center.x + "," + pair.center.y + "), other: window.__characters.sampleAt(" + pair.other.x + "," + pair.other.y + ") })")));
    await evaluate("document.getElementById('redo-paint').click(); 'ok'");
    await sleep(350);
    console.log('REDO_BUTTON', JSON.stringify(await evaluate("({ state: window.__characters.getState(), center: window.__characters.sampleAt(" + pair.center.x + "," + pair.center.y + "), other: window.__characters.sampleAt(" + pair.other.x + "," + pair.other.y + ") })")));
    await screenshot('characters_qa_09_redo.png');
    await evaluate("document.getElementById('tool-eraser').click(); 'ok'");
    await sleep(150);
    await ws.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px, y: py, button: 'none', buttons: 0 });
    await sleep(220);
    await ws.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: px, y: py, button: 'left', clickCount: 1 });
    await ws.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: px, y: py, button: 'left', clickCount: 1 });
    await sleep(550);
    console.log('ERASER_TOOL', JSON.stringify(await evaluate("({ state: window.__characters.getState(), center: window.__characters.sampleAt(" + pair.center.x + "," + pair.center.y + "), other: window.__characters.sampleAt(" + pair.other.x + "," + pair.other.y + ") })")));
    await screenshot('characters_qa_10_eraser.png');
    await evaluate("document.getElementById('undo-paint').click(); 'ok'");
    await sleep(300);
    console.log('ERASER_UNDO', JSON.stringify(await evaluate("({ state: window.__characters.getState(), center: window.__characters.sampleAt(" + pair.center.x + "," + pair.center.y + ") })")));
    await evaluate("document.getElementById('reset-paint').click(); 'ok'");
    await sleep(250);
    await evaluate("document.getElementById('tool-brush').click(); (() => { const b = document.getElementById('brush-size'); b.value = '28'; b.dispatchEvent(new Event('input', {bubbles:true})); })(); 'ok'");
    await sleep(250);
    console.log('AFTER_ISOLATION_RESET', JSON.stringify(await evaluate("window.__characters.getState()")));
  }
  await evaluate("window.__characters.setPaused(false); 'resumed'");

  // Real mouse paint at the centre of the stage.
  const cx = rect.x + rect.w * 0.5, cy = rect.y + rect.h * 0.5;
  console.log('CANVAS_RECT', JSON.stringify(rect), 'CLICK', Math.round(cx), Math.round(cy));
  await ws.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 });
  await ws.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', clickCount: 1 });
  await sleep(700);
  console.log('PAINT_AFTER_CENTER', JSON.stringify(await evaluate("({state: window.__characters.getState(), fallback: window.__characters.paintAt(" + Math.round(cx) + "," + Math.round(cy) + ")})")));
  await evaluate("document.querySelector('#palette-presets .palette-swatch[data-color=\"#9ad7ff\"]').click(); 'ok'");
  await ws.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx + 20, y: cy - 30, button: 'left', clickCount: 1 });
  await ws.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx + 20, y: cy - 30, button: 'left', clickCount: 1 });
  await sleep(500);
  console.log('PAINT_BLUE', JSON.stringify(await evaluate("({state: window.__characters.getState(), color: document.getElementById('paint-color').value})")));
  await screenshot('characters_qa_04_custom_painted.png');
  console.log('PRESET_UI', JSON.stringify(await evaluate("({ customizing: window.__characters.customizing, saveHidden: document.getElementById('save-preset').hidden, confirmHidden: document.getElementById('confirm-character').hidden, saveText: document.getElementById('save-preset').textContent.trim(), confirmText: document.getElementById('confirm-character').textContent.trim(), resetText: document.getElementById('reset-paint').textContent.trim(), note: document.getElementById('selected-character-note').textContent })")));
  await evaluate("document.getElementById('save-preset').click(); 'saved-click'");
  await waitFor("window.__characters.getState().savingPreset === false && window.__characters.getState().presetDirty === false", 'character preset saved', 20000);
  await sleep(300);
  console.log('PRESET_SAVED', JSON.stringify(await evaluate("(async () => ({ state: window.__characters.getState(), saved: await window.__characters.savedPresetInfo('dania'), saveHidden: document.getElementById('save-preset').hidden, avatarSrcLength: document.getElementById('avatar-dania').src.length }))()")));
  await screenshot('characters_qa_11_preset_saved.png');

  await evaluate("document.getElementById('reset-paint').click(); 'ok'");
  await sleep(400);
  console.log('PAINT_RESET', JSON.stringify(await evaluate("window.__characters.getState()")));
  await evaluate("document.getElementById('exit-custom').click(); 'ok'");
  await sleep(500);
  console.log('CUSTOM_EXIT', JSON.stringify(await evaluate("({state: window.__characters.getState(), customHidden: document.getElementById('custom-panel').hidden, listHidden: document.getElementById('character-list-panel').hidden})")));
  await waitFor("window.__characters.getState().restoringPreset === false", 'restore finished', 15000);
  await evaluate("document.getElementById('confirm-character').click(); 'confirmed'");
  await sleep(250);
  console.log('CONFIRM_DANIA', JSON.stringify(await evaluate("({ selected: window.__characters.getSelectedCharacter(), stored: localStorage.getItem('ashen.selectedCharacter'), note: document.getElementById('selected-character-note').textContent, cardClass: document.querySelector('.avatar-card[data-character=dania]').className, confirmHidden: document.getElementById('confirm-character').hidden })")));
  await screenshot('characters_qa_12_confirm_dania.png');

  // Robot painting uses generated UVs (RobotExpressive has no TEXCOORD_0).
  await evaluate("document.querySelector('.avatar-card[data-character=robot]').click(); 'ok'");
  await sleep(700);
  await evaluate("window.__characters.enterCustomize('robot'); 'ok'");
  await sleep(700);
  const rect2 = await evaluate("(() => { const r = document.querySelector('#char-canvas-wrap canvas').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()");
  const rx = rect2.x + rect2.w * 0.5, ry = rect2.y + rect2.h * 0.5;
  await evaluate("document.querySelector('#palette-presets .palette-swatch[data-color=\"#9ad7ff\"]').click(); 'ok'");
  await ws.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rx, y: ry, button: 'left', clickCount: 1 });
  await ws.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rx, y: ry, button: 'left', clickCount: 1 });
  await sleep(700);
  console.log('ROBOT_PAINT', JSON.stringify(await evaluate("({state: window.__characters.getState(), customHidden: document.getElementById('custom-panel').hidden})")));
  await screenshot('characters_qa_04b_robot_painted.png');
  await evaluate("document.getElementById('save-preset').click(); 'robot-save-click'");
  await waitFor("window.__characters.getState().savingPreset === false && window.__characters.getState().presetDirty === false", 'robot preset saved', 20000);
  await sleep(250);
  console.log('ROBOT_PRESET_SAVED', JSON.stringify(await evaluate("(async () => ({ state: window.__characters.getState(), saved: await window.__characters.savedPresetInfo('robot') }))()")));
  await screenshot('characters_qa_13_robot_preset_saved.png');
  await evaluate("document.getElementById('exit-custom').click(); 'ok'");
  await sleep(500);
  await waitFor("window.__characters.getState().restoringPreset === false", 'robot exit restore finished', 15000);
  await evaluate("document.getElementById('confirm-character').click(); 'robot-confirmed'");
  await sleep(250);
  console.log('CONFIRM_ROBOT', JSON.stringify(await evaluate("({ selected: window.__characters.getSelectedCharacter(), stored: localStorage.getItem('ashen.selectedCharacter'), note: document.getElementById('selected-character-note').textContent, cardClass: document.querySelector('.avatar-card[data-character=robot]').className })")));

  // Reload the preview: saved presets must be applied before the list thumbnails are shown.
  await ws.send('Page.navigate', { url: CHAR_URL });
  await waitFor("window.__charactersReady === true", 'characters ready after reload', 300000);
  await sleep(900);
  console.log('PRESET_RELOAD', JSON.stringify(await evaluate("(async () => ({ selected: localStorage.getItem('ashen.selectedCharacter'), dania: await window.__characters.savedPresetInfo('dania'), robot: await window.__characters.savedPresetInfo('robot'), active: window.__characters.activeId, daniaOverlaid: window.__characters.records().filter((r) => r.hasOverlay).length }))()")));
  await evaluate("window.__characters.selectCharacter('robot'); 'robot-preview'");
  await sleep(500);
  console.log('PRESET_RELOAD_ROBOT', JSON.stringify(await evaluate("({ active: window.__characters.activeId, overlaid: window.__characters.records().filter((r) => r.hasOverlay).length, state: window.__characters.getState() })")));
  await screenshot('characters_qa_14_preset_reload.png');

  // Start screen: four menu entries, settings / devnotes modals.
  await ws.send('Page.navigate', { url: START_URL });
  await waitFor("document.readyState === 'complete' && !!document.getElementById('start-button')", 'start screen', 120000);
  await sleep(800);
  console.log('START_MENU', JSON.stringify(await evaluate("(() => { const ids = ['start-button','preview-button','settings-button','devnotes-button']; return ids.map(id => { const el = document.getElementById(id); const r = el.getBoundingClientRect(); return { id, text: el.textContent.trim(), x: Math.round(r.left), y: Math.round(r.top) }; }); })()")));
  await screenshot('characters_qa_05_start_menu.png');
  await evaluate("document.getElementById('settings-button').click(); 'ok'");
  await sleep(350);
  console.log('SETTINGS_OPEN', JSON.stringify(await evaluate("({hidden: document.getElementById('settings-modal').hidden, title: document.getElementById('settings-title').textContent, view: document.getElementById('setting-view').value, sens: document.getElementById('setting-sensitivity').value, quality: document.getElementById('setting-quality').value, windowMode: document.getElementById('setting-window-mode') ? document.getElementById('setting-window-mode').value : null})")));
  await screenshot('characters_qa_06_settings.png');
  await evaluate("(() => { const s = document.getElementById('setting-view'); s.value = 'first'; s.dispatchEvent(new Event('change', {bubbles:true})); const r = document.getElementById('setting-sensitivity'); r.value = '1.5'; r.dispatchEvent(new Event('input', {bubbles:true})); const q = document.getElementById('setting-quality'); q.value = 'balanced'; q.dispatchEvent(new Event('change', {bubbles:true})); return JSON.parse(localStorage.getItem('ashen.settings')); })()").then((saved) => console.log('SETTINGS_SAVED', JSON.stringify(saved)));
  await evaluate("document.getElementById('settings-reset').click(); 'ok'");
  await sleep(150);
  console.log('SETTINGS_RESET', JSON.stringify(await evaluate("JSON.parse(localStorage.getItem('ashen.settings'))")));
  await evaluate("document.getElementById('settings-done').click(); 'ok'");
  await evaluate("document.getElementById('devnotes-button').click(); 'ok'");
  await sleep(300);
  console.log('DEVNOTES_OPEN', JSON.stringify(await evaluate("({hidden: document.getElementById('devnotes-modal').hidden, title: document.getElementById('devnotes-title').textContent, textLength: document.querySelector('.devnotes-content').textContent.length})")));
  await screenshot('characters_qa_07_devnotes.png');
  await evaluate("document.getElementById('devnotes-done').click(); 'ok'");

  // Game integration: confirmed robot and Dania presets (including saved paint) must drive the hero.
  await ws.send('Page.navigate', { url: GAME_URL });
  await waitFor("window.__ashenReady === true && window.__ashen.mode === 'playing'", 'game ready with robot selected', 300000);
  await sleep(1000);
  console.log('GAME_ROBOT', JSON.stringify(await evaluate("({ character: window.__ashen.getCharacter(), weaponDisplay: getComputedStyle(document.getElementById('weapon-panel')).display, animations: window.__ashen.getAnimationInfo(), viewMode: window.__ashen.viewMode })")));
  await screenshot('characters_qa_15_game_robot.png');

  await evaluate("localStorage.setItem('ashen.selectedCharacter','dania'); 'selected-dania'");
  await ws.send('Page.navigate', { url: GAME_URL });
  await waitFor("window.__ashenReady === true && window.__ashen.mode === 'playing'", 'game ready with Dania selected', 300000);
  await sleep(1000);
  console.log('GAME_DANIA', JSON.stringify(await evaluate("({ character: window.__ashen.getCharacter(), weaponDisplay: getComputedStyle(document.getElementById('weapon-panel')).display, animations: window.__ashen.getAnimationInfo(), viewMode: window.__ashen.viewMode })")));
  await screenshot('characters_qa_16_game_dania_saved.png');

  console.log('ISSUES', JSON.stringify(issues()));
}

try {
  await main();
} catch (error) {
  console.error('QA_FAILED', error && error.stack ? error.stack : error);
  console.error('PAGE_ISSUES', JSON.stringify(ws ? issues() : []));
  process.exitCode = 1;
} finally {
  try { if (ws) ws.close(); } catch {}
  try { if (child) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
  await sleep(400);
  process.exit(process.exitCode || 0);
}
