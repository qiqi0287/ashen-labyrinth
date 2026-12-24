// 灰幕回廊 · 余烬试炼 headless QA（Edge CDP）
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROJECT = 'D:/软件工程设计/3D-Game-TermProject';
const OUT = path.join(PROJECT, 'docs', 'game');
const PORT = 9343;
const PROFILE = path.join(process.env.TEMP || 'C:/Users/qiqi/AppData/Local/Temp', 'ashen-game-cdp-' + Date.now());
const ASHEN_BASE = process.env.ASHEN_BASE_URL || 'http://127.0.0.1:8123';
const GAME_URL = ASHEN_BASE + '/game/play/?qa&monsters=1'; const LEGACY_GAME_URL = ASHEN_BASE + '/game/play/?qa';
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

const problems = [];
function check(ok, label, detail) {
  console.log('CHECK', label, ok ? 'PASS' : 'FAIL', detail === undefined ? '' : detail);
  if (!ok) problems.push(label + (detail === undefined ? '' : ': ' + detail));
}
const s = (v) => JSON.stringify(v);
async function info(expression) { return evaluate(expression); }


const ARCHIVE_URL = ASHEN_BASE + '/game/monsters/?qa';
async function archiveMain() {
  await mkdir(OUT, { recursive: true });
  child = spawn(EDGE, [
    '--headless=new', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--enable-webgl', '--ignore-gpu-blocklist', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--window-size=1500,1000',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, 'about:blank'
  ], { stdio: 'ignore', windowsHide: true });
  let target = null;
  for (let i = 0; i < 80; i++) { try { const targets = await getTargets(); target = targets.find((t) => t.type === 'page'); if (target) break; } catch {} await sleep(500); }
  if (!target) throw new Error('Edge target not found');
  ws = new MiniWS(target.webSocketDebuggerUrl); await ws.connect();
  await ws.send('Runtime.enable'); await ws.send('Page.enable'); await ws.send('Log.enable');
  try { await ws.send('Emulation.setFocusEmulationEnabled', { enabled: true }); } catch {}
  await ws.send('Page.navigate', { url: ARCHIVE_URL });
  try { await ws.send('Page.bringToFront'); } catch {}
  await waitFor("window.__monsterArchive && window.__monsterArchive.ready === true", 'monster archive ready', 120000);
  await sleep(1200);

  const robot = await info("({ pageReady: window.__monsterArchive.ready, types: window.__monsterArchive.listTypes(), tabs: Array.from(document.querySelectorAll('.mon-tab')).map(b => ({ type: b.dataset.type, text: b.innerText, active: b.classList.contains('active') })), anim: Array.from(document.querySelectorAll('.mon-anim-btn')).map(b => b.innerText), info: window.__monsterArchive.getInfo(), title: document.title, sense: window.__monsterArchive.getSenseText(), traitNames: Array.from(document.querySelectorAll('.mon-trait strong')).map(e => e.textContent) })");
  console.log('ROBOT', s(robot));
  check(robot.pageReady === true && robot.info.modelLoaded === true && robot.info.typeId === 'robot_sentinel', 'archive opens with robot model', s({ typeId: robot.info.typeId, loaded: robot.info.modelLoaded }));
  check(robot.types.length === 3 && robot.tabs.length === 3 && robot.tabs.some((t) => t.type === 'robot_sentinel' && /×3/.test(t.text)) && robot.tabs.some((t) => t.type === 'ximang' && /×1/.test(t.text)) && robot.tabs.some((t) => t.type === 'xiyi' && /×1/.test(t.text)), 'archive tabs show three types and spawn counts', s(robot.tabs));
  check(robot.info.visionRangeM === 14 && robot.info.visionHalfAngleDeg === 35 && robot.info.sightMemoryS === 2, 'archive shows robot vision and memory data', s({ range: robot.info.visionRangeM, half: robot.info.visionHalfAngleDeg, memory: robot.info.sightMemoryS }));
  check(robot.info.animationClipNames.length >= 4 && robot.anim.length >= 4, 'robot clips and action buttons loaded', s({ clips: robot.info.animationClipNames, buttons: robot.anim }));
  await screenshot('archive_qa_robot.png');

  await info("window.__monsterArchive.setType('ximang')");
  await waitFor("window.__monsterArchive.ready === true && window.__monsterArchive.getInfo().typeId === 'ximang'", 'Ximang archive ready', 120000);
  await sleep(900);
  const ximang = await info("({ info: window.__monsterArchive.getInfo(), title: document.title, sense: window.__monsterArchive.getSenseText(), traitNames: Array.from(document.querySelectorAll('.mon-trait strong')).map(e => e.textContent), tabs: Array.from(document.querySelectorAll('.mon-tab')).map(b => ({ type: b.dataset.type, active: b.classList.contains('active') })), anim: Array.from(document.querySelectorAll('.mon-anim-btn')).map(b => b.innerText) })");
  console.log('XIMANG', s(ximang));
  check(ximang.info.typeId === 'ximang' && ximang.info.modelLoaded === true, 'Ximang archive model loaded', s({ loaded: ximang.info.modelLoaded, stats: ximang.info.modelStats }));
  check(ximang.info.ai === 'hearing' && ximang.info.hearingRangeM === 80 && ximang.info.hearingGraceS === 0.5, 'Ximang archive shows hearing data', s({ range: ximang.info.hearingRangeM, grace: ximang.info.hearingGraceS }));
  check(ximang.info.animationClipNames.includes('Walk') && ximang.info.animationClipNames.includes('Run') && ximang.info.animationClipNames.includes('Attack'), 'Ximang clips loaded', s(ximang.info.animationClipNames));
  check(/听觉|蒙眼/.test(ximang.sense.title + ' ' + ximang.sense.copy), 'Ximang sense section explains hearing and bandaged eyes', ximang.sense.title);
  check(ximang.info.modelStats.triangles > 10000 && ximang.info.modelStats.skinnedMeshes >= 1, 'Ximang model geometry statistics', s(ximang.info.modelStats));
  await screenshot('archive_qa_ximang.png');
  await info("window.__monsterArchive.setAnimation('capture'); 'ok'");
  await sleep(500);
  const ximAttack = await info("window.__monsterArchive.getInfo()");
  console.log('XIMANG_ATTACK_ANIM', s(ximAttack));
  check(ximAttack.activeSlot === 'capture', 'Ximang attack animation can be previewed', ximAttack.activeSlot);
  await screenshot('archive_qa_ximang_attack.png');

  await info("window.__monsterArchive.setType('xiyi')");
  await waitFor("window.__monsterArchive.ready === true && window.__monsterArchive.getInfo().typeId === 'xiyi'", 'Xiyi archive ready', 120000);
  await sleep(900);
  const xiyi = await info("({ info: window.__monsterArchive.getInfo(), title: document.title, sense: window.__monsterArchive.getSenseText(), traitNames: Array.from(document.querySelectorAll('.mon-trait strong')).map(e => e.textContent), anim: Array.from(document.querySelectorAll('.mon-anim-btn')).map(b => b.innerText) })");
  console.log('XIYI', s(xiyi));
  check(xiyi.info.typeId === 'xiyi' && xiyi.info.modelLoaded === true, 'Xiyi archive model loaded', s({ loaded: xiyi.info.modelLoaded, stats: xiyi.info.modelStats }));
  check(xiyi.info.ai === 'ghost' && Math.abs(xiyi.info.detectionRangeM - 17.33) < 0.02 && xiyi.info.lightExposureSeconds === 2 && xiyi.info.lightRespawnSeconds === 5, 'Xiyi archive shows detection and light data', s({ detection: xiyi.info.detectionRangeM, exposure: xiyi.info.lightExposureSeconds, respawn: xiyi.info.lightRespawnSeconds }));
  check(xiyi.info.animationClipNames.includes('Float') && xiyi.info.animationClipNames.includes('Drift') && xiyi.info.animationClipNames.includes('Loom') && xiyi.info.animationClipNames.includes('Dispel'), 'Xiyi clips loaded', s(xiyi.info.animationClipNames));
  check(xiyi.info.modelStats.transparentMaterials >= 1, 'Xiyi mist material remains transparent', s(xiyi.info.modelStats));
  check(/核心/.test(xiyi.sense.copy) && xiyi.anim.includes('驱散'), 'Xiyi sense section and dispel button shown', s({ senseTitle: xiyi.sense.title, anim: xiyi.anim }));
  await screenshot('archive_qa_xiyi.png');
  await info("window.__monsterArchive.setAnimation('dispel'); 'ok'");
  await sleep(500);
  const xiyiDispel = await info("window.__monsterArchive.getInfo()");
  console.log('XIYI_DISPEL_ANIM', s(xiyiDispel));
  check(xiyiDispel.activeSlot === 'dispel', 'Xiyi dispel animation can be previewed', xiyiDispel.activeSlot);
  await screenshot('archive_qa_xiyi_dispel.png');

  await info("document.querySelector('.mon-tab[data-type=\"ximang\"]').click(); 'clicked'");
  await waitFor("window.__monsterArchive.ready === true && window.__monsterArchive.getInfo().typeId === 'ximang'", 'Ximang tab switch ready', 120000);
  await sleep(700);
  const tabbed = await info("({ info: window.__monsterArchive.getInfo(), activeTab: document.querySelector('.mon-tab.active')?.dataset.type || null })");
  console.log('TAB_CLICK', s(tabbed));
  check(tabbed.info.typeId === 'ximang' && tabbed.activeTab === 'ximang', 'clicking a type tab switches the archive', s(tabbed));

  console.log('ISSUES', s(issues()));
  console.log('SMOKE', problems.length ? 'FAIL' : 'PASS', s(problems));
}
archiveMain().catch((e) => { console.error('SMOKE_ERROR', e); console.error('PAGE_ISSUES', JSON.stringify(ws ? issues() : [])); process.exitCode = 1; }).finally(async () => { try { if (ws) ws.close(); } catch {} try { if (child) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} await sleep(300); try { await rm(PROFILE, { recursive: true, force: true }); } catch {} });
process.exit(process.exitCode || 0);
