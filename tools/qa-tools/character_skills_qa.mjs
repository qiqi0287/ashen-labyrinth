// Character weapon / exclusive-skill QA: F skills, 10 s cooldowns, 菲八 hat throw and 牛马 charge (Edge CDP).
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROJECT = 'D:/软件工程设计/3D-Game-TermProject';
const OUT = path.join(PROJECT, 'docs', 'game');
const PORT = 9369;
const PROFILE = path.join(process.env.TEMP || 'C:/Users/qiqi/AppData/Local/Temp', 'ashen-skills-qa-' + Date.now());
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


// Character weapon/skill QA: F interactions, 10 s cooldowns, throwable hat and ram charge.
const qaResults = [];
function qaCheck(ok, name, detail) {
  qaResults.push({ name, ok: !!ok, detail: detail === undefined ? undefined : (typeof detail === 'string' ? detail : JSON.stringify(detail)) });
  check(ok, name, detail);
}
const F_EVENT = "window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f', bubbles: true, cancelable: true }))";
const ESC_EVENT = "window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }))";
async function selectCharacter(id) {
  await ws.send('Page.navigate', { url: START_URL });
  await waitFor("document.readyState === 'complete'", 'start page', 60000);
  await evaluate("localStorage.setItem('ashen.selectedCharacter', " + JSON.stringify(id) + "); 'ok'");
  await ws.send('Page.navigate', { url: GAME_URL });
  await waitFor("window.__ashenReady === true && window.__ashen.mode === 'playing'", 'game ready ' + id, 300000);
  await sleep(850);
}
async function readUi() {
  return await evaluate("(() => { const A = window.__ashen; const g = (id) => document.getElementById(id); const style = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).display : null; }; return { character: A.getCharacter(), skill: A.getSkillInfo(), animations: A.getAnimationInfo(), runInfo: A.getMovementInfo(), weaponPanel: style('#weapon-panel'), kicker: g('weapon-kicker') ? g('weapon-kicker').textContent : null, weaponName: g('weapon-name') ? g('weapon-name').textContent : null, weaponSubtitle: g('weapon-subtitle') ? g('weapon-subtitle').textContent : null, skillName: g('skill-name') ? g('skill-name').textContent : null, cooldownText: g('skill-cooldown') ? g('skill-cooldown').textContent : null, cooldownState: g('skill-cooldown') ? g('skill-cooldown').dataset.state : null, promptLabel: g('prompt-skill-label') ? g('prompt-skill-label').textContent : null, iconStaff: style('.weapon-icon-staff'), iconHat: style('.weapon-icon-hat'), weaponRow: style('.weapon-row'), skillLine: style('#skill-line'), bodyClass: document.body.className }; })()");
}
async function installPauseWatch(condition, cameraYaw = 0, cameraDist = 4.5) {
  const code = "(() => { const A = window.__ashen; if (window.__qaSkillWatch) clearInterval(window.__qaSkillWatch); window.__qaSkillError = null; window.__qaSkillWatch = setInterval(() => { try { const s = A.getSkillInfo(); if (A.mode === 'playing' && (" + condition + ")) { clearInterval(window.__qaSkillWatch); window.__qaSkillWatch = null; A.setCamera(" + cameraYaw + ", 0.24, " + cameraDist + "); " + ESC_EVENT + "; setTimeout(() => { const p = document.getElementById('pause'); if (p) p.style.display = 'none'; }, 0); } } catch (e) { clearInterval(window.__qaSkillWatch); window.__qaSkillWatch = null; window.__qaSkillError = String(e && e.stack || e); } }, 4); return true; })()";
  await evaluate(code);
}
async function waitPaused(label) { await waitFor("window.__ashen.mode === 'paused'", label || 'paused', 5000); await sleep(180); }
async function resumePaused() { await evaluate(ESC_EVENT + "; 'resume'"); await waitFor("window.__ashen.mode === 'playing'", 'resumed', 4000); await sleep(80); }
async function hidePauseOverlay() { await evaluate("(() => { const p = document.getElementById('pause'); if (p) p.style.display = 'none'; return true; })()"); }
async function setupTarget(distance) {
  const code = "(() => { const A = window.__ashen; A.setMonstersEnabled(true); A.debugPlaceMonster(0, 21, 22.5, " + (-Math.PI / 2) + ", true); const m = A.getMonsterInfo().monsters[0]; const px = m.x + " + distance + ", pz = m.z; A.teleportBlender(px / 2, -pz / 2); const yaw = Math.atan2(-(m.x - px), -(m.z - pz)); A.setLook(yaw, 0.28); A.setCamera(yaw, 0.28, 4.5); return { monster: { id: m.id, name: m.name, x: m.x, z: m.z }, x: px, z: pz, yaw, canStand: A.canStandAtBlender(px / 2, -pz / 2) }; })()";
  return await evaluate(code);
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
  try { await ws.send('Emulation.setFocusEmulationEnabled', { enabled: true }); } catch {}
  await ws.send('Page.bringToFront').catch(() => {});

  // ---------- Dania: existing bubble skill now shares the 10 s cooldown ----------
  await selectCharacter('dania');
  const d0 = await readUi();
  console.log('DANIA_UI', s({ character: d0.character.id, panel: d0.weaponPanel, kicker: d0.kicker, weapon: d0.weaponName, skill: d0.skillName, cd: d0.cooldownText, prompt: d0.promptLabel, icons: [d0.iconStaff, d0.iconHat], row: d0.weaponRow, line: d0.skillLine, attack: d0.animations.attack }));
  qaCheck(d0.character.id === 'dania', 'dania-default-remains', d0.character.id);
  qaCheck(d0.skill.cooldownSeconds === 10 && d0.skill.skill && d0.skill.skill.id === 'bubble', 'dania-skill-configured-10s', d0.skill);
  qaCheck(d0.weaponPanel === 'block' && d0.kicker === '当前武器' && d0.weaponName === '烬光法杖' && d0.skillName === '水泡禁锢', 'dania-skill-hud', s({ panel: d0.weaponPanel, kicker: d0.kicker, weapon: d0.weaponName, skill: d0.skillName }));
  qaCheck(d0.animations.attack && /StaffAttack|Cast/i.test(d0.animations.attack.clip), 'dania-attack-clip-loaded', d0.animations.attack);
  qaCheck(d0.iconStaff === 'block' && d0.iconHat === 'none' && d0.weaponRow === 'flex' && d0.skillLine === 'grid', 'dania-weapon-panel-icons-and-skill-row', { staff: d0.iconStaff, hat: d0.iconHat, row: d0.weaponRow, line: d0.skillLine });
  await evaluate("window.__ashen.setMonstersEnabled(false); 'ok'");
  await pressKey('KeyF', 'f', 70, 60);
  await sleep(200);
  const d1 = await eval0();
  console.log('DANIA_CAST', s({ info: d1.info, spells: d1.stats.spells, cdText: d1.cdText, toast: d1.toast }));
  qaCheck(d1.info.attacking === true && d1.info.remaining > 9.5 && d1.info.remaining <= 10, 'dania-f-starts-skill-and-10s-cooldown', { attacking: d1.info.attacking, remaining: d1.info.remaining });
  qaCheck(d1.stats.spells >= 1, 'dania-bubble-spawned-by-f', { spells: d1.stats.spells });
  qaCheck(/冷却/.test(d1.cdText || ''), 'dania-cooldown-visible-in-hud', d1.cdText);
  await pressKey('KeyF', 'f', 70, 60);
  await sleep(180);
  const d2 = await eval0();
  console.log('DANIA_BLOCKED', s({ spells: d2.stats.spells, toast: d2.toast, info: d2.info }));
  qaCheck(d2.toast.includes('冷却'), 'dania-second-f-rejected-with-cooldown-toast', d2.toast);
  qaCheck(d2.stats.spells <= d1.stats.spells, 'dania-second-f-does-not-spawn-extra-bubble', s({ before: d1.stats.spells, after: d2.stats.spells }));
  await evaluate("window.__ashen.advanceSimulation(10.25, 0.05); 'advance'");
  await sleep(280);
  const d3 = await readUi();
  console.log('DANIA_READY', s({ info: d3.skill, cd: d3.cooldownText, state: d3.cooldownState }));
  qaCheck(d3.skill.ready === true && d3.skill.remaining <= 0.01, 'dania-10s-cooldown-expires', { remaining: d3.skill.remaining, ready: d3.skill.ready });
  qaCheck(d3.cooldownText === '就绪' && d3.cooldownState === 'ready', 'dania-cooldown-hud-returns-ready', s({ text: d3.cooldownText, state: d3.cooldownState }));

  // ---------- Blonde: duplicate hat, hand-follow, boomerang flight and enemy knockback ----------
  await selectCharacter('blonde');
  const b0 = await readUi();
  console.log('BLONDE_UI', s({ character: b0.character, panel: b0.weaponPanel, kicker: b0.kicker, weapon: b0.weaponName, sub: b0.weaponSubtitle, skill: b0.skillName, prompt: b0.promptLabel, icons: [b0.iconStaff, b0.iconHat], row: b0.weaponRow, line: b0.skillLine, animations: b0.animations, info: b0.skill }));
  qaCheck(b0.character.id === 'blonde' && b0.character.weapon === true, 'blonde-has-weapon', b0.character);
  qaCheck(b0.skill.skill && b0.skill.skill.id === 'hat' && b0.skill.cooldownSeconds === 10, 'blonde-hat-skill-10s', b0.skill.skill);
  qaCheck(b0.weaponPanel === 'block' && b0.kicker === '当前武器' && b0.weaponName === '礼帽' && b0.weaponSubtitle.includes('右手') && b0.skillName === '回旋礼帽', 'blonde-weapon-panel-text', s({ kicker: b0.kicker, weapon: b0.weaponName, sub: b0.weaponSubtitle, skill: b0.skillName }));
  qaCheck(b0.iconHat === 'block' && b0.iconStaff === 'none' && b0.weaponRow === 'flex' && b0.skillLine === 'grid', 'blonde-weapon-panel-icons', s({ staff: b0.iconStaff, hat: b0.iconHat, row: b0.weaponRow, line: b0.skillLine }));
  qaCheck(b0.promptLabel === '回旋礼帽', 'blonde-f-prompt-label', b0.promptLabel);
  qaCheck(b0.animations.attack && /HatThrow/i.test(b0.animations.attack.clip), 'blonde-hatthrow-clip-loaded', b0.animations.attack);
  qaCheck(b0.skill.hatModelPresent === true && b0.skill.hatHandBone === 'R_hand', 'blonde-hat-model-and-right-hand-bone', { model: b0.skill.hatModelPresent, hand: b0.skill.hatHandBone });
  const bTarget = await setupTarget(2.5);
  console.log('BLONDE_TARGET', s(bTarget));
  qaCheck(bTarget.canStand === true, 'blonde-test-position-valid', bTarget);
  await installPauseWatch("s.hatCast && s.hatCast.spawned && s.hatCast.actionTime >= 0.29", 0, 4.7);
  await pressKey('KeyF', 'f', 70, 50);
  await waitPaused('blonde grab pause');
  await hidePauseOverlay();
  const grab = await evaluate("({ info: window.__ashen.getSkillInfo(), cd: document.getElementById('skill-cooldown').textContent, pauseShown: !document.getElementById('pause').hidden, pausedDisplay: getComputedStyle(document.getElementById('pause')).display })");
  console.log('BLONDE_GRAB', s(grab));
  await screenshot('skills_qa_01_blonde_hat_grab.png');
  qaCheck(grab.info.attacking === true && grab.info.hatCast && grab.info.hatCast.spawned === true && grab.info.hatCast.released === false, 'blonde-grab-window-hat-cast-active', s(grab.info.hatCast));
  qaCheck(grab.info.hatModelVisible === true && grab.info.playerVisualVisible === true, 'blonde-duplicate-hat-appears-while-character-visible', s({ hat: grab.info.hatModelVisible, body: grab.info.playerVisualVisible }));
  qaCheck(grab.info.hatCenterVisualLocal && Math.abs(grab.info.hatCenterVisualLocal.x - grab.info.hatHeadLocal.x) < 0.08 && Math.abs(grab.info.hatCenterVisualLocal.y - grab.info.hatHeadLocal.y) < 0.08 && Math.abs(grab.info.hatCenterVisualLocal.z - grab.info.hatHeadLocal.z) < 0.08, 'blonde-throw-hat-starts-at-head-hat-position', s({ local: grab.info.hatCenterVisualLocal, head: grab.info.hatHeadLocal }));
  qaCheck(grab.info.remaining > 9.2 && /冷却/.test(grab.cd || ''), 'blonde-cooldown-starts-and-is-shown', s({ remaining: grab.info.remaining, cd: grab.cd }));
  await installPauseWatch("s.hat && s.hat.phase === 'outbound' && s.hat.age >= 0.07", 0, 5.0);
  await resumePaused();
  await waitPaused('blonde flight pause');
  await hidePauseOverlay();
  const flight = await evaluate("({ info: window.__ashen.getSkillInfo(), monster: (() => { const m = window.__ashen.getMonsterInfo().monsters[0]; return { id: m.id, x: m.x, z: m.z, state: m.state, launched: m.launched, launch: m.launch, lastKnockback: m.lastKnockback }; })() })");
  console.log('BLONDE_FLIGHT', s(flight));
  await screenshot('skills_qa_02_blonde_hat_flight.png');
  qaCheck(flight.info.hat && flight.info.hat.phase === 'outbound', 'blonde-hat-outbound-after-release', flight.info.hat);
  qaCheck(flight.info.hatModelVisible === true && flight.info.playerVisualVisible === true, 'blonde-flying-hat-and-original-hat-both-visible', s({ hat: flight.info.hatModelVisible, body: flight.info.playerVisualVisible }));
  qaCheck(flight.info.lastHatHit && flight.info.hat && Math.abs(flight.info.lastHatHit.toX - flight.info.hat.farPoint.x) < 0.05 && Math.abs(flight.info.lastHatHit.toZ - flight.info.hat.farPoint.z) < 0.05, 'blonde-hat-hit-knocks-enemy-to-farthest-point', s({ farPoint: flight.info.hat && flight.info.hat.farPoint, hit: flight.info.lastHatHit }));
  qaCheck(flight.monster.launched === true && flight.monster.state === 'launched', 'blonde-enemy-launched-in-flight', s(flight.monster));
  const farPoint = flight.info.hat && flight.info.hat.farPoint;
  await resumePaused();
  await evaluate("window.__ashen.advanceSimulation(1.45, 0.05); 'advance'");
  await sleep(200);
  const blast = await evaluate("({ info: window.__ashen.getSkillInfo(), monster: (() => { const m = window.__ashen.getMonsterInfo().monsters[0]; return { x: m.x, z: m.z, state: m.state, launched: m.launched, lastKnockback: m.lastKnockback }; })() })");
  console.log('BLONDE_AFTER', s(blast));
  qaCheck(blast.info.hat === null && blast.info.hatModelVisible === false, 'blonde-hat-returns-and-hides', s({ hat: blast.info.hat, visible: blast.info.hatModelVisible }));
  qaCheck(farPoint && Math.abs(blast.monster.x - farPoint.x) < 0.08 && Math.abs(blast.monster.z - farPoint.z) < 0.08, 'blonde-enemy-ends-at-hat-farthest-point', s({ monster: blast.monster, farPoint }));
  await pressKey('KeyF', 'f', 70, 50);
  await sleep(160);
  const bblock = await evaluate("({ toast: document.getElementById('toast').textContent, info: window.__ashen.getSkillInfo(), hatModel: window.__ashen.getSkillInfo().hatModelVisible })");
  console.log('BLONDE_COOLDOWN_BLOCK', s({ toast: bblock.toast, remaining: bblock.info.remaining, attacking: bblock.info.attacking, hat: bblock.info.hat }));
  qaCheck(/冷却/.test(bblock.toast || '') && bblock.info.hat === null && bblock.info.attacking === false, 'blonde-second-f-blocked-by-cooldown', bblock.info.remaining);
  await evaluate("window.__ashen.setMonstersEnabled(false); window.__ashen.advanceSimulation(10.2, 0.05); 'advance'");
  await sleep(280);
  const bready = await readUi();
  console.log('BLONDE_READY', s({ info: bready.skill, cd: bready.cooldownText, state: bready.cooldownState }));
  qaCheck(bready.skill.ready === true && bready.cooldownText === '就绪' && bready.cooldownState === 'ready', 'blonde-hat-cooldown-hud-returns-ready', s({ remaining: bready.skill.remaining, text: bready.cooldownText }));

  // ---------- Ram: head-down double-speed charge, launch and cooldown ----------
  await selectCharacter('ram');
  const r0 = await readUi();
  console.log('RAM_UI', s({ character: r0.character, panel: r0.weaponPanel, kicker: r0.kicker, skill: r0.skillName, prompt: r0.promptLabel, row: r0.weaponRow, line: r0.skillLine, animations: r0.animations, info: r0.skill, runInfo: r0.runInfo }));
  qaCheck(r0.character.id === 'ram' && r0.character.weapon === false, 'ram-has-skill-without-weapon', s({ weapon: r0.character.weapon, skill: r0.character.skillName }));
  qaCheck(r0.skill.skill && r0.skill.skill.id === 'charge' && r0.skill.cooldownSeconds === 10, 'ram-charge-skill-10s', r0.skill.skill);
  qaCheck(r0.weaponPanel === 'block' && r0.kicker === '专属技能' && r0.weaponRow === 'none' && r0.skillLine === 'grid' && r0.skillName === '蛮牛冲撞', 'ram-skill-panel', s({ panel: r0.weaponPanel, kicker: r0.kicker, row: r0.weaponRow, line: r0.skillLine, skill: r0.skillName }));
  qaCheck(r0.promptLabel === '蛮牛冲撞', 'ram-f-prompt-label', r0.promptLabel);
  qaCheck(r0.animations.attack && /Charge/i.test(r0.animations.attack.clip), 'ram-charge-clip-loaded', r0.animations.attack);
  qaCheck(r0.runInfo.runSpeed === 5 && r0.runInfo.chargeSpeedMultiplier === 2, 'ram-run-speed-data-is-two-times', s({ run: r0.runInfo.runSpeed, multiplier: r0.runInfo.chargeSpeedMultiplier }));
  const rTarget = await setupTarget(5.0);
  console.log('RAM_TARGET', s(rTarget));
  qaCheck(rTarget.canStand === true, 'ram-test-position-valid', rTarget);
  await installPauseWatch("s.charge && s.charge.remaining <= 0.42", 0, 4.8);
  await pressKey('KeyF', 'f', 70, 50);
  await waitPaused('ram charge pause');
  await hidePauseOverlay();
  const charge = await evaluate("({ info: window.__ashen.getSkillInfo(), runInfo: window.__ashen.getMovementInfo(), cd: document.getElementById('skill-cooldown').textContent })");
  console.log('RAM_CHARGE', s(charge));
  await screenshot('skills_qa_03_ram_charge.png');
  qaCheck(charge.info.attacking === true && charge.info.charge && Math.abs(charge.info.charge.speed - charge.runInfo.runSpeed * 2) < 0.01, 'ram-charge-speed-is-twice-running', s({ charge: charge.info.charge, run: charge.runInfo.runSpeed }));
  qaCheck(charge.info.charge && Math.abs(charge.info.charge.lastStepSpeed - charge.runInfo.runSpeed * 2) < 0.5, 'ram-charge-actually-moves-at-double-run-speed', s({ lastStepSpeed: charge.info.charge && charge.info.charge.lastStepSpeed, expected: charge.runInfo.runSpeed * 2 }));
  qaCheck(charge.info.attackClip && /Charge/i.test(charge.info.attackClip) && charge.info.charge && charge.info.charge.remaining > 0, 'ram-head-down-charge-clip-playing', s({ clip: charge.info.attackClip, remaining: charge.info.charge && charge.info.charge.remaining }));
  qaCheck(/冷却/.test(charge.cd || ''), 'ram-cooldown-visible-in-hud', charge.cd);
  await installPauseWatch("s.charge && s.charge.hitCount >= 1", 0, 4.8);
  await resumePaused();
  await waitPaused('ram hit pause');
  await hidePauseOverlay();
  const hit = await evaluate("({ info: window.__ashen.getSkillInfo(), monster: (() => { const m = window.__ashen.getMonsterInfo().monsters[0]; return { x: m.x, z: m.z, state: m.state, launched: m.launched, launch: m.launch, lastKnockback: m.lastKnockback }; })() })");
  console.log('RAM_HIT', s(hit));
  await screenshot('skills_qa_04_ram_hit.png');
  qaCheck(hit.info.lastChargeHit && hit.info.lastChargeHit.distance > 3 && hit.info.lastChargeHit.toX < hit.info.lastChargeHit.fromX, 'ram-charge-hits-and-launches-enemy-forward', hit.info.lastChargeHit);
  qaCheck(hit.monster && (hit.monster.launched === true || hit.monster.state === 'launched' || hit.monster.state === 'stunned') && hit.monster.lastKnockback, 'ram-enemy-is-launched', s(hit.monster));
  const chargeHitTarget = hit.info.lastChargeHit;
  await resumePaused();
  await evaluate("window.__ashen.advanceSimulation(1.45, 0.05); 'advance'");
  await sleep(200);
  const rafter = await evaluate("({ info: window.__ashen.getSkillInfo(), monster: (() => { const m = window.__ashen.getMonsterInfo().monsters[0]; return { x: m.x, z: m.z, state: m.state, launched: m.launched }; })() })");
  console.log('RAM_AFTER', s(rafter));
  qaCheck(rafter.info.charge === null, 'ram-charge-ends', rafter.info.charge);
  qaCheck(chargeHitTarget && Math.abs(rafter.monster.x - chargeHitTarget.toX) < 0.08 && Math.abs(rafter.monster.z - chargeHitTarget.toZ) < 0.08, 'ram-enemy-lands-at-launch-target', s({ monster: rafter.monster, target: chargeHitTarget }));
  await pressKey('KeyF', 'f', 70, 50);
  await sleep(160);
  const rblock = await evaluate("({ toast: document.getElementById('toast').textContent, info: window.__ashen.getSkillInfo() })");
  console.log('RAM_COOLDOWN_BLOCK', s({ toast: rblock.toast, remaining: rblock.info.remaining, charge: rblock.info.charge }));
  qaCheck(/冷却/.test(rblock.toast || '') && rblock.info.charge === null, 'ram-second-f-blocked-by-cooldown', rblock.info.remaining);
  await evaluate("window.__ashen.setMonstersEnabled(false); window.__ashen.advanceSimulation(10.2, 0.05); 'advance'");
  await sleep(280);
  const rready = await readUi();
  console.log('RAM_READY', s({ info: rready.skill, cd: rready.cooldownText, state: rready.cooldownState }));
  qaCheck(rready.skill.ready === true && rready.cooldownText === '就绪' && rready.cooldownState === 'ready', 'ram-charge-cooldown-hud-returns-ready', s({ remaining: rready.skill.remaining, text: rready.cooldownText }));

  const pageIssues = issues();
  qaCheck(pageIssues.length === 0, 'no-console-errors-or-warnings', pageIssues);
  const failedChecks = qaResults.filter((r) => !r.ok).map((r) => r.name);
  console.log('ISSUES', s(pageIssues));
  console.log('QA_SUMMARY', s({ checks: qaResults.length, passed: qaResults.length - failedChecks.length, failed: failedChecks.length, failedChecks }));
  await writeFile(path.join(OUT, 'character_skills_qa_report.json'), JSON.stringify({ generatedAt: new Date().toISOString(), checks: qaResults, issues: pageIssues, screenshots: ['skills_qa_01_blonde_hat_grab.png', 'skills_qa_02_blonde_hat_flight.png', 'skills_qa_03_ram_charge.png', 'skills_qa_04_ram_hit.png'] }, null, 2));
}
async function eval0() {
  return await evaluate("({ info: window.__ashen.getSkillInfo(), stats: window.__ashen.getStats(), cdText: document.getElementById('skill-cooldown') ? document.getElementById('skill-cooldown').textContent : null, toast: document.getElementById('toast') ? document.getElementById('toast').textContent : '' })");
}
main().catch((e) => { console.error('QA_ERROR', e); console.error('PAGE_ISSUES', JSON.stringify(ws ? issues() : [])); process.exitCode = 1; }).finally(async () => { try { if (ws) ws.close(); } catch {} try { if (child) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} await sleep(300); process.exit(process.exitCode || 0); });
