// QA for the site's incremental updater page: real manifest load, synthetic plan, download/write/delete, rescan.
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'node:http';
import { DEFAULT_IGNORE_PATTERNS } from '../../updater/core.js';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROJECT = 'D:/软件工程设计/3D-Game-TermProject';
const OUT = path.join(PROJECT, 'docs', 'game');
const PORT = 9339;
const PROFILE = path.join(process.env.TEMP || 'C:/Users/qiqi/AppData/Local/Temp', 'ashen-updater-qa-' + Date.now());
const SITE = path.join(PROJECT, 'dist', 'dania-web');
const SITE_PORT = 8124;
const FIXTURE_PORT = 8125;
const ORIGIN = 'http://127.0.0.1:' + SITE_PORT;
const FIXTURE_ORIGIN = 'http://127.0.0.1:' + FIXTURE_PORT;
const QA_LOG = path.join(OUT, 'updater_page_qa_log.txt');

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



// ---- QA harness logging and checks ----
const logLines = [];
const originalLog = console.log.bind(console);
const originalError = console.error.bind(console);
function formatArgs(args) { return args.map((value) => typeof value === 'string' ? value : JSON.stringify(value)).join(' '); }
console.log = (...args) => { logLines.push(formatArgs(args)); originalLog(...args); };
console.error = (...args) => { logLines.push('ERROR ' + formatArgs(args)); originalError(...args); };
let checksFailed = 0;
function check(condition, label, detail) {
  console.log((condition ? 'PASS ' : 'FAIL ') + label + (detail !== undefined ? ' ' + detail : ''));
  if (!condition) checksFailed += 1;
}
const allBrowserIssues = [];
function collectIssues(label) {
  const found = issues();
  console.log('ISSUES_' + label, JSON.stringify(found));
  allBrowserIssues.push(...found);
  if (ws) ws.events.length = 0;
}

