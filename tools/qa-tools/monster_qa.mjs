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

  console.log('START', s(await info("({ monsters: window.__ashen.getMonsterInfo(), audio: window.__ashen.getAudioInfo(), character: window.__ashen.getCharacter().id, stats: window.__ashen.getStats() })")));
  const initial = await info("({ m: window.__ashen.getMonsterInfo(), a: window.__ashen.getAudioInfo() })");
  check(initial.m.loaded === true && initial.m.count === 5 && initial.m.enabled === true, 'monster-system-loaded', s({ loaded: initial.m.loaded, count: initial.m.count, enabled: initial.m.enabled, error: initial.m.error }));
  const initialTypeCounts = {};
  for (const m of initial.m.monsters) initialTypeCounts[m.typeId] = (initialTypeCounts[m.typeId] || 0) + 1;
  const initialFansOk = initial.m.monsters.filter((m) => m.ai === 'sight').every((m) => m.fanVisible) && initial.m.monsters.filter((m) => m.ai !== 'sight').every((m) => !m.fanVisible);
  check(initial.m.monsters.every((m) => m.modelLoaded) && initialFansOk && initialTypeCounts.robot_sentinel === 3 && initialTypeCounts.ximang === 1 && initialTypeCounts.xiyi === 1, 'monster-models-and-fans-visible', s({ typeCounts: initialTypeCounts, models: initial.m.monsters.map((m) => ({ id: m.id, typeId: m.typeId, loaded: m.modelLoaded, fan: m.fanVisible })) }));

  // A trusted keydown unlocks the suspended AudioContext.
  await pressKey('KeyQ', 'q', 81, 30);
  await sleep(400);
  const audioUnlocked = await info("window.__ashen.getAudioInfo()");
  console.log('AUDIO_UNLOCK', s(audioUnlocked));

  // Park all five monsters more than 100 m from the Bell Court while the chest tests run.
  await info("window.__ashen.teleportBlender(21.0, 66.1); 'prep chest'");
  const cellSetupChest = await info(`(() => {
    const A = window.__ashen;
    const p = A.player;
    const cells = [];
    for (let cy = 0; cy < 32; cy++) for (let cx = 0; cx < 32; cx++) {
      const lx = (cx + 0.5) * 3, ly = (cy + 0.5) * 3;
      if (!A.canStandAtBlender(lx, ly, 0)) continue;
      const wx = lx * 2, wz = -ly * 2;
      cells.push({ cx, cy, lx, ly, wx, wz, d: Math.hypot(wx - p.x, wz - p.z) });
    }
    cells.sort((a, b) => a.d - b.d);
    window.__qaCells = cells;
    window.__qaPark = (except) => {
      const info = A.getMonsterInfo();
      const used = [];
      const out = [];
      for (let i = 0; i < info.monsters.length; i++) {
        if (i === except) continue;
        const c = cells.find((c) => c.d > 100 && !used.some((u) => u.cx === c.cx && u.cy === c.cy));
        if (!c) return { error: 'no far cell for ' + i, cells: cells.length };
        used.push(c);
        out.push({ index: i, ...A.debugPlaceMonster(i, c.lx, c.ly, 0, true) });
      }
      return { placed: out, maxDistance: cells.length ? cells[cells.length - 1].d : 0 };
    };
    return { count: cells.length, maxDistance: cells.length ? cells[cells.length - 1].d : 0 };
  })()`);
  const parkedForChest = await info("window.__qaPark(-1)");
  console.log('PARK_CHEST', s(parkedForChest));
  check(!!parkedForChest && !parkedForChest.error, 'all monsters parked far from the chest test area', parkedForChest && parkedForChest.error);

  // Open the real Bell Court chest. It uses an equal-weight one-pick loot table: 白眼 / 复活甲 /
  // 手电筒 weights 1 / 1 / 1 (each 1/3), still yielding exactly one item.
  const lootTable = await info("(() => { const d = window.__ashen.getLootData(); const t = d.tables.chest_default || {}; return { rollMode: d.rollMode, chanceUnit: d.chanceUnit, slots: (t.slots || []).map((x) => ({ slot: x.slot, item: x.item, chance: x.chance, reserved: !!x.reserved })) }; })()");
  console.log('CHEST_LOOT_TABLE', s(lootTable));
  const activeSlots = lootTable.slots.filter((x) => x.item);
  check(lootTable.rollMode === 'weighted_pick', 'chest-loot-uses-one-weighted-pick', s(lootTable.rollMode));
  const weightOf = (id) => Number((activeSlots.find((x) => x.item === id) || {}).chance);
  check(activeSlots.length === 3 && weightOf('white_eye') === 1 && weightOf('revive_armor') === 1 && weightOf('flashlight') === 1 && lootTable.chanceUnit === 'weight' && lootTable.rollMode === 'weighted_pick', 'white-eye-revive-armor-flashlight-weights-1-1-1', s({ activeSlots, chanceUnit: lootTable.chanceUnit }));
  check(lootTable.slots.filter((x) => x.reserved).length === 1, 'one-reserved-loot-slot-remains', s(lootTable.slots));
  await info("window.__ashen.teleportBlender(21.0, 66.1); window.__ashen.aimFirstPersonAt([21.0, 67.4, 0.72]); 'ok'");
  await sleep(650);
  const beforeChest = await info("window.__ashen.getInventory().counts");
  console.log('CHEST_PROMPT', s(await info("({ prompt: window.__ashen.prompt(), hidden: document.getElementById('prompt').hidden, inv: window.__ashen.getInventory().counts })")));
  await pressKey('KeyE', 'e', 69, 80);
  await sleep(1100);
  const chest = await info("({ inv: window.__ashen.getInventory().counts, popup: document.getElementById('loot-popup').innerText, chest: window.__ashen.listChests().find(c => c.id === 'chest_bell') })");
  const dropDelta = {};
  for (const [id, count] of Object.entries(chest.inv)) {
    const delta = Number(count) - Number(beforeChest[id] || 0);
    if (delta) dropDelta[id] = delta;
  }
  console.log('CHEST_LOOT', s({ ...chest, dropDelta }));
  check(chest.chest && chest.chest.opened && chest.chest.lootGiven, 'chest-opened-with-loot', s(chest.chest));
  const dropped = Object.entries(dropDelta);
  const allowedChestItems = ['white_eye', 'revive_armor', 'flashlight'];
  check(dropped.length === 1 && dropped[0][1] === 1 && allowedChestItems.includes(dropped[0][0]), 'chest-gives-exactly-one-of-the-three-items', s(dropDelta));
  const chestLabels = { white_eye: '白眼', revive_armor: '复活甲', flashlight: '手电筒' };
  const dropLabel = dropped[0] ? chestLabels[dropped[0][0]] : '道具';
  check(new RegExp(dropLabel).test(chest.popup || ''), 'loot-popup-matches-chest-drop', s({ dropLabel, popup: chest.popup }));
  await screenshot('monster_qa_01_chest_loot.png');
  // This QA's job is the monster/revive-armor branch. The chest roll now gives one of three
  // items; if it did not give revive armor, set up the branch deterministically with a debug grant.
  if (Number(chest.inv.revive_armor || 0) < 1) {
    await info("window.__ashen.giveItem('revive_armor', 1); 'granted revive armor for the monster branch'");
  }
  const preparedInventory = await info("window.__ashen.getInventory().counts");
  console.log('REVIVE_ARMOR_READY', s({ granted: Number(chest.inv.revive_armor || 0) < 1, inventory: preparedInventory }));
  check(Number(preparedInventory.revive_armor || 0) >= 1, 'revive-armor-available-for-monster-branch', s(preparedInventory));
  await sleep(2600); // let the TREASURE FOUND popup clear before the monster screenshots

  // Re-park the rest of the roster far from the robot test corridor, leaving robot 0 available.
  await info("window.__ashen.teleportBlender(24, 22.5); 'prep robot'");
  const cellSetupRobot = await info(`(() => {
    const A = window.__ashen;
    const p = A.player;
    const cells = [];
    for (let cy = 0; cy < 32; cy++) for (let cx = 0; cx < 32; cx++) {
      const lx = (cx + 0.5) * 3, ly = (cy + 0.5) * 3;
      if (!A.canStandAtBlender(lx, ly, 0)) continue;
      const wx = lx * 2, wz = -ly * 2;
      cells.push({ cx, cy, lx, ly, wx, wz, d: Math.hypot(wx - p.x, wz - p.z) });
    }
    cells.sort((a, b) => a.d - b.d);
    window.__qaCells = cells;
    window.__qaPark = (except) => {
      const info = A.getMonsterInfo();
      const used = [];
      const out = [];
      for (let i = 0; i < info.monsters.length; i++) {
        if (i === except) continue;
        const c = cells.find((c) => c.d > 100 && !used.some((u) => u.cx === c.cx && u.cy === c.cy));
        if (!c) return { error: 'no far cell for ' + i, cells: cells.length };
        used.push(c);
        out.push({ index: i, ...A.debugPlaceMonster(i, c.lx, c.ly, 0, true) });
      }
      return { placed: out, maxDistance: cells.length ? cells[cells.length - 1].d : 0 };
    };
    return { count: cells.length, maxDistance: cells.length ? cells[cells.length - 1].d : 0 };
  })()`);
  const parkedForRobot = await info("window.__qaPark(0)");
  console.log('PARK_ROBOT', s(parkedForRobot));
  check(!!parkedForRobot && !parkedForRobot.error, 'non-target monsters parked far from robot tests', parkedForRobot && parkedForRobot.error);

  // Deterministic placement: south-west corridor, robot facing +X. Freeze patrol so detection/chase is controlled.
  const placed = await info("(() => { const a=window.__ashen; const p=a.debugPlaceMonster(0, 21, 22.5, Math.PI/2, true); a.teleportBlender(18, 22.5); a.aimFirstPersonAt3D([42, 0.9, -45]); return p; })()");
  await sleep(650);
  const behind = await info("({ m: window.__ashen.getMonsterInfo().monsters[0], hudChaseHidden: document.getElementById('chase-status').hidden, audio: window.__ashen.getAudioInfo() })");
  console.log('BEHIND_MONSTER', s(behind));
  check(behind.m.state === 'patrol' && behind.m.canSee === false, 'outside-facing-cone-is-not-seen', s({ state: behind.m.state, canSee: behind.m.canSee, facingDeg: behind.m.facingDeg }));
  const lockBefore = behind.audio.lockCues;

  // Step into the front fan: lock-on, chase state, Running action and chase music.
  await info("window.__ashen.teleportBlender(24, 22.5); window.__ashen.aimFirstPersonAt3D([42, 0.9, -45]); 'ok'");
  await sleep(700);
  const front = await info("({ info: window.__ashen.getMonsterInfo(), audio: window.__ashen.getAudioInfo(), chaseHud: document.getElementById('chase-status').hidden, chaseText: document.getElementById('chase-count').textContent, mode: window.__ashen.mode, inv: window.__ashen.getInventory().counts })");
  console.log('IN_FRONT_FAN', s(front));
  check(front.info.monsters[0].state === 'chase', 'fan-visible-player-starts-chase', s(front.info.monsters[0]));
  check(front.info.monsters[0].action === 'chase', 'chase-runs-chase-animation', front.info.monsters[0].action);
  check(front.audio.lockCues > lockBefore, 'lock-on-cue-fired', s({ before: lockBefore, after: front.audio.lockCues }));
  check(front.audio.chaseRequested === true && front.audio.musicPlaying === true, 'chase-music-requested-and-playing', s({ requested: front.audio.chaseRequested, playing: front.audio.musicPlaying, context: front.audio.contextState }));
  check(front.chaseHud === false, 'chase-hud-shown', s({ hidden: front.chaseHud, count: front.chaseText }));
  await screenshot('monster_qa_02_directional_vision_chase.png');

  // Leave the facing cone: robots keep chase for 2 seconds of visual memory.
  const memoryHold = await info("(() => { const A=window.__ashen; A.teleportBlender(18, 22.5); A.advanceSimulation(0.9); const info=A.getMonsterInfo(); const m=info.monsters[0]; return { m, audio:A.getAudioInfo(), hud:document.getElementById('chase-status').hidden }; })()");
  console.log('VISION_MEMORY_HOLD', s(memoryHold));
  check(memoryHold.m.state === 'chase' && memoryHold.m.canSee === false && memoryHold.m.lastSeenAge != null && memoryHold.m.lastSeenAge < 2, 'robot-keeps-chase-in-2s-sight-memory', s({ state: memoryHold.m.state, canSee: memoryHold.m.canSee, lastSeenAge: memoryHold.m.lastSeenAge }));
  check(memoryHold.audio.chaseRequested === true, 'memory-keeps-chase-music', s({ requested: memoryHold.audio.chaseRequested }));
  check(memoryHold.hud === false, 'memory-keeps-chase-hud', s({ hidden: memoryHold.hud }));
  const lost = await info("(() => { const A=window.__ashen; A.advanceSimulation(1.45); const info=A.getMonsterInfo(); const m=info.monsters[0]; return { m, audio:A.getAudioInfo(), hud:document.getElementById('chase-status').hidden }; })()");
  console.log('AFTER_LEAVING_VISION', s(lost));
  check(lost.m.state !== 'chase' && lost.m.state !== 'attack' && lost.m.canSee === false && lost.m.lastSeenAge >= 2, 'sight-memory-expires-after-2s', s({ state: lost.m.state, canSee: lost.m.canSee, lastSeenAge: lost.m.lastSeenAge }));
  check(lost.audio.chaseRequested === false && lost.audio.musicPlaying === false, 'leaving-fan-stops-music', s({ requested: lost.audio.chaseRequested, playing: lost.audio.musicPlaying }));
  check(lost.hud === true, 'chase-hud-hidden-when-unseen', s({ hidden: lost.hud }));

  // Reset robot 0 to the known test cell before the bubble/capture sequence.
  await info("window.__ashen.debugPlaceMonster(0, 21, 22.5, Math.PI/2, true); 'reset'");

  // Re-enter the fan and cast Dania's bubble at the robot.
  // Stand 10 m away so the bubble can be captured in flight before impact.
  await info("window.__ashen.teleportBlender(26, 22.5); window.__ashen.aimFirstPersonAt3D([42, 0.9, -45]); 'ok'");
  await sleep(700);
  const beforeCast = await info("({ m: window.__ashen.getMonsterInfo().monsters[0], character: window.__ashen.getCharacter(), mode: window.__ashen.mode, audio: window.__ashen.getAudioInfo() })");
  console.log('BEFORE_BUBBLE', s(beforeCast));
  check(beforeCast.character.id === 'dania' && beforeCast.m.state === 'chase', 'dania-ready-and-monster-chasing', s({ character: beforeCast.character.id, state: beforeCast.m.state }));
  await pressKey('KeyF', 'f', 70, 80);
  await sleep(220);
  console.log('BUBBLE_AIRBORNE', s(await info("({ spells: window.__ashen.getStats().spells, m: window.__ashen.getMonsterInfo().monsters[0], audio: window.__ashen.getAudioInfo().chaseRequested })")));
  await screenshot('monster_qa_03_bubble_flight.png');
  await sleep(800);
  const trapped = await info("({ m: window.__ashen.getMonsterInfo().monsters[0], audio: window.__ashen.getAudioInfo(), spells: window.__ashen.getStats().spells, sparkle: !!(window.__ashen.scene.getObjectByName('DaniaBubbleProjectile')) })");
  console.log('BUBBLE_TRAP', s(trapped));
  check(trapped.m.state === 'trapped', 'bubble-hit-traps-monster', s({ state: trapped.m.state, action: trapped.m.action }));
  check(trapped.m.y > 0.35 && trapped.m.trappedRemaining > 0.35, 'trapped-monster-floats', s({ y: trapped.m.y, remaining: trapped.m.trappedRemaining }));
  check(trapped.m.fanVisible === false && trapped.audio.chaseRequested === false, 'trap-stops-chase-and-music', s({ fanVisible: trapped.m.fanVisible, requested: trapped.audio.chaseRequested, playing: trapped.audio.musicPlaying }));
  check(trapped.m.weightLevel === 1 && Math.abs(trapped.m.bubbleTrapSeconds - 2) < 0.01, 'weight-tier-1-two-second-trap-data', s({ weight: trapped.m.weightLevel, seconds: trapped.m.bubbleTrapSeconds }));
  // Move behind the robot before the 2s trap expires, so it cannot reacquire and consume revive armor
  // during the following wait. (The earlier bubble screenshot already recorded the trap state.)
  await info("window.__ashen.teleportBlender(18, 22.5); 'away from trap'");

  // Trap expires after about two seconds.
  await sleep(2600);
  const postTrap = await info("({ m: window.__ashen.getMonsterInfo().monsters[0], audio: window.__ashen.getAudioInfo() })");
  console.log('AFTER_TRAP', s(postTrap));
  check(postTrap.m.state !== 'trapped' && postTrap.m.y < 0.05, 'trap-expires-and-monster-drops', s({ state: postTrap.m.state, y: postTrap.m.y }));

  // Natural capture attack at close range: revive armor from the chest must save the player once, grant stealth, and remove the item.
  await info("(() => { const A=window.__ashen; A.debugPlaceMonster(0, 21, 22.5, Math.PI/2, true); A.teleportBlender(21.72, 22.5); A.aimFirstPersonAt3D([42, 0.9, -45]); return A.getMonsterInfo().monsters[0].state; })()");
  await sleep(1500);
  const saved = await info("({ stealth: window.__ashen.getStealthInfo(), audio: window.__ashen.getAudioInfo(), inv: window.__ashen.getInventory().counts, mode: window.__ashen.mode, monsters: window.__ashen.getMonsterInfo().monsters.map(m => ({ state: m.state, canSee: m.canSee, action: m.action })), hud: { stealthHidden: document.getElementById('stealth-status').hidden, stealthText: document.getElementById('stealth-time').textContent, chaseHidden: document.getElementById('chase-status').hidden } })");
  console.log('REVIVE_ARMOR_NATURAL_CAPTURE', s(saved));
  check(saved.mode === 'playing' && saved.stealth.active === true, 'revive-armor-prevents-death-and-grants-stealth', s(saved.stealth));
  check(saved.stealth.triggers >= 1 && saved.stealth.armorCount === 0, 'revive-armor-consumed-once', s({ triggers: saved.stealth.triggers, armorCount: saved.stealth.armorCount, inventory: saved.inv }));
  check(saved.hud.stealthHidden === false && saved.audio.chaseRequested === false, 'stealth-hud-shown-and-chase-music-stopped', s({ stealthHidden: saved.hud.stealthHidden, requested: saved.audio.chaseRequested, monsters: saved.monsters }));
  check(saved.monsters.every((m) => m.state !== 'chase' && m.state !== 'attack' && m.canSee === false), 'stealth-drops-existing-monster-chase', s(saved.monsters));

  // Show the stealth shell and HUD from third person.
  await info("window.__ashen.teleportBlender(24, 22.5); window.__ashen.aimFirstPersonAt3D([42, 0.9, -45]); window.__ashen.setView('third'); 'ok'");
  await sleep(280);
  const stealthVisual = await info("({ stealth: window.__ashen.getStealthInfo(), m: window.__ashen.getMonsterInfo().monsters[0], hud: document.getElementById('stealth-status').hidden })");
  console.log('STEALTH_VISUAL', s(stealthVisual));
  check(stealthVisual.stealth.auraVisible === true, 'stealth-shell-visible', s(stealthVisual.stealth));
  check(stealthVisual.m.state !== 'chase' && stealthVisual.m.state !== 'attack' && stealthVisual.m.canSee === false, 'cannot-be-locked-while-stealthed', s({ state: stealthVisual.m.state, canSee: stealthVisual.m.canSee }));
  await screenshot('monster_qa_04_stealth_after_revive_armor.png');

  // Wait out the 5 second stealth and confirm re-acquisition is possible afterwards.
  await sleep(5400);
  const afterStealth = await info("({ stealth: window.__ashen.getStealthInfo(), m: window.__ashen.getMonsterInfo().monsters[0], audio: window.__ashen.getAudioInfo(), mode: window.__ashen.mode })");
  console.log('AFTER_STEALTH', s(afterStealth));

  // Without armor now, a second close-range capture is lethal.
  await info("window.__ashen.teleportBlender(21.72, 22.5); 'ok'");
  await sleep(1900);
  const dead = await info("({ mode: window.__ashen.mode, armorCount: window.__ashen.getInventory().counts.revive_armor || 0, loseText: document.getElementById('lose-copy').textContent, monsters: window.__ashen.getMonsterInfo().monsters.map(m => ({ state: m.state, action: m.action })), audio: window.__ashen.getAudioInfo() })");
  console.log('NO_ARMOR_CAPTURE', s(dead));
  check(dead.mode === 'lost', 'second-capture-without-armor-loses', s({ mode: dead.mode, armorCount: dead.armorCount }));
  check(/机器人/.test(dead.loseText || ''), 'monster-loss-copy-shown', dead.loseText);
  await screenshot('monster_qa_05_monster_capture_loss.png');

  // Start page -> 怪物档案 flow.
  await ws.send('Page.navigate', { url: START_URL });
  await waitFor("!!document.getElementById('monsters-button')", 'start menu monsters button', 60000);
  const startMenu = await info("({ text: document.getElementById('monsters-button').innerText, label: document.querySelector('#monsters-button .menu-label').textContent, desc: document.querySelector('meta[name=description]').content })");
  console.log('START_MENU', s(startMenu));
  check(/怪物档案/.test(startMenu.label || '') && /怪物档案/.test(startMenu.desc || ''), 'main-menu-has-monster-archive', s(startMenu));
  await info("document.getElementById('monsters-button').click(); 'ok'");
  await waitFor("window.__monsterArchive && window.__monsterArchive.ready === true", 'monster archive ready', 120000);
  await sleep(1200);
  const archive = await info("({ api: window.__monsterArchive.getInfo(), title: document.title, name: document.getElementById('monster-name').textContent, traits: document.querySelectorAll('.mon-trait').length, stats: Array.from(document.querySelectorAll('.mon-stat')).map(el => el.innerText), svgLabel: document.getElementById('monster-vision-svg').getAttribute('aria-label'), buttons: Array.from(document.querySelectorAll('.mon-anim-btn')).map(b => b.innerText), active: document.querySelector('.mon-anim-btn.active')?.dataset.slot || null })");
  console.log('MONSTER_ARCHIVE', s(archive));
  check(archive.api.ready && archive.api.modelLoaded && archive.api.typeId === 'robot_sentinel', 'archive-3d-model-loaded', s(archive.api));
  check(archive.api.traitCount >= 3, 'archive-shows-round-traits', s({ traits: archive.api.traitCount, rendered: archive.traits }));
  check(archive.api.visionRangeM === 14 && archive.api.visionHalfAngleDeg === 35, 'archive-shows-facing-fan-data', s({ range: archive.api.visionRangeM, half: archive.api.visionHalfAngleDeg, label: archive.svgLabel }));
  check(archive.api.weightLevel === 1 && Math.abs(archive.api.bubbleTrapSeconds - 2) < 0.01, 'archive-shows-weight-and-bubble-data', s({ weight: archive.api.weightLevel, trap: archive.api.bubbleTrapSeconds }));
  await screenshot('monster_qa_06_monster_archive.png');
  await info("window.__monsterArchive.setAnimation('chase'); 'ok'");
  await sleep(500);
  const chaseAnim = await info("window.__monsterArchive.getInfo()");
  console.log('ARCHIVE_CHASE_ACTION', s(chaseAnim));
  check(chaseAnim.activeSlot === 'chase', 'archive-can-preview-chase-action', s(chaseAnim));
  await screenshot('monster_qa_07_monster_archive_chase_action.png');

  // QA pages without ?monsters=1 must keep monsters disabled for legacy regressions.
  await ws.send('Page.navigate', { url: LEGACY_GAME_URL });
  await waitFor("window.__ashenReady === true && window.__ashen.mode === 'playing'", 'legacy game ready', 300000);
  const legacy = await info("window.__ashen.getMonsterInfo()");
  console.log('LEGACY_QA_DISABLED', s({ enabled: legacy.enabled, count: legacy.count, loaded: legacy.loaded }));
  check(legacy.enabled === false, 'legacy-qa-monsters-disabled', s({ enabled: legacy.enabled }));
  const teammateData = await info("(() => { const item = window.__ashen.getLootData().items.revive_armor || {}; return { has: !!item, autoRevive: item.autoRevive || null, teammateRevive: item.teammateRevive || null, passive: !!item.passive }; })()");
  console.log('TEAMMATE_REVIVE_DATA', s(teammateData));
  check(teammateData.has && teammateData.passive && teammateData.autoRevive?.stealthSeconds === 5 && teammateData.teammateRevive?.effect === 'revive_only' && teammateData.teammateRevive?.stealthSeconds === 0, 'revive-armor-data-includes-revive-only-teammate-rule', s(teammateData));

  const pageIssues = issues();
  console.log('PAGE_ISSUES', s(pageIssues));
  console.log('FINAL_ISSUES', s([...problems, ...pageIssues]));
  await writeFile(path.join(OUT, 'monster_qa_summary.json'), JSON.stringify({ checks: problems.length ? 'FAIL' : 'PASS', problems, pageIssues }, null, 2));
  if (problems.length) process.exitCode = 1;
}
try { await main(); } catch (error) { console.error('QA_FAILED', error && error.stack ? error.stack : error); console.error('PAGE_ISSUES', JSON.stringify(ws ? issues() : [])); process.exitCode = 1; }
finally { try { if (ws) ws.close(); } catch {} try { if (child) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} await sleep(300); try { await rm(PROFILE, { recursive: true, force: true }); } catch {} }
process.exit(process.exitCode || 0);
