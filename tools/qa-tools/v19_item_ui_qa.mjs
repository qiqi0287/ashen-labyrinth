// 灰幕回廊 · 余烬试炼 headless QA（Edge CDP）
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROJECT = 'D:/软件工程设计/3D-Game-TermProject';
const OUT = path.join(PROJECT, 'docs', 'game');
const PORT = 9344;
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


async function uiMain() {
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
  try { await ws.send('Emulation.setFocusEmulationEnabled', { enabled: true }); } catch {}
  await ws.send('Page.navigate', { url: GAME_URL });
  try { await ws.send('Page.bringToFront'); } catch {}
  await waitFor("window.__ashenReady === true && window.__ashen.mode === 'playing'", 'game ready', 300000);
  await sleep(700);

  const initial = await info("({ fl: window.__ashen.getFlashlightInfo(), inv: window.__ashen.getInventory(), pointerLockUnavailable: window.__ashen.pointerLockUnavailable, monsters: window.__ashen.getMonsterInfo().count })");
  console.log('INITIAL', s(initial));
  check(initial.monsters === 5, 'v1.9 game has five monsters', initial.monsters);
  await info("window.__ashen.setMonstersEnabled(false); 'monsters disabled for UI timing checks'");
  const lockUnavailable = initial.pointerLockUnavailable;

  async function clickCenter() {
    if (!lockUnavailable) await keyDown('AltLeft', 'Alt', 18);
    const x = 800, y = 500;
    await ws.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
    await ws.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    await ws.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
    if (!lockUnavailable) await keyUp('AltLeft', 'Alt', 18);
    await sleep(180);
  }

  const selected = await info("(() => { const A=window.__ashen; A.giveItem('flashlight', 1); const inv=A.getInventory(); const idx=inv.hotbar.findIndex((s) => s && s.id === 'flashlight'); A.selectHotbar(idx); return { idx, inv:A.getInventory(), fl:A.getFlashlightInfo(), alt:A.altCursor, lock:A.pointerLockUnavailable, mode:A.mode }; })()");
  console.log('FLASHLIGHT_SELECTED', s(selected));
  check(selected.idx === 0 && selected.fl.selected === true && selected.fl.batterySeconds === 20, 'flashlight starts selected with 20s battery', s(selected.fl));

  await clickCenter();
  const on1 = await info("({ fl: window.__ashen.getFlashlightInfo(), noise: window.__ashen.getNoiseInfo().seq, mode: window.__ashen.mode, alt: window.__ashen.altCursor, pointerLocked: window.__ashen.pointerLocked })");
  console.log('LEFT_CLICK_ON', s(on1));
  check(on1.fl.on === true && on1.fl.lightVisible === true && on1.fl.beamVisible === true && on1.fl.intensity > 0, 'left mouse toggles a selected flashlight on (real light on)', s(on1.fl));

  const drain = await info("(() => { const A=window.__ashen; A.advanceSimulation(2.0); return { fl:A.getFlashlightInfo(), noise:A.getNoiseInfo().seq }; })()");
  console.log('DRAIN_ON', s(drain));
  check(drain.fl.on === true && drain.fl.batterySeconds <= 18.15 && drain.fl.batterySeconds >= 17.7, 'battery drains while flashlight is on', drain.fl.batterySeconds);

  await clickCenter();
  const off1 = await info("({ fl: window.__ashen.getFlashlightInfo(), noise: window.__ashen.getNoiseInfo().seq })");
  console.log('LEFT_CLICK_OFF', s(off1));
  check(off1.fl.on === false && off1.fl.lightVisible === false && off1.fl.beamVisible === false && off1.fl.intensity === 0, 'left mouse toggles the flashlight off (light off)', s(off1.fl));
  check(off1.noise > drain.noise, 'flashlight toggle emits noise', off1.noise);
  const offBattery = await info("(() => { const A=window.__ashen; const b=A.getFlashlightInfo().batterySeconds; A.advanceSimulation(2.0); return { b, after:A.getFlashlightInfo().batterySeconds, fl:A.getFlashlightInfo() }; })()");
  console.log('DRAIN_OFF', s(offBattery));
  check(offBattery.fl.on === false && Math.abs(offBattery.after - offBattery.b) < 0.02, 'battery does not drain while flashlight is off', s({ before: offBattery.b, after: offBattery.after }));

  await clickCenter();
  const autoOff = await info("(() => { const A=window.__ashen; const before=A.getFlashlightInfo(); A.advanceSimulation(before.batterySeconds + 0.3); return { before, after:A.getFlashlightInfo(), mode:A.mode }; })()");
  console.log('AUTO_OFF', s(autoOff));
  check(autoOff.before.on === true && autoOff.after.on === false && autoOff.after.batterySeconds === 0, 'flashlight drains to 0 and switches off automatically', s(autoOff.after));
  check(autoOff.after.lightVisible === false && autoOff.after.beamVisible === false, 'depleted flashlight hides its lights');

  await clickCenter();
  const depletedClick = await info("window.__ashen.getFlashlightInfo()");
  console.log('DEPLETED_CLICK', s(depletedClick));
  check(depletedClick.on === false, 'a depleted selected flashlight cannot be switched on');

  const fresh = await info("(() => { const A=window.__ashen; const before=A.getFlashlightInfo(); A.giveItem('flashlight', 1); const inv=A.getInventory(); const idx=inv.hotbar.findIndex((s) => s && s.id === 'flashlight' && s.batterySeconds > 19); A.selectHotbar(idx); return { before, idx, fl:A.getFlashlightInfo(), inv:A.getInventory() }; })()");
  console.log('FRESH_FLASHLIGHT', s(fresh));
  check(fresh.idx >= 0 && fresh.fl.selected === true && fresh.fl.batterySeconds >= 19.99, 'a fresh flashlight can be selected from the hotbar', s(fresh.fl));
  const freshCountBefore = fresh.inv.counts.flashlight;

  await info("window.__ashen.setView('first'); window.__ashen.setLook(0, 0.27, 1.15); 'look away from world interactions'");
  await pressKey('KeyG', 'g', 71, 50);
  await sleep(180);
  const gDrop = await info("({ inv: window.__ashen.getInventory(), drops: window.__ashen.getDrops(), noise: window.__ashen.getNoiseInfo(), fl: window.__ashen.getFlashlightInfo() })");
  console.log('G_DROP', s({ inv: gDrop.inv.counts, drops: gDrop.drops, noiseTail: gDrop.noise.recent.slice(-2), fl: gDrop.fl }));
  check(Number(gDrop.inv.counts.flashlight || 0) === Number(freshCountBefore || 0) - 1, 'G quick-drops one selected flashlight', s({ before: freshCountBefore, after: gDrop.inv.counts.flashlight }));
  check(gDrop.drops.some((d) => d.itemId === 'flashlight' && !d.removed), 'quick-drop creates a world pickup', s(gDrop.drops.map((d) => ({ itemId: d.itemId, count: d.count, batterySeconds: d.batterySeconds }))));
  check(gDrop.noise.recent.some((entry) => entry.kind === 'drop'), 'dropping emits a noise event');

  await pressKey('KeyE', 'e', 69, 50);
  await sleep(220);
  const picked = await info("({ inv: window.__ashen.getInventory(), drops: window.__ashen.getDrops(), noiseTail: window.__ashen.getNoiseInfo().recent.slice(-2) })");
  console.log('PICKUP_DROP', s({ inv: picked.inv.counts, drops: picked.drops, noiseTail: picked.noiseTail }));
  check(Number(picked.inv.counts.flashlight || 0) === Number(freshCountBefore || 0), 'E picks up the dropped item again', s({ wanted: freshCountBefore, got: picked.inv.counts.flashlight }));
  check(!picked.drops.some((d) => d.itemId === 'flashlight' && !d.removed), 'picked-up drop is removed from the world');

  await pressKey('KeyB', 'b', 66, 50);
  await sleep(180);
  const invMode = await info("({ mode: window.__ashen.mode, backpackHidden: document.getElementById('backpack').hidden })");
  console.log('OPEN_BACKPACK', s(invMode));
  check(invMode.mode === 'inventory' && invMode.backpackHidden === false, 'B opens the backpack');

  const filled = await info("(() => { const A=window.__ashen; A.giveItem('flashlight', 3); A.giveItem('white_eye', 3); return { inv:A.getInventory(), bagSlots: document.querySelectorAll('#backpack-items .inventory-slot:not(.empty)').length, hotbarSlots: document.querySelectorAll('#backpack-hotbar .inventory-slot:not(.empty)').length }; })()");
  console.log('FILL_BACKPACK', s({ counts: filled.inv.counts, bagUsed: filled.inv.bagUsed, bagSlots: filled.bagSlots, hotbarSlots: filled.hotbarSlots }));
  check(filled.inv.bagUsed >= 2, 'backpack now contains items (including a bag stack)', s({ bagUsed: filled.inv.bagUsed, bagSlots: filled.bagSlots, hotbarSlots: filled.hotbarSlots }));
  await screenshot('v19_qa_backpack_items.png');

  const menuOpened = await info("(() => { const A = window.__ashen; const btn = Array.from(document.querySelectorAll('#backpack-items .inventory-slot')).find((b) => (b.getAttribute('aria-label') || '').includes('手电筒')); if (!btn) return { error: 'no flashlight in bag' }; const r = btn.getBoundingClientRect(); btn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 8, clientY: r.top + 8 })); const menu = document.getElementById('inventory-menu'); return { hidden: menu.hidden, title: document.getElementById('inventory-menu-title').textContent, before: A.getInventory(), drops: A.getDrops().length }; })()");
  console.log('RIGHT_CLICK_MENU', s({ hidden: menuOpened.hidden, title: menuOpened.title, drops: menuOpened.drops }));
  check(!!menuOpened && menuOpened.hidden === false && /手电筒/.test(menuOpened.title || ''), 'right-clicking a backpack item opens the drop menu', menuOpened && menuOpened.title);
  await screenshot('v19_qa_inventory_menu.png');
  const dropOne = await info("(() => { const A=window.__ashen; const btn=Array.from(document.querySelectorAll('#inventory-menu [data-action]')).find((b) => b.dataset.action === 'drop-one'); const title=document.getElementById('inventory-menu-title').textContent; if(!btn) return {error:'no drop-one'}; btn.click(); return { title, hidden: document.getElementById('inventory-menu').hidden, inv:A.getInventory(), drops:A.getDrops() }; })()");
  console.log('RIGHT_CLICK_DROP_ONE', s({ title: dropOne.title, hidden: dropOne.hidden, counts: dropOne.inv && dropOne.inv.counts, drops: dropOne.drops }));
  check(!!dropOne && dropOne.hidden === true, 'right-click drop menu closes after use');
  check(!!dropOne && dropOne.drops && dropOne.drops.some((d) => d.itemId === 'flashlight' && d.count === 1), 'right-click drop-one created a dropped flashlight');
  const beforeDrag = await info("({ counts: window.__ashen.getInventory().counts, drops: window.__ashen.getDrops().length, bagUsed: window.__ashen.getInventory().bagUsed })");
  const dragged = await info("(() => { const A = window.__ashen; const btn = Array.from(document.querySelectorAll('#backpack-items .inventory-slot')).find((b) => (b.getAttribute('aria-label') || '').includes('白眼')); if (!btn) return { error: 'no white_eye in bag' }; const zone = document.getElementById('backpack-drop-zone'); const dt = new DataTransfer(); for (const type of ['dragstart', 'dragenter', 'dragover', 'drop', 'dragend']) { const target = (type === 'dragstart' || type === 'dragend') ? btn : zone; target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt })); } return { inv:A.getInventory(), drops:A.getDrops(), zoneClass: zone.className }; })()");
  console.log('DRAG_DROP', s({ before: beforeDrag.counts, after: dragged.inv && dragged.inv.counts, drops: dragged.drops, zoneClass: dragged.zoneClass }));
  check(!!dragged && dragged.inv && Number(dragged.inv.counts.white_eye || 0) === 0, 'dragging the white-eye stack to the drop zone drops it', s(dragged.inv && dragged.inv.counts));
  check(!!dragged && dragged.drops && dragged.drops.some((d) => d.itemId === 'white_eye' && d.count === 3), 'drag-drop keeps the correct stack quantity', s(dragged.drops));
  check(!!dragged && dragged.zoneClass && !/drag-over/.test(dragged.zoneClass), 'drop zone highlight clears after drop');

  await pressKey('KeyB', 'b', 66, 50);
  await sleep(150);
  const closed = await info("({ mode: window.__ashen.mode, backpackHidden: document.getElementById('backpack').hidden })");
  console.log('CLOSE_BACKPACK', s(closed));
  check(closed.mode === 'playing' && closed.backpackHidden === true, 'B closes the backpack and resumes play');

  const coreTest = await info("(() => { const A=window.__ashen; const n=A.collectShard(0); return { n, inv:A.getInventory(), shard:A.listShards()[0] }; })()");
  console.log('CORE_COLLECT_FOR_UI', s({ shardCount: coreTest.n, counts: coreTest.inv.counts, bagUsed: coreTest.inv.bagUsed, shard: coreTest.shard && { collected: coreTest.shard.collected, position: coreTest.shard.position } }));
  check(!!coreTest.shard && coreTest.shard.collected === true && Number(coreTest.inv.counts.ember_core || 0) === 1, 'collected core becomes a real bag item when the hotbar is full', s({ counts: coreTest.inv.counts, bagUsed: coreTest.inv.bagUsed }));
  await pressKey('KeyB', 'b', 66, 50);
  await sleep(160);
  const coreDropped = await info("(() => { const A = window.__ashen; const btn = Array.from(document.querySelectorAll('#backpack-items .inventory-slot')).find((b) => (b.getAttribute('aria-label') || '').includes('余烬核心')); if (!btn) return { error: 'no core bag slot' }; const zone = document.getElementById('backpack-drop-zone'); const dt = new DataTransfer(); for (const type of ['dragstart', 'dragenter', 'dragover', 'drop', 'dragend']) { const target = (type === 'dragstart' || type === 'dragend') ? btn : zone; target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt })); } return { inv:A.getInventory(), shard:A.listShards()[0], drops:A.getDrops() }; })()");
  console.log('CORE_BAG_DRAG_DROP', s({ counts: coreDropped.inv && coreDropped.inv.counts, bagUsed: coreDropped.inv && coreDropped.inv.bagUsed, shard: coreDropped.shard && { collected: coreDropped.shard.collected, position: coreDropped.shard.position } }));
  check(!!coreDropped.shard && coreDropped.shard.collected === false && Number(coreDropped.inv && coreDropped.inv.counts.ember_core || 0) === 0, 'dragging a core from the bag restores it to the world', s(coreDropped.shard));
  await pressKey('KeyB', 'b', 66, 50);
  await sleep(150);

  const noiseSummary = await info("(() => { const n=window.__ashen.getNoiseInfo(); const kinds={}; for(const e of n.recent) kinds[e.kind]=(kinds[e.kind]||0)+1; return { seq:n.seq, kinds, recent:n.recent.slice(-6) }; })()");
  console.log('NOISE_SUMMARY', s(noiseSummary));
  check(noiseSummary.kinds.drop >= 3 && noiseSummary.kinds.flashlight_toggle >= 3, 'flashlight toggles and drops are recorded as noise', s(noiseSummary.kinds));
  await screenshot('v19_ui_inventory_after_drops.png');
  console.log('ISSUES', s(issues()));
  console.log('SMOKE', problems.length ? 'FAIL' : 'PASS', s(problems));
}
uiMain().catch((e) => { console.error('SMOKE_ERROR', e); console.error('PAGE_ISSUES', JSON.stringify(ws ? issues() : [])); process.exitCode = 1; }).finally(async () => { try { if (ws) ws.close(); } catch {} try { if (child) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} await sleep(300); try { await rm(PROFILE, { recursive: true, force: true }); } catch {} });
process.exit(process.exitCode || 0);
