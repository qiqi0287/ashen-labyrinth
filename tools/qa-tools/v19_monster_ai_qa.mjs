// 灰幕回廊 · 余烬试炼 headless QA（Edge CDP）
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROJECT = 'D:/软件工程设计/3D-Game-TermProject';
const OUT = path.join(PROJECT, 'docs', 'game');
const PORT = 9342;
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


async function smokeMain() {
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
  await sleep(600);

  const initial = await info("window.__ashen.getMonsterInfo()");
  console.log('INITIAL', s({ count: initial && initial.count, loaded: initial && initial.loaded, error: initial && initial.error, navReady: initial && initial.navReady, navNodes: initial && initial.navNodes, navWalkable: initial && initial.navWalkable, navSpawnable: initial && initial.navSpawnable, blockedDoorEdges: initial && initial.blockedDoorEdges, playerSpawn: initial && initial.playerSpawn, types: initial && initial.monsters && initial.monsters.map((m) => m.typeId), positions: initial && initial.monsters && initial.monsters.map((m) => ({ typeId: m.typeId, x: Number(m.x.toFixed(2)), z: Number(m.z.toFixed(2)), loaded: m.modelLoaded })) }));
  check(!!initial && initial.loaded === true, 'monster system loaded');
  check(!!initial && initial.navReady === true && initial.navNodes === 1024, 'navigation grid built', initial && (initial.navNodes + ' nodes'));
  check(!!initial && initial.count === 5, 'five monsters spawn', initial && initial.count);
  const typeCounts = {};
  for (const m of (initial && initial.monsters) || []) typeCounts[m.typeId] = (typeCounts[m.typeId] || 0) + 1;
  check(typeCounts.robot_sentinel === 3 && typeCounts.ximang === 1 && typeCounts.xiyi === 1, 'type composition 3 robot / 1 Ximang / 1 Xiyi', typeCounts);
  const allModels = initial && initial.monsters && initial.monsters.every((m) => m.modelLoaded && m.rootVisible);
  check(!!allModels, 'all five monster models loaded and visible');
  const robotsHaveFans = initial && initial.monsters && initial.monsters.length === 5 && initial.monsters.filter((m) => m.ai === 'sight').every((m) => m.fanVisible) && initial.monsters.filter((m) => m.ai !== 'sight').every((m) => !m.fanVisible);
  check(!!robotsHaveFans, 'vision fans only on sight monsters');
  const spawnPoint = initial && initial.playerSpawn;
  const spawnDistances = (initial && initial.monsters ? initial.monsters : []).map((m) => Math.hypot(m.x - spawnPoint.x, m.z - spawnPoint.z));
  const minSpawnDist = Math.min(...spawnDistances);
  check(minSpawnDist >= 30 - 0.01, 'initial spawns are >= 30m from player spawn', minSpawnDist.toFixed(2));
  let minPair = Infinity;
  const mons = (initial && initial.monsters) || [];
  for (let i = 0; i < mons.length; i++) for (let j = i + 1; j < mons.length; j++) minPair = Math.min(minPair, Math.hypot(mons[i].x - mons[j].x, mons[i].z - mons[j].z));
  check(minPair >= 8 - 0.01, 'initial spawns are >= 8m apart', minPair.toFixed(2));

  const cellSetup = await info(`(() => {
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
  console.log('CELLS', s(cellSetup));
  check(cellSetup && cellSetup.count > 200, 'standable QA cells found', cellSetup && cellSetup.count);
  check(cellSetup && cellSetup.maxDistance > 100, 'far parking cells available', cellSetup && cellSetup.maxDistance && cellSetup.maxDistance.toFixed(2));

  const detour = await info(`(() => {
    const A = window.__ashen;
    const cells = window.__qaCells;
    const walls = A.layout.walls;
    const at = (cx, cy) => cells.find((c) => c.cx === cx && c.cy === cy);
    let attempts = 0;
    let found = null;
    const test = (a, b, meta) => {
      if (!a || !b || found) return;
      attempts += 1;
      const r = A.debugNavPath(a.wx, a.wz, b.wx, b.wz);
      if (r && r.pathLength > 2) found = { meta, a: { cx: a.cx, cy: a.cy }, b: { cx: b.cx, cy: b.cy }, pathLength: r.pathLength };
    };
    for (let x = 1; x < 32 && !found && attempts < 150; x++) for (let y = 0; y < 32 && !found && attempts < 150; y++) if (walls.v[x] && walls.v[x][y]) test(at(x - 1, y), at(x, y), { type: 'v', x, y });
    for (let x = 0; x < 32 && !found && attempts < 260; x++) if (walls.h[x]) for (let y = 1; y < 32 && !found && attempts < 260; y++) if (walls.h[x][y]) test(at(x, y - 1), at(x, y), { type: 'h', x, y });
    return { found, attempts };
  })()`);
  console.log('WALL_DETOUR', s(detour));
  check(!!(detour && detour.found), 'nav A* detours around wall instead of crossing it', detour && detour.found);
  check(initial && initial.blockedDoorEdges > 0, 'closed doors block nav edges', initial && initial.blockedDoorEdges);

  const parkForXimang = await info("window.__qaPark(3)");
  console.log('PARK_XIMANG_TEST', s(parkForXimang));
  check(!!(parkForXimang && !parkForXimang.error), 'parked other monsters far from player', parkForXimang && parkForXimang.error);

  const ximhear = await info(`(() => {
    const A = window.__ashen;
    const p = A.player;
    const cells = window.__qaCells;
    const candidates = cells.filter((c) => c.d >= 45 && c.d <= 75);
    let chosen = null, plan = null;
    for (const c of candidates) {
      const r = A.debugNavPath(c.wx, c.wz, p.x, p.z);
      if (r && r.pathLength > 0) { chosen = c; plan = r; break; }
    }
    if (!chosen) return { error: 'no reachable candidate', candidates: candidates.length };
    A.debugPlaceMonster(3, chosen.lx, chosen.ly, 0, false);
    const noise = A.notifyNoise('qa_run');
    A.advanceSimulation(0.05);
    const info = A.getMonsterInfo();
    const m = info.monsters[3];
    return { noise, chosen: { cx: chosen.cx, cy: chosen.cy, d: Number(chosen.d.toFixed(2)) }, plan: plan.pathLength, state: m.state, lastHeardAge: m.lastHeardAge, lastHeardKind: m.lastHeardKind, navPathLength: m.navPathLength, navDirect: m.navDirect };
  })()`);
  console.log('XIMANG_HEAR', s(ximhear));
  check(!!(ximhear && ximhear.state === 'chase'), 'Ximang enters chase after hearing a noise', ximhear && ximhear.state);

  const ximkeep = await info(`(() => {
    const A = window.__ashen;
    A.notifyNoise('qa_run');
    A.advanceSimulation(0.25);
    const m = A.getMonsterInfo().monsters[3];
    return { state: m.state, age: m.lastHeardAge, kind: m.lastHeardKind };
  })()`);
  console.log('XIMANG_KEEP', s(ximkeep));
  check(!!(ximkeep && (ximkeep.state === 'chase' || ximkeep.state === 'attack')), 'Ximang keeps chase while noises continue', ximkeep && ximkeep.state);

  const ximkeep2 = await info(`(() => {
    const A = window.__ashen;
    A.notifyNoise('qa_run');
    A.advanceSimulation(0.25);
    const m = A.getMonsterInfo().monsters[3];
    return { state: m.state, age: m.lastHeardAge };
  })()`);
  console.log('XIMANG_KEEP2', s(ximkeep2));
  check(!!(ximkeep2 && (ximkeep2.state === 'chase' || ximkeep2.state === 'attack')), 'repeated noises refresh Ximang lock', ximkeep2 && ximkeep2.state);

  const ximstop = await info(`(() => {
    const A = window.__ashen;
    A.advanceSimulation(0.65);
    const m = A.getMonsterInfo().monsters[3];
    return { state: m.state, age: m.lastHeardAge, x: Number(m.x.toFixed(2)), z: Number(m.z.toFixed(2)) };
  })()`);
  console.log('XIMANG_STOP', s(ximstop));
  check(!!(ximstop && ximstop.state !== 'chase' && ximstop.state !== 'attack'), 'Ximang loses lock after 0.5s of silence', ximstop && ximstop.state);
  check(!!ximstop && ximstop.age != null && ximstop.age >= 0.5, 'Ximang silence age exceeded grace', ximstop && ximstop.age);

  const parkForXiyi = await info("window.__qaPark(4)");
  console.log('PARK_XIYI_TEST', s(parkForXiyi));
  check(!!(parkForXiyi && !parkForXiyi.error), 'parked other monsters before Xiyi tests', parkForXiyi && parkForXiyi.error);

  const xiidle = await info(`(() => {
    const A = window.__ashen;
    const p = A.player;
    A.debugPlaceMonster(4, (p.x + 3) / 2, -p.z / 2, 0, false);
    A.advanceSimulation(0.3);
    const info = A.getMonsterInfo();
    const m = info.monsters[4];
    return { state: m.state, aggro: m.aggro, effects: info.effects, x: Number(m.x.toFixed(2)), z: Number(m.z.toFixed(2)) };
  })()`);
  console.log('XIYI_IDLE', s(xiidle));
  check(!!(xiidle && xiidle.aggro === false && !(xiidle.effects && xiidle.effects.blinded)), 'Xiyi stays passive without core or attack');

  const xiiattack = await info(`(() => {
    const A = window.__ashen;
    const ok = A.debugTrapMonster(4, 0.25);
    A.advanceSimulation(0.6);
    const m = A.getMonsterInfo().monsters[4];
    return { ok, state: m.state, aggro: m.aggro, remaining: m.attackAggroRemaining, gone: m.gone };
  })()`);
  console.log('XIYI_ATTACKED', s(xiiattack));
  check(!!(xiiattack && xiiattack.aggro === true), 'attacking Xiyi makes it target the player', xiiattack && xiiattack.aggro);

  const xiireset = await info(`(() => {
    const A = window.__ashen;
    const p = A.player;
    A.debugPlaceMonster(4, (p.x + 3) / 2, -p.z / 2, 0, false);
    A.advanceSimulation(0.2);
    const info = A.getMonsterInfo();
    const m = info.monsters[4];
    return { state: m.state, aggro: m.aggro, remaining: m.attackAggroRemaining, effects: info.effects };
  })()`);
  console.log('XIYI_RESET', s(xiireset));
  check(!!(xiireset && xiireset.aggro === false), 'debug placement clears Xiyi aggro');

  const xiicore = await info(`(() => {
    const A = window.__ashen;
    const before = A.getInventory();
    const n = A.collectShard(0);
    A.advanceSimulation(2.1);
    const info = A.getMonsterInfo();
    const m = info.monsters[4];
    const inv = A.getInventory();
    const blind = A.getBlindInfo();
    const veil = document.getElementById('blind-veil');
    return { n, beforeCounts: before.counts, counts: inv.counts, aggro: m.aggro, state: m.state, blinding: m.blinding, effects: info.effects, blind, veilHidden: veil ? veil.hidden : null, fov: blind.cameraFov, fovShrunk: blind.cameraFov < 35, movement: A.getMovementInfo(), coreSlots: inv.hotbar.concat(inv.bag).filter((s) => s && String(s.id).startsWith('ember_core')) };
  })()`);
  console.log('XIYI_CORE_BLIND', s(xiicore));
  check(!!(xiicore && xiicore.aggro === true), 'carrying a core aggroes Xiyi in detection radius');
  check(!!(xiicore && xiicore.blinding === true && xiicore.effects && xiicore.effects.blinded === true), 'Xiyi contact blinds the player');
  check(!!(xiicore && xiicore.blind && xiicore.blind.active === true), 'player blind state active');
  check(!!(xiicore && xiicore.veilHidden === false), 'blind veil is shown');
  check(!!(xiicore && xiicore.fovShrunk), 'camera FOV contracts when blinded', xiicore && xiicore.fov);
  check(!!(xiicore && xiicore.movement && xiicore.movement.blind === true && Math.abs(xiicore.movement.blindFactor - 0.5) < 0.001), 'movement slow factor applied', xiicore && xiicore.movement);
  await screenshot('v19_qa_xiyi_blind.png');

  const dropCore = await info(`(() => {
    const A = window.__ashen;
    const inv = A.getInventory();
    const idx = inv.hotbar.findIndex((s) => s && String(s.id).startsWith('ember_core'));
    if (idx < 0) return { error: 'no core in hotbar', inv };
    A.selectHotbar(idx);
    const ok = A.dropSelectedHotbarItem();
    A.advanceSimulation(0.25);
    const info = A.getMonsterInfo();
    const m = info.monsters[4];
    const blind = A.getBlindInfo();
    const veil = document.getElementById('blind-veil');
    return { idx, ok, aggro: m.aggro, state: m.state, blinding: m.blinding, effects: info.effects, inv: A.getInventory(), blind, veilHidden: veil ? veil.hidden : null, drops: A.getDrops() };
  })()`);
  console.log('XIYI_CORE_DROP', s(dropCore));
  check(!!(dropCore && dropCore.ok === true && dropCore.aggro === false), 'dropping all cores removes Xiyi core aggro');
  check(!!(dropCore && dropCore.blinding === false && dropCore.effects && dropCore.effects.blinded === false), 'dropping cores clears Xiyi blindness');
  check(!!(dropCore && dropCore.inv && Object.values(dropCore.inv.counts).length === 0), 'core removed from inventory after drop', dropCore && dropCore.inv && dropCore.inv.counts);
  await info("window.__ashen.advanceSimulation(1.2)");
  const recovered = await info("({ blind: window.__ashen.getBlindInfo(), movement: window.__ashen.getMovementInfo(), veil: document.getElementById('blind-veil') ? document.getElementById('blind-veil').hidden : null })");
  console.log('BLIND_RECOVER', s(recovered));
  check(!!(recovered && recovered.blind.active === false && recovered.blind.cameraFov > 40), 'camera FOV recovers after blindness ends', recovered && recovered.blind.cameraFov);
  check(!!(recovered && recovered.veil === true), 'blind veil hides after recovery');

  const flashSetup = await info(`(() => {
    const A = window.__ashen;
    const p = A.player;
    const dirs = [0, Math.PI / 4, Math.PI / 2, (Math.PI * 3) / 4, Math.PI, -(Math.PI * 3) / 4, -Math.PI / 2, -Math.PI / 4];
    const dists = [4, 5, 6, 3];
    let spot = null;
    outer: for (const dist of dists) {
      for (const ang of dirs) {
        const wx = p.x + Math.sin(ang) * dist;
        const wz = p.z + Math.cos(ang) * dist;
        if (wx < 2 || wx > 190 || wz > -2 || wz < -190) continue;
        let clear = true;
        for (let s = 0.8; s <= dist + 0.01; s += 0.4) {
          const sx = p.x + Math.sin(ang) * s;
          const sz = p.z + Math.cos(ang) * s;
          if (!A.canStandAtBlender(sx / 2, -sz / 2, 0)) { clear = false; break; }
          if (Math.abs(A.sampleGround(sx / 2, -sz / 2, 0)) > 0.8) { clear = false; break; }
        }
        if (clear) { spot = { wx, wz, dist, ang }; break outer; }
      }
    }
    if (!spot) return { error: 'no clear flashlight test spot' };
    A.debugPlaceMonster(4, spot.wx / 2, -spot.wz / 2, 0, true);
    const info0 = A.getMonsterInfo();
    const xm0 = info0.monsters[4];
    const centerY = 0.45 + (xm0.height || 1.85) * 0.5;
    A.aimFirstPersonAt3D([spot.wx, centerY, spot.wz]);
    A.giveItem('flashlight', 1);
    const inv = A.getInventory();
    const idx = inv.hotbar.findIndex((s) => s && s.id === 'flashlight');
    if (idx >= 0) A.selectHotbar(idx);
    A.advanceSimulation(0.2);
    const info = A.getMonsterInfo();
    const xm = info.monsters[4];
    return { idx, spot, centerY, before: { aggro: xm.aggro, blinding: xm.blinding, gone: xm.gone, lightExposure: xm.lightExposure, state: xm.state }, fl: A.getFlashlightInfo(), view: A.getViewAngles() };
  })()`);
  console.log('FLASH_SETUP', s(flashSetup));
  check(!!(flashSetup && !flashSetup.error), 'found a clear flashlight test spot', flashSetup && flashSetup.spot);
  check(!!(flashSetup && flashSetup.idx >= 0 && flashSetup.before && flashSetup.before.lightExposure === 0), 'Xiyi not exposed while flashlight is off');

  const flashOn = await info(`(() => {
    const A = window.__ashen;
    const on = A.toggleFlashlight();
    A.advanceSimulation(0.3);
    const info = A.getMonsterInfo();
    const m = info.monsters[4];
    return { on, fl: A.getFlashlightInfo(), beam: info.flashlightBeam, exposure: m.lightExposure, gone: m.gone, state: m.state, aggro: m.aggro };
  })()`);
  console.log('FLASH_ON', s(flashOn));
  check(!!(flashOn && flashOn.on === true && flashOn.beam && flashOn.beam.active === true), 'flashlight beam reaches the monster system');
  check(!!(flashOn && flashOn.exposure > 0), 'Xiyi light exposure accumulates', flashOn && flashOn.exposure);
  await screenshot('v19_qa_flashlight_xiyi.png');

  const flashDispel = await info(`(() => {
    const A = window.__ashen;
    A.advanceSimulation(2.2);
    const info = A.getMonsterInfo();
    const m = info.monsters[4];
    return { gone: m.gone, state: m.state, rootVisible: m.rootVisible, fl: A.getFlashlightInfo(), blind: A.getBlindInfo() };
  })()`);
  console.log('FLASH_DISPEL', s(flashDispel));
  check(!!(flashDispel && flashDispel.gone === true && flashDispel.rootVisible === false), 'Xiyi is dispelled after ~2s of flashlight');
  check(!!(flashDispel && flashDispel.fl && flashDispel.fl.batterySeconds < 20), 'flashlight battery drains while on', flashDispel && flashDispel.fl && flashDispel.fl.batterySeconds);

  await info("window.__ashen.toggleFlashlight()");
  const flashRespawn = await info(`(() => {
    const A = window.__ashen;
    A.advanceSimulation(5.2);
    const info = A.getMonsterInfo();
    const m = info.monsters[4];
    const p = A.player;
    return { gone: m.gone, state: m.state, rootVisible: m.rootVisible, dist: Math.hypot(m.x - p.x, m.z - p.z), fl: A.getFlashlightInfo() };
  })()`);
  console.log('FLASH_RESPAWN', s(flashRespawn));
  check(!!(flashRespawn && flashRespawn.gone === false && flashRespawn.rootVisible === true), 'Xiyi respawns after 5s dispelled');
  check(!!(flashRespawn && flashRespawn.dist >= 13.9), 'Xiyi respawns at a random location away from player', flashRespawn && flashRespawn.dist);
  check(!!(flashRespawn && flashRespawn.state === 'patrol'), 'respawned Xiyi returns to wandering');

  console.log('ISSUES', s(issues()));
  console.log('SMOKE', problems.length ? 'FAIL' : 'PASS', s(problems));
}
smokeMain().catch((e) => { console.error('SMOKE_ERROR', e); process.exitCode = 1; }).finally(async () => { try { if (ws) ws.close(); } catch {} try { if (child) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} await sleep(300); try { await rm(PROFILE, { recursive: true, force: true }); } catch {} });
process.exit(process.exitCode || 0);
