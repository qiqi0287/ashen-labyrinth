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
  await ws.send('Page.navigate', { url: GAME_URL });

  await waitFor("window.__ashenReady === true", 'ashen game ready', 300000);
  await sleep(1500);
  console.log('READY');
  console.log('START_INFO', JSON.stringify(await evaluate("window.__ashen.getStats()")));
  console.log('DOORS', JSON.stringify(await evaluate("(() => { const d = window.__ashen.listDoors(); return { count: d.length, leaves: d.reduce((n,x)=>n+x.leaves,0), groups: d.reduce((o,x)=>{o[x.group]=(o[x.group]||0)+1;return o;},{}), missing: d.filter(x=>!x.leaves).map(x=>x.id) }; })()")));
  console.log('SHARDS', JSON.stringify(await evaluate('window.__ashen.listShards()')));
  await screenshot('game_qa_01_start.png');

  // Ch11 Bezier spell + Ch10 particles should compile and spawn through the real F key.
  await pressKey('KeyF', 'f', 70, 90);
  await sleep(170);
  console.log('SPELL', JSON.stringify(await evaluate("({spells: window.__ashen.getStats().spells, mode: window.__ashen.mode, attacking: window.__ashen.listDoors().length >= 0})")));
  await screenshot('game_qa_06_spell.png');
  await sleep(1250);

  // HUD and loader states.
  console.log('UI_STATE', JSON.stringify(await evaluate("(() => ({ loaderHidden: document.getElementById('loader').hidden, hudHidden: document.getElementById('hud').hidden, title: document.getElementById('objective-title').textContent, counter: document.getElementById('shard-counter').textContent, promptHidden: document.getElementById('prompt').hidden }))()")));

  // Pause / resume and the new left-side tab menu.
  await pressKey('Escape', 'Escape', 27, 100);
  await sleep(220);
  console.log('PAUSED', JSON.stringify(await evaluate("(() => { const tabs = Array.from(document.querySelectorAll('.pause-tab')).map((b) => b.textContent.trim()); const active = document.querySelector('.pause-tab.active'); return { mode: window.__ashen.mode, pauseHidden: document.getElementById('pause').hidden, tabs, active: active ? active.textContent.trim() : null, controlsHintCount: document.querySelectorAll('.controls-hint').length, panesVisible: Array.from(document.querySelectorAll('.pause-pane')).filter((p) => !p.hidden).map((p) => p.dataset.pausePane) }; })()")));
  await evaluate("document.querySelector('.pause-tab[data-pause-tab=controls]').click(); 'ok'");
  await sleep(120);
  console.log('PAUSE_CONTROLS', JSON.stringify(await evaluate("(() => { const p = document.querySelector('[data-pause-pane=controls]'); const text = p.innerText; return { hidden: p.hidden, hasAlt: text.includes('Alt'), hasMouseMove: text.includes('鼠标移动'), hasNoHold: text.includes('无需按住'), hasR: text.includes('白眼'), textLength: text.length }; })()")));
  await evaluate("document.querySelector('.pause-tab[data-pause-tab=display]').click(); 'ok'");
  await sleep(120);
  console.log('PAUSE_DISPLAY', JSON.stringify(await evaluate("(() => ({ hidden: document.querySelector('[data-pause-pane=display]').hidden, winOptions: Array.from(document.querySelectorAll('#pause-window-mode option')).map((o) => o.value), winValue: document.getElementById('pause-window-mode').value, qualityValue: document.getElementById('pause-quality').value, settings: window.__ashen.getSettings() }))()")));
  await pressKey('Escape', 'Escape', 27, 100);
  await sleep(200);
  console.log('RESUMED', JSON.stringify(await evaluate("({mode: window.__ashen.mode, pauseHidden: document.getElementById('pause').hidden})")));

  // Teleport to the west side of WD03, test closed-door collision + prompt + opening.
  await evaluate("window.__ashen.teleportBlender(28.4, 31.5); window.__ashen.setCamera(-Math.PI/2, 0.27, 5.2); 'ok'");
  await sleep(500);
  console.log('NEAR_DOOR', JSON.stringify(await evaluate("({prompt: window.__ashen.prompt(), nearest: window.__ashen.nearestDoor(), pos: window.__ashen.player})")));
  await keyDown('KeyW', 'w', 87);
  await sleep(900);
  await keyUp('KeyW', 'w', 87);
  const beforeOpen = await evaluate("window.__ashen.player");
  console.log('BLOCKED_BY_DOOR', JSON.stringify(beforeOpen));
  await holdKey('KeyE', 'e', 69, 80);
  await sleep(1000);
  await waitFor("(() => { const d = window.__ashen.listDoors().find(x=>x.id==='WD03'); return !!(d && d.open && d.raw >= 0.999); })()", 'WD03 fully open', 20000);
  console.log('DOOR_OPENED', JSON.stringify(await evaluate("(() => { const d = window.__ashen.listDoors().find(x=>x.id==='WD03'); return d ? {open:d.open, raw:d.raw, target:d.target} : null; })()")));
  await keyDown('KeyW', 'w', 87);
  await sleep(1400);
  await keyUp('KeyW', 'w', 87);
  const afterOpen = await evaluate("window.__ashen.player");
  console.log('PASSED_DOOR', JSON.stringify(afterOpen));
  await screenshot('game_qa_02_door_open.png');

  // Collect first shard by teleporting into the workshop.
  await evaluate("window.__ashen.teleportBlender(34.5, 31.5); 'ok'");
  await sleep(700);
  console.log('SHARD_1', JSON.stringify(await evaluate("({count: window.__ashen.getStats().shards, shards: window.__ashen.listShards()})")));
  await screenshot('game_qa_03_shard1.png');
  // Trial 2: the second core is on the top floor of the expanded Core Tower.
  await evaluate("window.__ashen.teleportBlender(48, 47.35, 8.4); 'ok'");
  await sleep(650);
  console.log('SHARD_2_TOWER', JSON.stringify(await evaluate("({count: window.__ashen.getStats().shards, shards: window.__ashen.listShards(), player: window.__ashen.player})")));
  await screenshot('game_qa_03b_tower_top_shard2.png');
  await evaluate("window.__ashen.teleportBlender(49.5, 10.5); 'ok'");
  await sleep(700);
  console.log('SHARDS_DONE', JSON.stringify(await evaluate("({count: window.__ashen.getStats().shards, target: window.__ashen.getTarget(), objective: document.getElementById('objective-title').textContent})")));
  await screenshot('game_qa_04_shards_done.png');

  // Evacuate through the south gate.
  await evaluate("window.__ashen.teleportBlender(48, 2.3); window.__ashen.setCamera(0, 0.3, 5.2); 'ok'");
  await sleep(500);
  console.log('AT_EVAC', JSON.stringify(await evaluate("({prompt: window.__ashen.prompt(), nearest: window.__ashen.nearestDoor(), pos: window.__ashen.player})")));
  await holdKey('KeyE', 'e', 69, 80);
  await waitFor("window.__ashen.mode === 'extracting'", 'extracting state', 10000);
  await sleep(300);
  console.log('EXTRACTING', JSON.stringify(await evaluate("({mode: window.__ashen.mode, winHidden: document.getElementById('win').hidden})")));
  await waitFor("window.__ashen.mode === 'won' && document.getElementById('win').hidden === false", 'win state', 30000);
  console.log('WIN', JSON.stringify(await evaluate("({mode: window.__ashen.mode, winHidden: document.getElementById('win').hidden, time: document.getElementById('win-time').textContent, shards: document.getElementById('win-shards').textContent, doors: document.getElementById('win-doors').textContent})")));
  await screenshot('game_qa_05_win.png');

  console.log('ISSUES', JSON.stringify(issues()));

  // Start screen -> game navigation smoke (new navigation, does not need full reload wait after title change).
  await ws.send('Page.navigate', { url: START_URL });
  await waitFor("document.readyState === 'complete' && !!document.getElementById('start-button')", 'start screen');
  await sleep(400);
  await evaluate("document.getElementById('start-button').click(); 'clicked'");
  await waitFor("document.getElementById('difficulty-modal') && !document.getElementById('difficulty-modal').hidden", 'difficulty modal', 5000);
  await evaluate("document.querySelector('#difficulty-modal [data-difficulty=\"normal\"]').click(); 'chosen'");
  await waitFor("document.readyState === 'complete' && location.pathname.includes('/game/play') && location.search.includes('difficulty=normal')", 'navigated to play', 180000);
  await waitFor("window.__ashenReady === true", 'game ready after start click', 300000);
  console.log('START_TO_PLAY', await evaluate("location.pathname"));
  await ws.send('Page.navigate', { url: GAME_URL });
  await waitFor("window.__ashenReady === true && window.__ashen.mode === 'playing'", 'QA pointer-lock bypass game ready', 300000);
  await sleep(500);
  console.log('QA_BYPASS', JSON.stringify(await evaluate("({ pointerLockUnavailable: window.__ashen.pointerLockUnavailable, veilHidden: document.getElementById('lock-veil').hidden })")));

  // --- New systems: scaled map, Z view, distance HUD, chests, inventory, stairs, high chest ---
  console.log('HUD_MUST_HAVE', JSON.stringify(await evaluate("({score: document.getElementById('score-counter').textContent, timer: document.getElementById('timer').textContent, distance: document.getElementById('objective-distance').textContent, weapon: document.getElementById('weapon-name').textContent, hotbarSlots: document.querySelectorAll('#hotbar .hotbar-slot').length, viewMode: window.__ashen.viewMode})")));
  console.log('WORLD_FEATURES', JSON.stringify(await evaluate("(() => { const s = window.__ashen.getStats(); return { torches: s.torches, ivyLeaves: s.ivyLeaves, wallTextures: s.wallTextures, solids: s.solids, chests: window.__ashen.listChests().length }; })()")));

  // Click-pick the second core from the top floor of the Core Tower (3D pick range).
  await evaluate("window.__ashen.teleportBlender(48, 46.625, 8.4); window.__ashen.aimFirstPersonAt3D([96, 9.65, -96]); 'ok'");
  await sleep(950);
  console.log('PICK_VIEW_TOP', JSON.stringify(await evaluate("({player: window.__ashen.player, target: window.__ashen.getTarget(), shards: window.__ashen.listShards()})")));
  const pickInfo = await evaluate("(() => { const p = window.__ashen.projectShard(1); return { point: p, prompt: window.__ashen.prompt(), stats: window.__ashen.getStats() }; })()");
  console.log('PICK_TARGET', JSON.stringify(pickInfo));
  await screenshot('game_qa_08_pick_before.png');
  if (pickInfo.point && pickInfo.point.x > 0 && pickInfo.point.y > 0) {
    const px = pickInfo.point.x, py = pickInfo.point.y;
    await ws.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: px, y: py, button: 'left', clickCount: 1 });
    await ws.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: px, y: py, button: 'left', clickCount: 1 });
    await sleep(700);
    console.log('PICK_AFTER', JSON.stringify(await evaluate("({shards: window.__ashen.getStats().shards, score: window.__ashen.getStats().score, scoreHud: document.getElementById('score-counter').textContent})")));
  } else {
    console.log('PICK_TARGET_MISSING');
  }
  await screenshot('game_qa_09_pick_after.png');

  // Treasure chest with real E key; capture the gold glow just after opening.
  await evaluate("window.__ashen.teleportBlender(21.0, 66.1); window.__ashen.aimFirstPersonAt([21.0, 70.0, 1.0]); 'ok'");
  await sleep(550);
  console.log('NEARBY_CHEST_PROMPT', JSON.stringify(await evaluate("({prompt: window.__ashen.prompt(), promptHidden: document.getElementById('prompt').hidden, promptText: document.getElementById('prompt-text').textContent})")));
  await evaluate("window.__ashen.aimFirstPersonAt([21.0, 67.4, 0.72]); 'ok'");
  await sleep(550);
  console.log('CHEST_NEAR', JSON.stringify(await evaluate("({prompt: window.__ashen.prompt(), chests: window.__ashen.listChests(), popupHidden: document.getElementById('loot-popup').hidden})")));
  await screenshot('game_qa_18_chest_closed.png');
  await pressKey('KeyE', 'e', 69, 80);
  await sleep(180);
  await screenshot('game_qa_10_chest_glow.png');
  await sleep(750);
  console.log('CHEST_AFTER', JSON.stringify(await evaluate("({chests: window.__ashen.listChests().map(c => ({id:c.id, opened:c.opened, lootGiven:c.lootGiven, y:c.world.y})), inventory: window.__ashen.getInventory(), hotbarSelected: window.__ashen.getStats().selected, popupHidden: document.getElementById('loot-popup').hidden, popupText: document.getElementById('loot-popup').innerText})")));
  await screenshot('game_qa_19_chest_open.png');

  // Hotbar selection, unlimited stacks, 3x4 backpack UI, R-use and white-eye x-ray.
  await pressKey('Digit2', '2', 50, 80);
  await sleep(220);
  console.log('HOTBAR_SELECT', JSON.stringify(await evaluate("window.__ashen.getInventory()")));
  await evaluate("window.__ashen.giveItem('white_eye', 400); 'ok'");
  await sleep(240);
  console.log('INVENTORY_STACKS', JSON.stringify(await evaluate("window.__ashen.getInventory()")));
  await pressKey('Digit1', '1', 49, 80);
  await sleep(150);
  await pressKey('KeyR', 'r', 82, 80);
  await sleep(300);
  await pressKey('KeyB', 'b', 66, 80);
  await sleep(300);
  console.log('BACKPACK_OPEN', JSON.stringify(await evaluate("(() => { const items = document.querySelectorAll('#backpack-items .inventory-slot'); return { mode: window.__ashen.mode, hidden: document.getElementById('backpack').hidden, gridCells: items.length, filledCells: document.querySelectorAll('#backpack-items .inventory-slot:not(.empty)').length, hotbarCells: document.querySelectorAll('#backpack-hotbar .inventory-slot').length, badge: document.getElementById('backpack-toggle-badge').textContent, bagUsed: window.__ashen.getInventory().bagUsed }; })()")));
  await screenshot('game_qa_11_backpack.png');
  await pressKey('KeyB', 'b', 66, 80);
  await sleep(300);
  console.log('XRAY_ACTIVE', JSON.stringify(await evaluate("({ inventory: window.__ashen.getInventory(), xray: window.__ashen.getXrayState(), statusHidden: document.getElementById('xray-status').hidden, statusText: document.getElementById('xray-status').innerText.trim() })")));
  await screenshot('game_qa_15_whiteeye.png');
  await evaluate("window.__ashen.setXrayRemaining(1); 'ok'");
  await sleep(1450);
  console.log('XRAY_EXPIRED', JSON.stringify(await evaluate("({ xray: window.__ashen.getXrayState(), statusHidden: document.getElementById('xray-status').hidden, mode: window.__ashen.mode })")));
  await pressKey('Digit1', '1', 49, 80);
  await sleep(150);
  console.log('BACKPACK_CLOSE', JSON.stringify(await evaluate("({mode: window.__ashen.mode, inventory: window.__ashen.getInventory()})")));

  // Z first / third person toggle.
  await pressKey('KeyZ', 'z', 90, 80);
  await sleep(350);
  console.log('VIEW_FIRST', JSON.stringify(await evaluate("({viewMode: window.__ashen.viewMode, bodyFirst: document.body.classList.contains('view-first'), player: window.__ashen.player, camera: { x: window.__ashen.camera.position.x, y: window.__ashen.camera.position.y, z: window.__ashen.camera.position.z }})")));
  await screenshot('game_qa_12_view_first.png');
  await pressKey('KeyZ', 'z', 90, 80);
  await sleep(250);
  console.log('VIEW_THIRD', JSON.stringify(await evaluate("({viewMode: window.__ashen.viewMode, bodyFirst: document.body.classList.contains('view-first')})")));

  // Climb the stair ramp to the raised platform and open the elevated chest.
  await evaluate("window.__ashen.teleportBlender(66.65, 18.45); window.__ashen.setCamera(-Math.PI/2, 0.27, 5.6); 'ok'");
  await sleep(450);
  await holdKey('KeyW', 'w', 87, 3600);
  await sleep(450);
  console.log('STAIRS_TOP', JSON.stringify(await evaluate("({player: window.__ashen.player, mode: window.__ashen.mode, highChest: window.__ashen.listChests().find(c => c.id === 'chest_high')})")));
  await screenshot('game_qa_13_platform.png');
  await pressKey('KeyE', 'e', 69, 80);
  await sleep(750);
  console.log('HIGH_CHEST_AFTER', JSON.stringify(await evaluate("({highChest: window.__ashen.listChests().find(c => c.id === 'chest_high'), inventory: window.__ashen.getInventory(), prompt: window.__ashen.prompt()})")));

  // Building collision: the Muster Yard davit/container footprint must block movement.
  await evaluate("window.__ashen.teleportBlender(73.7, 17.6); window.__ashen.setCamera(0, 0.27, 5.6); 'ok'");
  await sleep(450);
  const beforeBlock = await evaluate("window.__ashen.player");
  await holdKey('KeyW', 'w', 87, 2300);
  await sleep(250);
  const afterBlock = await evaluate("window.__ashen.player");
  console.log('LANDMARK_BLOCK', JSON.stringify({ before: beforeBlock, after: afterBlock, blocked: afterBlock.z > -38.1 }));

  // One wall torch view.
  const torchView = await evaluate("(() => { const list = window.__ashen.listTorches(); if (!list.length) return null; const t = list[0]; const px = t.x + t.nx * 3.2; const pz = t.z + t.nz * 3.2; const yaw = Math.atan2(t.nx, t.nz); window.__ashen.teleportBlender(px / 2, -pz / 2); window.__ashen.setCamera(yaw, 0.10, 6.2); return { count: list.length, torch: t, player: { x: px, z: pz }, yaw }; })()");
  console.log('TORCH_VIEW', JSON.stringify(torchView));
  await sleep(650);
  await screenshot('game_qa_14_torch.png');

  await evaluate("window.__ashen.setTimeLeft(0.15); 'ok'");
  await sleep(950);
  console.log('LOSE_STATE', JSON.stringify(await evaluate("({mode: window.__ashen.mode, loseHidden: document.getElementById('lose').hidden, timer: document.getElementById('timer').textContent, score: document.getElementById('lose-score').textContent, shards: document.getElementById('lose-shards').textContent, doors: document.getElementById('lose-doors').textContent})")));
  await screenshot('game_qa_07_lose.png');

  await evaluate("document.getElementById('retry-button').click(); 'clicked'");
  await waitFor("window.__ashenReady === true && window.__ashen.mode === 'playing' && window.__ashen.getStats().score === 0", 'fresh run after retry', 300000);
  await sleep(500);
  console.log('RETRY_STATE', JSON.stringify(await evaluate("({mode: window.__ashen.mode, score: window.__ashen.getStats().score, shards: window.__ashen.getStats().shards, timeLeft: Math.round(window.__ashen.getStats().timeLeft), viewMode: window.__ashen.viewMode})")));

  // Settings persistence: default first-person + sensitivity/quality are read on start.
  await evaluate("localStorage.setItem('ashen.settings', JSON.stringify({ defaultView: 'first', sensitivity: 1.5, quality: 'balanced', windowMode: 'windowed' })); 'saved'");
  await evaluate("location.reload(); 'reloading'");
  await sleep(900);
  await waitFor("window.__ashenReady === true && window.__ashen.mode === 'playing'", 'fresh run after settings reload', 300000);
  await sleep(350);
  console.log('SETTINGS_APPLIED', JSON.stringify(await evaluate("({viewMode: window.__ashen.viewMode, bodyFirst: document.body.classList.contains('view-first'), playerVisualHidden: window.__ashen.getCharacter().visualVisible === false})")));
  // Final system checks: lighting, character/animation selection, new chests, colliders, aim prompt, 360-degree first-person turn.
  console.log('FINAL_SYSTEMS', JSON.stringify(await evaluate("({ character: window.__ashen.getCharacter(), lighting: window.__ashen.getLightingInfo(), animations: window.__ashen.getAnimationInfo(), colliders: window.__ashen.getColliderSummary(), chests: window.__ashen.listChests().map((c) => c.id), controlsHintCount: document.querySelectorAll('.controls-hint').length })")));
  await evaluate("window.__ashen.teleportBlender(21.0, 66.2); window.__ashen.setCamera(0, 0.25, 5.4); 'ok'");
  await sleep(380);
  await evaluate("window.__ashen.setView('third'); window.__ashen.aimFirstPersonAt([21, 67.4, 0.9]); 'ok'");
  await sleep(400);
  console.log('AIM_PROMPT', JSON.stringify(await evaluate("({ prompt: window.__ashen.prompt(), promptHidden: document.getElementById('prompt').hidden, skillHidden: document.getElementById('prompt-skill').hidden, viewMode: window.__ashen.viewMode })")));
  await screenshot('game_qa_16_aim_prompt.png');
  const lookBefore = await evaluate("({ angles: window.__ashen.getViewAngles(), forward: window.__ashen.getCameraForward(), sensitivity: window.__ashen.getSettings().sensitivity })");
  const turnStep = (2 * Math.PI) / (0.0026 * lookBefore.sensitivity) / 4;
  await evaluate("(() => { for (let i = 0; i < 4; i++) window.__ashen.look(" + turnStep + ", 0); return 'turned'; })()");
  await sleep(180);
  const lookAfter = await evaluate("({ angles: window.__ashen.getViewAngles(), forward: window.__ashen.getCameraForward() })");
  const lookDot = Math.max(-1, Math.min(1, lookBefore.forward.x * lookAfter.forward.x + lookBefore.forward.y * lookAfter.forward.y + lookBefore.forward.z * lookAfter.forward.z));
  console.log('TURN_360', JSON.stringify({ requestedDeg: 360, yawBefore: lookBefore.angles.yaw, yawAfter: lookAfter.angles.yaw, forwardDot: lookDot }));
  // Door-sealed armories: only the two armory shutters should remain as entrances.
  console.log('SEALED_ROOMS', JSON.stringify(await evaluate("window.__ashen.getSealedRooms()")));
  await evaluate("window.__ashen.teleportBlender(22.0, 70.3); window.__ashen.aimFirstPersonAt([27, 73.4, 1.8]); 'ok'");
  await sleep(400);
  await screenshot('game_qa_17_sealed_armory.png');
  console.log('SEALED_COLLISION', JSON.stringify(await evaluate("(() => { const mid = (k) => { const [t, i, j] = k.split(':'); const ix = Number(i), iy = Number(j); return t === 'v' ? [ix * 3, (iy + 0.5) * 3] : [(ix + 0.5) * 3, iy * 3]; }; return window.__ashen.getSealedRooms().map((r) => { const seals = r.sealEdges.map((k) => ({ edge: k, canStand: window.__ashen.canStandAtBlender(...mid(k)) })); const doorPoint = mid(r.doorEdge); const doorClosedCanStand = window.__ashen.canStandAtBlender(...doorPoint); const doorOpened = window.__ashen.openDoor(r.doorId, true, true); const doorOpenCanStand = window.__ashen.canStandAtBlender(...doorPoint); return { zone: r.zone, doorId: r.doorId, sealEdges: seals, doorClosedCanStand, doorOpened, doorOpenCanStand, visualWalls: r.visualWalls }; }); })()")));
  console.log('PASS_THROUGH_DOORS', JSON.stringify(await evaluate("({ doors: window.__ashen.listDoors().filter((d) => d.passThrough), gateSeals: window.__ashen.getGateSeals(), loot: window.__ashen.getLootData(), lighting: window.__ashen.getLightingInfo(), torchCount: window.__ashen.listTorches().length })")));
  await evaluate("window.__ashen.teleportBlender(30.0, 71.2); 'ok'");
  await sleep(350);
  await pressKey('KeyE', 'e', 69, 80);
  await sleep(400);
  console.log('NEW_CHEST', JSON.stringify(await evaluate("({ chest: window.__ashen.listChests().find((c) => c.id === 'chest_armory_nw'), bagUsed: window.__ashen.getInventory().bagUsed, mode: window.__ashen.mode })")));
  console.log('FINAL_ISSUES', JSON.stringify(issues()));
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
  try { await rm(PROFILE, { recursive: true, force: true }); } catch {}
}
process.exit(process.exitCode || 0);