// ---- Synthetic game files for the updater flow ----
const fixtureNew = {
  'game/story.txt': 'SAME',
  'game/engine.js': 'NEW-ENGINE-V2',
  'game/new-file.js': 'BRAND NEW',
  'tools/tool.bin': 'TOOL-V2',
  'vendor/lib.js': 'VENDOR-V2',
  'updater/theme.css': 'NEW-THEME',
};
const localInitial = {
  'README.md': 'KEEP README',
  'game/README.md': 'KEEP GAME README',
  'game/story.txt': 'SAME',
  'game/engine.js': 'OLD-ENGINE-V1',
  'game/obsolete.js': 'REMOVE ME',
  'game/debug.log': 'KEEP LOG',
  'tools/tool.bin': 'TOOL-V2',
  'tools/extra-source.mjs': 'PRESERVE IN SAFE MODE',
  'vendor/lib.js': 'VENDOR-V1',
  'vendor/obsolete.css': 'REMOVE VENDOR',
  'updater/manifest.json': '{}',
};
const fixtureManifest = {
  schema: 1,
  generatedAt: new Date().toISOString(),
  label: 'qa-fixture',
  managed: ['game/', 'tools/', 'vendor/', 'updater/'],
  deleteScopes: ['game/', 'updater/'],
  strictDeleteScopes: [],
  ignore: DEFAULT_IGNORE_PATTERNS,
  files: Object.keys(fixtureNew).sort().map((relPath) => {
    const buffer = Buffer.from(fixtureNew[relPath], 'utf8');
    return { path: relPath, size: buffer.length, sha256: crypto.createHash('sha256').update(buffer).digest('hex') };
  }),
};
const fixtureManifestText = JSON.stringify(fixtureManifest, null, 2);
const fixtureRequests = [];
const siteRequests = [];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.md': 'text/markdown; charset=utf-8',
};
const SITE_PREFIX = SITE + path.sep;
function commonHeaders(type, length) {
  return {
    'Content-Type': type,
    'Content-Length': String(length),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  };
}
function sendText(res, status, text) {
  const body = Buffer.from(text, 'utf8');
  res.writeHead(status, commonHeaders('text/plain; charset=utf-8', body.length));
  res.end(body);
}
function siteHandler(req, res) {
  (async () => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const pathname = decodeURIComponent(url.pathname);
      siteRequests.push(pathname);
      let filePath;
      if (pathname === '/qa/updater_page_qa_browser.js') {
        filePath = path.join(PROJECT, 'tools', 'qa-tools', 'updater_page_qa_browser.js');
      } else {
        const rel = pathname.endsWith('/') ? pathname + 'index.html' : pathname;
        filePath = path.resolve(SITE, '.' + rel);
        if (filePath !== SITE && !filePath.startsWith(SITE_PREFIX)) { sendText(res, 403, 'forbidden'); return; }
      }
      let info;
      try { info = await stat(filePath); } catch (error) { sendText(res, 404, 'not found ' + pathname); return; }
      if (info.isDirectory()) filePath = path.join(filePath, 'index.html');
      const body = await readFile(filePath);
      res.writeHead(200, commonHeaders(MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream', body.length));
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch (error) {
      sendText(res, 500, 'server error');
    }
  })();
}
function fixtureHandler(req, res) {
  (async () => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const pathname = decodeURIComponent(url.pathname);
      fixtureRequests.push(pathname);
      let body = null;
      let type = 'text/plain; charset=utf-8';
      if (pathname === '/updater/manifest.json') {
        body = Buffer.from(fixtureManifestText, 'utf8');
        type = 'application/json; charset=utf-8';
      } else {
        const rel = pathname.replace(/^\/+/, '');
        if (Object.prototype.hasOwnProperty.call(fixtureNew, rel)) body = Buffer.from(fixtureNew[rel], 'utf8');
      }
      if (!body) { sendText(res, 404, 'not found ' + pathname); return; }
      res.writeHead(200, commonHeaders(type, body.length));
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch (error) {
      sendText(res, 500, 'fixture error');
    }
  })();
}
function listenServer(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
}
function closeServer(server) {
  return new Promise((resolve) => { if (!server) { resolve(); return; } server.close(() => resolve()); });
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const siteServer = createServer(siteHandler);
  const fixtureServer = createServer(fixtureHandler);
  await listenServer(siteServer, SITE_PORT);
  await listenServer(fixtureServer, FIXTURE_PORT);
  try {
    const gameHtml = await readFile(path.join(SITE, 'game', 'index.html'), 'utf8');
    check(gameHtml.includes('id="update-button"') && gameHtml.includes('href="../updater/"'), 'start-menu-update-link-present');

    child = spawn(EDGE, [
      '--headless=new', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
      '--enable-webgl', '--ignore-gpu-blocklist', '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding', '--window-size=1440,1000',
      '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, 'about:blank',
    ], { stdio: 'ignore', windowsHide: true });
    let target = null;
    for (let i = 0; i < 80; i++) {
      try { const targets = await getTargets(); target = targets.find((entry) => entry.type === 'page'); if (target) break; } catch (error) {}
      await sleep(500);
    }
    if (!target) throw new Error('Edge target not found');
    ws = new MiniWS(target.webSocketDebuggerUrl);
    await ws.connect();
    await ws.send('Runtime.enable');
    await ws.send('Page.enable');
    await ws.send('Log.enable');

    const realManifest = JSON.parse(await readFile(path.join(SITE, 'updater', 'manifest.json'), 'utf8'));
    const realPageUrl = ORIGIN + '/updater/?base=' + encodeURIComponent(ORIGIN + '/');
    await ws.send('Page.navigate', { url: realPageUrl });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('manifest-status') && document.getElementById('manifest-status').dataset.kind === 'success'", 'real manifest', 30000);
    await sleep(500);
    const realInfo = await evaluate("(() => { const m = document.getElementById('manifest-status'); const s = document.getElementById('support-notice'); return { title: document.title, factCount: document.getElementById('fact-count').textContent, factSize: document.getElementById('fact-size').textContent, factTime: document.getElementById('fact-time').textContent, factSource: document.getElementById('fact-source').textContent, managed: document.getElementById('managed-scope').textContent, manifestKind: m ? m.dataset.kind : '', supportHidden: s ? s.hidden : null, supportText: s ? s.textContent : '', chooseDisabled: document.getElementById('choose-folder').disabled, secure: window.isSecureContext, hasPicker: typeof window.showDirectoryPicker === 'function', folderReady: !document.getElementById('choose-folder').disabled }; })()");
    console.log('REAL_PAGE', JSON.stringify(realInfo));
    check(realInfo.title === '灰幕回廊 · 增量更新器', 'page-title');
    check(realInfo.factCount === String(realManifest.files.length), 'real-manifest-file-count', 'expected=' + realManifest.files.length + ' got=' + realInfo.factCount);
    const realPaths = new Set(realManifest.files.map((file) => file.path));
    check(realPaths.has('updater/index.html') && realPaths.has('updater/updater.js') && realPaths.has('updater/fs.js') && realPaths.has('updater/core.js'), 'manifest-includes-updater-bundle');
    check(realPaths.has('updater/manifest.json') === false && realPaths.has('README.md') === false, 'manifest-excludes-itself-and-readme');
    check(realManifest.files.every((file) => !/\.md$/i.test(file.path)), 'real-manifest-excludes-markdown-docs');
    check(Array.isArray(realManifest.deleteScopes) && realManifest.deleteScopes.join(',') === 'game/,updater/' && Array.isArray(realManifest.strictDeleteScopes) && realManifest.strictDeleteScopes.length === 0, 'real-manifest-safe-delete-scopes');
    check(realInfo.managed.includes('game') && realInfo.managed.includes('tools') && realInfo.managed.includes('vendor') && realInfo.managed.includes('updater'), 'managed-scope-listed');
    check(realInfo.factSource.includes(String(SITE_PORT)), 'manifest-source-is-site-server');
    check(realInfo.secure === true && realInfo.hasPicker === true, 'secure-context-and-directory-picker');
    check(realInfo.chooseDisabled === false && realInfo.folderReady === true, 'folder-picker-enabled');
    check(realInfo.supportHidden === true, 'no-support-warning');
    collectIssues('real_page');
    await screenshot('updater_page_qa_01_real_manifest.png');

    const fileCountBefore = fixtureRequests.length;
    const synthPageUrl = ORIGIN + '/updater/?base=' + encodeURIComponent(FIXTURE_ORIGIN + '/') + '&qa';
    await ws.send('Page.navigate', { url: synthPageUrl });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('fact-count') && document.getElementById('fact-count').textContent === '6' && !!document.getElementById('manifest-status') && document.getElementById('manifest-status').dataset.kind === 'success'", 'fixture manifest', 30000);
    await waitFor("!!window.__ashenUpdaterQa && typeof window.__ashenUpdaterQa.selectDirectoryHandle === 'function'", 'QA hook', 10000);
    await sleep(300);
    const imported = await evaluate("(async () => { window.__qaBrowser = await import('/qa/updater_page_qa_browser.js'); return true; })()");
    check(imported === true, 'qa-browser-module-imported');
    const prep = await evaluate("window.__qaBrowser.prepare(" + JSON.stringify(localInitial) + ")");
    console.log('PREPARE_RESULT', JSON.stringify(prep));
    check(Array.isArray(prep.metrics) && prep.metrics.join(',') === '2,2,1,2', 'initial-plan-add-update-delete-unchanged', prep.metrics.join(','));
    check(prep.plan && prep.plan.add === 2 && prep.plan.update === 2 && prep.plan.delete === 1 && prep.plan.unchanged === 2, 'initial-plan-counts', JSON.stringify(prep.plan));
    check(prep.planHidden === false, 'plan-panel-visible');
    check(prep.startDisabled === false, 'start-update-enabled');
    const resolveTest = await evaluate("window.__qaBrowser.testResolveGameRoot()");
    console.log('RESOLVE_ROOT_TEST', JSON.stringify(resolveTest));
    check(resolveTest.resolved && resolveTest.resolved.nested === true && resolveTest.resolved.name === 'game-root', 'nested-game-root-auto-detected');
    check(resolveTest.wrongFolderError.includes('game/play/play.js'), 'wrong-folder-is-rejected-with-guidance');

    await evaluate("document.getElementById('plan-panel').scrollIntoView({ block: 'start' }); window.scrollBy(0, -18); 'ok'");
    await sleep(400);
    await screenshot('updater_page_qa_02_plan.png');

    const optionLabels = await evaluate("Array.from(document.querySelectorAll('.options label')).map((node) => node.textContent.trim()).join(' ')");
    console.log('CLEANUP_OPTIONS', JSON.stringify(optionLabels));
    check(optionLabels.includes('只删除') && optionLabels.includes('game/') && optionLabels.includes('updater/'), 'cleanup-ui-states-safe-scope');
    check(optionLabels.includes('严格镜像') === false, 'strict-tools-ui-removed');

    const applyResult = await evaluate("window.__qaBrowser.applyUpdate()");
    console.log('APPLY_RESULT', JSON.stringify(applyResult));
    check(applyResult.statusKind === 'success' && applyResult.statusText.includes('更新完成'), 'ui-update-complete');
    check(applyResult.startDisabled === true && applyResult.state.busy === false, 'update-controls-after-success');
    const verifyPaths = [
      'README.md', 'game/README.md', 'game/story.txt', 'game/engine.js', 'game/new-file.js', 'game/obsolete.js', 'game/debug.log',
      'tools/tool.bin', 'tools/extra-source.mjs', 'vendor/lib.js', 'vendor/obsolete.css',
      'updater/theme.css', 'updater/manifest.json',
    ];
    const filesAfter = await evaluate("window.__qaBrowser.readFiles(" + JSON.stringify(verifyPaths) + ")");
    console.log('FILES_AFTER', JSON.stringify(filesAfter));
    const expectedFiles = {
      'README.md': 'KEEP README',
      'game/README.md': 'KEEP GAME README',
      'game/story.txt': 'SAME',
      'game/engine.js': 'NEW-ENGINE-V2',
      'game/new-file.js': 'BRAND NEW',
      'game/obsolete.js': null,
      'game/debug.log': 'KEEP LOG',
      'tools/tool.bin': 'TOOL-V2',
      'tools/extra-source.mjs': 'PRESERVE IN SAFE MODE',
      'vendor/lib.js': 'VENDOR-V2',
      'vendor/obsolete.css': 'REMOVE VENDOR',
      'updater/theme.css': 'NEW-THEME',
      'updater/manifest.json': '{}',
    };
    for (const relPath of Object.keys(expectedFiles)) {
      check(filesAfter[relPath] === expectedFiles[relPath], 'file-after-update-' + relPath.replace(/[^a-z0-9]+/gi, '-'), JSON.stringify(filesAfter[relPath]));
    }
    const requestedFiles = fixtureRequests.slice(fileCountBefore);
    console.log('FIXTURE_FILE_REQUESTS', JSON.stringify(requestedFiles));
    check(requestedFiles.includes('/game/engine.js') && requestedFiles.includes('/game/new-file.js') && requestedFiles.includes('/vendor/lib.js') && requestedFiles.includes('/updater/theme.css'), 'changed-files-downloaded');
    check(!requestedFiles.includes('/game/story.txt') && !requestedFiles.includes('/tools/tool.bin'), 'unchanged-files-not-downloaded');
    check(requestedFiles.includes('/updater/manifest.json'), 'manifest-fetched-from-fixture');
    check(!requestedFiles.includes('/game/obsolete.js') && !requestedFiles.includes('/updater/manifest.json.json'), 'no-invalid-request');

    await evaluate("document.getElementById('plan-panel').scrollIntoView({ block: 'start' }); window.scrollBy(0, -18); 'ok'");
    await sleep(400);
    await screenshot('updater_page_qa_03_after_sync.png');

    const rescanResult = await evaluate("window.__qaBrowser.rescan()");
    console.log('RESCAN_RESULT', JSON.stringify(rescanResult));
    check(Array.isArray(rescanResult.metrics) && rescanResult.metrics.join(',') === '0,0,0,6', 'rescan-shows-clean-safe-state', rescanResult.metrics.join(','));
    collectIssues('synthetic_flow');
    const cleaned = await evaluate("window.__qaBrowser.cleanup()");
    check(cleaned === true, 'qa-opfs-cleanup');

    // Start menu: the seventh entry (after the new tutorial entry) should fit the viewport and link to the updater.
    await ws.send('Page.navigate', { url: ORIGIN + '/game/' });
    await waitFor("document.readyState === 'complete' && !!document.getElementById('start-button')", 'start menu', 30000);
    await sleep(900);
    const readMenu = "(() => { const items = Array.from(document.querySelectorAll('.start-menu .menu-item')).map((el) => { const r = el.getBoundingClientRect(); return { id: el.id, label: (el.querySelector('.menu-label') || el).textContent.trim(), href: el.href || '', target: el.getAttribute('target') || '', tag: el.tagName, top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; }); const update = items.find((item) => item.id === 'update-button'); return { items, count: items.length, viewport: { width: window.innerWidth, height: window.innerHeight }, update: update || null, fits: items.every((item) => item.width > 0 && item.height > 0 && item.top >= -0.5 && item.bottom <= window.innerHeight + 0.5 && item.left >= 0 && item.right <= window.innerWidth + 0.5) }; })()";
    const menuDefault = await evaluate(readMenu);
    console.log('START_MENU_DEFAULT', JSON.stringify(menuDefault));
    check(menuDefault.count === 7, 'start-menu-seven-items', String(menuDefault.count));
    check(menuDefault.fits === true, 'start-menu-fits-default-viewport');
    check(menuDefault.update && menuDefault.update.tag === 'A' && menuDefault.update.href === ORIGIN + '/updater/' && menuDefault.update.target === '_blank', 'start-menu-update-link');
    check(menuDefault.items.some((item) => item.label.includes('检查更新')), 'start-menu-update-label');
    await ws.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await sleep(500);
    const menuSmall = await evaluate(readMenu);
    console.log('START_MENU_1366x768', JSON.stringify(menuSmall));
    check(menuSmall.fits === true, 'start-menu-fits-1366x768');
    check(menuSmall.update && menuSmall.update.href === ORIGIN + '/updater/', 'start-menu-update-link-small');
    await screenshot('updater_page_qa_04_start_menu.png');
    await ws.send('Emulation.clearDeviceMetricsOverride');
    await sleep(300);
    await evaluate("document.getElementById('devnotes-button').click(); 'ok'");
    await waitFor("!!document.getElementById('devnotes-modal') && !document.getElementById('devnotes-modal').hidden", 'devnotes modal', 5000);
    await sleep(250);
    const devnotesInfo = await evaluate("(() => { const modal = document.getElementById('devnotes-modal'); return { hasSection: modal.textContent.includes('增量更新'), hasUpdater: modal.textContent.includes('检查更新'), title: document.getElementById('devnotes-title').textContent }; })()");
    console.log('DEVNOTES', JSON.stringify(devnotesInfo));
    check(devnotesInfo.hasSection === true && devnotesInfo.hasUpdater === true, 'devnotes-mentions-updater');
    await evaluate("document.getElementById('devnotes-done').click(); 'ok'");
    await waitFor("document.getElementById('devnotes-modal').hidden", 'devnotes closed', 5000);
    collectIssues('start_menu');
  } finally {
    try { if (ws) ws.close(); } catch (error) {}
    try { if (child) child.kill(); } catch (error) {}
    await closeServer(siteServer);
    await closeServer(fixtureServer);
    await sleep(400);
    try { await rm(PROFILE, { recursive: true, force: true }); } catch (error) {}
  }
}

let fatalError = null;
try {
  await main();
} catch (error) {
  fatalError = error;
  console.log('FATAL', error && error.stack ? error.stack : String(error));
}
console.log('ISSUES', JSON.stringify(allBrowserIssues));
console.log('CHECKS', JSON.stringify({ failed: checksFailed }));
console.log('UPDATER_PAGE_QA', fatalError || checksFailed || allBrowserIssues.length ? 'FAIL' : 'PASS');
await mkdir(OUT, { recursive: true });
await writeFile(QA_LOG, logLines.join('\n') + '\n', 'utf8');
process.exitCode = fatalError || checksFailed || allBrowserIssues.length ? 1 : 0;
