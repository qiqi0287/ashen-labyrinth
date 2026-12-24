// Tutorial level QA: main-menu entry, six-chapter tutorial, key tester, and 3D enemy attack demos.
// Run from project root: node tools/qa-tools/tutorial_qa.mjs
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROJECT = 'D:/软件工程设计/3D-Game-TermProject';
const OUT = path.join(PROJECT, 'docs', 'game');
const PORT = 9351;
const PROFILE = path.join(process.env.TEMP || 'C:/Users/qiqi/AppData/Local/Temp', 'ashen-tutorial-qa-' + Date.now());
const ASHEN_BASE = process.env.ASHEN_BASE_URL || 'http://127.0.0.1:8123';
const START_URL = ASHEN_BASE + '/game/';
const TUTORIAL_URL = ASHEN_BASE + '/game/tutorial/';
const EXPECTED_LABELS = ['开始游戏', '教程关', '角色预览', '怪物档案', '设置', '开发者说明', '检查更新'];
const qaLogLines = [];
const originalLog = console.log.bind(console);
console.log = (...args) => { const line = args.map((a) => typeof a === 'string' ? a : JSON.stringify(a)).join(' '); qaLogLines.push(line); originalLog(...args); };
const checks = [];
let failed = 0;
function check(name, ok, detail) {
  checks.push({ name, ok: !!ok });
  if (!ok) failed += 1;
  console.log((ok ? 'CHECK PASS ' : 'CHECK FAIL ') + name + (detail === undefined ? '' : ' ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))));
}
const MENU_SNAPSHOT = "(() => { const items = Array.from(document.querySelectorAll('.start-menu .menu-item')).map((el) => { const r = el.getBoundingClientRect(); return { id: el.id, tag: el.tagName, label: (el.querySelector('.menu-label') || el).textContent.trim(), index: (el.querySelector('.menu-index') || {}).textContent, href: el.getAttribute('href') || '', target: el.getAttribute('target') || '', top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }); const foot = document.querySelector('.start-foot').getBoundingClientRect(); const panel = document.querySelector('.start-panel').getBoundingClientRect(); return { count: items.length, items, foot: { top: foot.top, bottom: foot.bottom }, panel: { top: panel.top, bottom: panel.bottom }, viewport: { width: innerWidth, height: innerHeight }, fits: items.every((i) => i.top >= 0 && i.bottom <= innerHeight && i.left >= 0 && i.right <= innerWidth) && foot.bottom <= innerHeight && panel.top >= -1 && panel.bottom <= innerHeight + 1 }; })()";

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


async function clickChapter(id) {
  await evaluate("document.querySelector('.tut-chapter[data-chapter=" + id + "]').click(); 'ok'");
  await waitFor("document.querySelector('.tut-app') && document.querySelector('.tut-app').dataset.chapter === '" + id + "'", 'chapter ' + id, 30000);
}
async function getTutorial() { return await evaluate("window.AshenTutorial ? window.AshenTutorial.getInfo() : null"); }
async function waitForEnemy(typeId, condition, label) {
  await waitFor("(() => { const info = window.AshenTutorial ? window.AshenTutorial.getInfo() : null; const e = info && info.enemy; return !!(e && e.typeId === '" + typeId + "' && (" + condition + ")); })()", label, 90000);
  return await getTutorial();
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
  await ws.send('Page.navigate', { url: START_URL });
  await waitFor("document.readyState === 'complete' && !!document.getElementById('start-button')", 'start screen', 60000);

  const menuDefault = await evaluate(MENU_SNAPSHOT);
  console.log('START_MENU_1600x1000', JSON.stringify(menuDefault));
  check('main menu has seven items', menuDefault.count === 7, menuDefault.count);
  check('main menu item labels and order', menuDefault.items.map((i) => i.label).join('|') === EXPECTED_LABELS.join('|'), menuDefault.items.map((i) => i.label));
  check('main menu tutorial entry is item 02', menuDefault.items[1] && menuDefault.items[1].id === 'tutorial-button' && menuDefault.items[1].index === '02' && menuDefault.items[1].href === './tutorial/' && menuDefault.items[1].tag === 'A', menuDefault.items[1]);
  check('start menu fits at 1600x1000', menuDefault.fits === true, menuDefault.panel);
  await screenshot('tutorial_qa_01_start_menu.png');
  await ws.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await sleep(350);
  const menuSmall = await evaluate(MENU_SNAPSHOT);
  console.log('START_MENU_1366x768', JSON.stringify(menuSmall));
  check('main menu has seven items at 1366x768', menuSmall.count === 7, menuSmall.count);
  check('start menu fits at 1366x768', menuSmall.fits === true, { panel: menuSmall.panel, foot: menuSmall.foot });
  await screenshot('tutorial_qa_02_start_menu_1366x768.png');
  await ws.send('Emulation.clearDeviceMetricsOverride');
  await sleep(300);

  // Enter the tutorial via the actual main-menu link.
  await evaluate("document.getElementById('tutorial-button').click(); 'clicked'");
  await waitFor("window.AshenTutorial && window.AshenTutorial.getInfo().initialized === true && window.AshenTutorial.getInfo().dataReady === true", 'tutorial initialized', 90000);
  let info = await getTutorial();
  console.log('TUTORIAL_READY', JSON.stringify({ chapter: info.chapterId, count: info.totalChapters, viewed: info.viewedCount }));
  check('tutorial opened from main menu', info.chapterId === 'flow');
  check('tutorial has six chapters', info.totalChapters === 6);
  const menu = await evaluate("({ groups: document.querySelectorAll('.tut-group-label').length, chapters: document.querySelectorAll('.tut-chapter').length, labels: Array.from(document.querySelectorAll('.tut-chapter-copy strong')).map((el) => el.textContent) })");
  check('tutorial menu has two groups and six chapters', menu.groups === 2 && menu.chapters === 6, menu);
  const flow = await evaluate("({ copy: document.getElementById('lesson-copy').textContent, nodes: document.querySelectorAll('.flow-node').length, lead: document.getElementById('lesson-lead').textContent, density: window.devicePixelRatio })");
  check('flow lesson covers goals, cores, chests and extraction', flow.copy.includes('10:00') && flow.copy.includes('三枚') && flow.copy.includes('7 个宝箱') && flow.copy.includes('撤离门'), flow.copy.slice(0, 160));
  check('flow route map has six steps', flow.nodes === 6);
  await screenshot('tutorial_qa_03_flow.png');

  // Controls chapter and interactive key tester.
  await clickChapter('controls');
  const controls = await evaluate("({ caps: document.querySelectorAll('.tut-key').length, copy: document.getElementById('lesson-copy').textContent, readout: document.getElementById('tut-key-readout').textContent })");
  check('controls chapter shows key tester', controls.caps >= 15, controls.caps);
  check('controls copy lists movement, bubble and extraction keys', controls.copy.includes('WASD') && controls.copy.includes('F') && controls.copy.includes('E'), controls.copy.slice(0, 100));
  check('controls copy describes the three character skills and 10 s cooldown', controls.copy.includes('回旋礼帽') && controls.copy.includes('蛮牛冲撞') && controls.copy.includes('冷却 10 秒'), controls.copy.slice(0, 160));
  await keyDown('KeyW', 'w', 87);
  await sleep(150);
  const keyState = await evaluate("({ down: document.querySelector('.tut-key[data-code=KeyW]').classList.contains('is-down'), readout: document.getElementById('tut-key-readout').textContent })");
  console.log('KEY_W', JSON.stringify(keyState));
  check('keyboard W highlights and explains movement', keyState.down === true && keyState.readout.includes('向前移动'), keyState);
  await screenshot('tutorial_qa_04_controls.png');
  await keyUp('KeyW', 'w', 87);
  await sleep(120);
  check('keyboard key highlight releases', await evaluate("document.querySelector('.tut-key[data-code=KeyW]').classList.contains('is-down') === false"));
  await evaluate("document.querySelector('.tut-key[data-code=KeyF]').click(); 'ok'");
  await sleep(100);
  check('clicking a keycap also explains the key', (await evaluate("document.getElementById('tut-key-readout').textContent")).includes('达妮娅') && (await evaluate("document.getElementById('tut-key-readout').textContent")).includes('回旋礼帽'));

  // Items chapter.
  await clickChapter('items');
  const items = await evaluate("({ tiles: document.querySelectorAll('.item-tile').length, copy: document.getElementById('lesson-copy').textContent, hotbar: document.querySelectorAll('.hotbar-sketch span').length, bag: document.querySelectorAll('.bag-sketch span').length })");
  check('items chapter shows three item cards', items.tiles === 3, items.tiles);
  check('items copy explains chests, 白眼, 复活甲 and 手电筒', items.copy.includes('7 个宝箱') && items.copy.includes('白眼') && items.copy.includes('复活甲') && items.copy.includes('手电筒'), items.copy.slice(0, 160));
  check('inventory sketch shows hotbar and 3x4 bag', items.hotbar === 4 && items.bag === 12, { hotbar: items.hotbar, bag: items.bag });
  await screenshot('tutorial_qa_05_items.png');

  // Pager: items -> robot.
  check('next chapter button is enabled before the end', await evaluate("document.getElementById('tut-next').disabled === false"));
  await evaluate("document.getElementById('tut-next').click(); 'ok'");
  await waitFor("document.querySelector('.tut-app').dataset.chapter === 'robot'", 'pager to robot', 15000);
  await waitFor("window.AshenTutorial.getInfo().viewerReady === true", 'viewer ready', 60000);
  info = await waitForEnemy('robot_sentinel', "e.phaseId === 'capture' && e.activeClip === 'Punch'", 'robot capture attack');
  console.log('ROBOT_CAPTURE', JSON.stringify(info.enemy));
  check('robot model loaded with expected clips', info.enemy.clipNames.includes('idle') && info.enemy.clipNames.includes('patrol') && info.enemy.clipNames.includes('chase') && info.enemy.clipNames.includes('capture') && info.enemy.allClips.includes('Punch'), info.enemy.clipNames);
  check('robot capture phase plays Punch', info.enemy.phaseId === 'capture' && info.enemy.activeClip === 'Punch', info.enemy);
  check('robot vision cone is visible in the demo', info.enemy.effects && info.enemy.effects.cone && info.enemy.effects.cone.visible === true && info.enemy.effects.cone.opacity > 0.05, info.enemy.effects && info.enemy.effects.cone);
  check('robot demo has four step chips', info.stepCount === 4, info.stepCount);
  const robotBox = await evaluate("(() => { const c = document.getElementById('tut-demo-canvas').getBoundingClientRect(); return { width: c.width, height: c.height }; })()");
  check('tutorial 3D canvas has real size', robotBox.width > 200 && robotBox.height > 150, robotBox);
  await screenshot('tutorial_qa_06_robot.png');

  // Ximang.
  await clickChapter('ximang');
  info = await waitForEnemy('ximang', "e.phaseId === 'attack' && e.activeClip === 'Attack'", 'ximang grab attack');
  console.log('XIMANG_ATTACK', JSON.stringify(info.enemy));
  check('ximang model loaded with expected clips', info.enemy.clipNames.includes('idle') && info.enemy.clipNames.includes('patrol') && info.enemy.clipNames.includes('chase') && info.enemy.clipNames.includes('capture') && info.enemy.allClips.includes('Attack'), info.enemy.clipNames);
  check('ximang attack phase plays Attack', info.enemy.phaseId === 'attack' && info.enemy.activeClip === 'Attack', info.enemy);
  check('ximang demo has four step chips', info.stepCount === 4, info.stepCount);
  await screenshot('tutorial_qa_07_ximang.png');
  await evaluate("document.getElementById('tut-demo-replay').click(); 'ok'");
  info = await waitForEnemy('ximang', "e.phaseId === 'hear' && e.effects && e.effects.noise && e.effects.noise.visible === true", 'ximang hearing rings');
  check('ximang hearing phase shows sound rings', info.enemy.effects && info.enemy.effects.noise && info.enemy.effects.noise.visible === true && info.enemy.effects.noise.opacities.some((value) => value > 0.05), info.enemy.effects && info.enemy.effects.noise);
  await screenshot('tutorial_qa_07b_ximang_hear.png');

  // Xiyi: contact blindness and flashlight dispel.
  await clickChapter('xiyi');
  info = await waitForEnemy('xiyi', "e.phaseId === 'touch' && e.blind === true", 'xiyi contact blind');
  console.log('XIYI_CONTACT', JSON.stringify(info.enemy));
  check('xiyi model loaded with expected clips', info.enemy.clipNames.includes('idle') && info.enemy.clipNames.includes('patrol') && info.enemy.clipNames.includes('chase') && info.enemy.clipNames.includes('dispel') && info.enemy.allClips.includes('Dispel'), info.enemy.clipNames);
  check('xiyi contact phase blinds the stage', info.enemy.phaseId === 'touch' && info.enemy.blind === true, info.enemy);
  check('xiyi detection ring is visible around the ghost', info.enemy.effects && info.enemy.effects.detectionRing && info.enemy.effects.detectionRing.visible === true && info.enemy.effects.detectionRing.opacity > 0.05, info.enemy.effects && info.enemy.effects.detectionRing);
  check('xiyi demo has five step chips', info.stepCount === 5, info.stepCount);
  await screenshot('tutorial_qa_08_xiyi_contact.png');
  info = await waitForEnemy('xiyi', "e.phaseId === 'flash' && e.activeClip === 'Dispel'", 'xiyi flashlight dispel');
  console.log('XIYI_DISPEL', JSON.stringify(info.enemy));
  check('xiyi flashlight phase plays Dispel', info.enemy.phaseId === 'flash' && info.enemy.activeClip === 'Dispel', info.enemy);
  check('xiyi flashlight beam and light are visible', info.enemy.effects && info.enemy.effects.beam && info.enemy.effects.beam.visible === true && info.enemy.effects.spotlight && info.enemy.effects.spotlight.visible === true && info.enemy.effects.spotlight.intensity > 0, info.enemy.effects && { beam: info.enemy.effects.beam, spotlight: info.enemy.effects.spotlight });
  await screenshot('tutorial_qa_09_xiyi_dispel.png');
  await evaluate("document.getElementById('tut-demo-replay').click(); 'ok'");
  await sleep(450);
  info = await getTutorial();
  check('replay restarts the xiyi demo', info.enemy && info.enemy.phaseId === 'sense' && info.enemy.activeSlot === 'idle', info.enemy);

  // Progress, pagination and navigation targets.
  info = await getTutorial();
  console.log('TUTORIAL_DONE', JSON.stringify({ chapter: info.chapterId, viewed: info.viewed, viewedCount: info.viewedCount }));
  check('tutorial tracks all six viewed chapters', info.viewedCount === 6 && info.viewed.length === 6 && ['flow', 'controls', 'items', 'robot', 'ximang', 'xiyi'].every((id) => info.viewed.includes(id)), info.viewed);
  check('progress label shows 6 / 6', (await evaluate("document.getElementById('tut-progress-count').textContent")) === '6 / 6', await evaluate("document.getElementById('tut-progress-count').textContent"));
  check('last chapter disables next and enables prev', await evaluate("document.getElementById('tut-next').disabled === true && document.getElementById('tut-prev').disabled === false"));
  check('tutorial CTA opens the start-page difficulty chooser', (await evaluate("document.querySelector('.tut-start').getAttribute('href')")) === '../?choose=1');
  check('back link returns to the start screen', (await evaluate("document.querySelector('.tut-back').getAttribute('href')")) === '../');
  await waitFor("window.AshenAmbient && window.AshenAmbient.getInfo().ready === true", 'ambient buffer ready', 60000);
  await ws.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 650, y: 120, button: 'left', clickCount: 1 });
  await ws.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 650, y: 120, button: 'left', clickCount: 1 });
  await waitFor("window.AshenAmbient && window.AshenAmbient.getInfo().started === true", 'ambient started on tutorial page', 30000);
  const amb = await evaluate("window.AshenAmbient.getInfo()");
  check('tutorial user gesture starts global ambient music', amb.started === true && amb.contextState === 'running', { started: amb.started, context: amb.contextState, muted: amb.muted });
  check('tutorial page does not overflow horizontally', await evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"));
  check('ambient music manager is present on the tutorial page', await evaluate("!!window.AshenAmbient"));
  const storedSeen = await evaluate("JSON.parse(localStorage.getItem('ashen.tutorial.seen') || '[]')");
  check('viewed chapters are persisted in localStorage', Array.isArray(storedSeen) && storedSeen.length === 6, storedSeen);
  const allIssues = issues();
  console.log('ISSUES', JSON.stringify(allIssues));
  console.log('RESULTS', JSON.stringify({ checks: checks.length, failed, failedChecks: checks.filter((c) => !c.ok).map((c) => c.name) }));
  await writeFile(path.join(OUT, 'tutorial_qa_log.txt'), qaLogLines.join('\n') + '\n', 'utf8');
  await writeFile(path.join(OUT, 'tutorial_qa_report.json'), JSON.stringify({ generatedAt: new Date().toISOString(), checks, failed, issues: allIssues }, null, 2) + '\n', 'utf8');
  process.exitCode = failed || allIssues.length ? 1 : 0;
}
try { await main(); } catch (error) {
  console.error('QA_FAILED', error && error.stack ? error.stack : error);
  console.error('PAGE_ISSUES', JSON.stringify(ws ? issues() : []));
  try { await writeFile(path.join(OUT, 'tutorial_qa_log.txt'), qaLogLines.join('\n') + '\n', 'utf8'); } catch {}
  process.exitCode = 1;
}
finally { try { if (ws) ws.close(); } catch {} try { if (child) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} await sleep(300); try { await rm(PROFILE, { recursive: true, force: true }); } catch {} }
process.exit(process.exitCode || 0);
