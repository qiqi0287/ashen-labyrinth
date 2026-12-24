// Three.js GLTFLoader QA for the monster GLBs: static server + headless Edge (CDP) + screenshots.
// Run from project root:  node tools/monster-assets/qa/three_glb_qa.mjs
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');
const OUT = path.join(ROOT, 'tools', 'monster-assets', 'qa', 'three');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const HTTP_PORT = 8791;
const CDP_PORT = 9347;
const PROFILE = path.join(process.env.TEMP || 'C:/Users/qiqi/AppData/Local/Temp', 'ashen-monster-qa-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost');
    let rel = decodeURIComponent(u.pathname);
    const file = path.resolve(ROOT, '.' + rel);
    if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  } catch (e) { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(HTTP_PORT, '127.0.0.1', r));

class MiniWS {
  constructor(url) { this.url = new URL(url); this.nextId = 1; this.pending = new Map(); this.buffer = Buffer.alloc(0); this.fragments = []; this.handshake = false; this.events = []; }
  connect() {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      const socket = net.connect(Number(this.url.port), this.url.hostname);
      this.socket = socket;
      socket.on('connect', () => socket.write('GET ' + this.url.pathname + (this.url.search || '') + ' HTTP/1.1\r\nHost: ' + this.url.host + '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ' + key + '\r\nSec-WebSocket-Version: 13\r\n\r\n'));
      socket.on('data', (chunk) => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        if (!this.handshake) {
          const end = this.buffer.indexOf('\r\n\r\n'); if (end < 0) return;
          const headers = this.buffer.subarray(0, end).toString('latin1'); this.buffer = this.buffer.subarray(end + 4);
          if (!/^HTTP\/1\.1 101/i.test(headers)) return reject(new Error('WS handshake failed'));
          this.handshake = true; resolve();
        }
        this.drain();
      });
      socket.on('error', reject);
      socket.on('close', () => { for (const { reject } of this.pending.values()) reject(new Error('WS closed')); this.pending.clear(); });
    });
  }
  drain() {
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0], b1 = this.buffer[1], fin = (b0 & 0x80) !== 0, opcode = b0 & 0x0f, masked = (b1 & 0x80) !== 0;
      let length = b1 & 0x7f, offset = 2;
      if (length === 126) { if (this.buffer.length < 4) return; length = this.buffer.readUInt16BE(2); offset = 4; }
      else if (length === 127) { if (this.buffer.length < 10) return; length = this.buffer.readUInt32BE(6); offset = 10; }
      let mask = null; if (masked) { if (this.buffer.length < offset + 4) return; mask = this.buffer.subarray(offset, offset + 4); offset += 4; }
      if (this.buffer.length < offset + length) return;
      const payload = Buffer.from(this.buffer.subarray(offset, offset + length));
      if (masked) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      this.buffer = this.buffer.subarray(offset + length);
      if (opcode === 0x01 || opcode === 0x00) { this.fragments.push(payload); if (fin) { const text = Buffer.concat(this.fragments).toString('utf8'); this.fragments = []; this.handleText(text); } }
      else if (opcode === 0x08) this.socket.end();
      else if (opcode === 0x09) this.writeFrame(0x0a, payload);
    }
  }
  handleText(text) {
    let m; try { m = JSON.parse(text); } catch { return; }
    if (m.id && this.pending.has(m.id)) { const { resolve, reject } = this.pending.get(m.id); this.pending.delete(m.id); if (m.error) reject(new Error(m.error.message)); else resolve(m.result); }
    else if (m.method) this.events.push(m);
  }
  writeFrame(opcode, payload) {
    const len = payload.length; let header;
    if (len < 126) header = Buffer.from([0x80 | opcode, 0x80 | len]);
    else if (len < 65536) { header = Buffer.alloc(4); header[0] = 0x80 | opcode; header[1] = 0x80 | 126; header.writeUInt16BE(len, 2); }
    else { header = Buffer.alloc(10); header[0] = 0x80 | opcode; header[1] = 0x80 | 127; header.writeUInt32BE(0, 2); header.writeUInt32BE(len, 6); }
    const mask = crypto.randomBytes(4); const masked = Buffer.alloc(len);
    for (let i = 0; i < len; i++) masked[i] = payload[i] ^ mask[i % 4];
    this.socket.write(Buffer.concat([header, mask, masked]));
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.writeFrame(0x01, Buffer.from(JSON.stringify({ id, method, params }), 'utf8'));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('CDP timeout ' + method)); } }, 60000);
    });
  }
  close() { try { this.socket.destroy(); } catch {} }
}

async function getTargets() { const r = await fetch('http://127.0.0.1:' + CDP_PORT + '/json/list'); return r.json(); }
let child = null, ws = null;
const problems = [];
const check = (ok, label, detail = '') => { console.log('CHECK', ok ? 'PASS' : 'FAIL', label, detail); if (!ok) problems.push(label + ' ' + detail); };

async function evaluate(expression) {
  const r = await ws.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('JS exception: ' + (r.exceptionDetails.text || JSON.stringify(r.exceptionDetails)));
  return r.result ? r.result.value : undefined;
}
async function waitFor(expression, label, timeout = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { if (await evaluate(expression)) return true; } catch {}
    await sleep(300);
  }
  throw new Error('timeout waiting for ' + label);
}
async function shot(name) {
  const r = await ws.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(path.join(OUT, name), Buffer.from(r.data, 'base64'));
  console.log('SHOT', name);
}

try {
  await mkdir(OUT, { recursive: true });
  child = spawn(EDGE, ['--headless=new', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--window-size=1280,900', '--remote-debugging-port=' + CDP_PORT, '--user-data-dir=' + PROFILE, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let target = null;
  for (let i = 0; i < 80; i++) { try { const ts = await getTargets(); target = ts.find((t) => t.type === 'page'); if (target) break; } catch {} await sleep(400); }
  if (!target) throw new Error('Edge target not found');
  ws = new MiniWS(target.webSocketDebuggerUrl); await ws.connect();
  await ws.send('Runtime.enable'); await ws.send('Page.enable'); await ws.send('Log.enable');
  const url = 'http://127.0.0.1:' + HTTP_PORT + '/tools/monster-assets/qa/three_glb_qa.html';
  await ws.send('Page.navigate', { url });
  await waitFor('window.__glbQa && window.__glbQa.ready === true', 'glb qa ready', 90000);
  await sleep(600);
  const report = await evaluate('JSON.parse(JSON.stringify(window.__glbQa.report))');
  await writeFile(path.join(OUT, 'three_qa_report.json'), JSON.stringify(report, null, 2));
  console.log('WEBGL', JSON.stringify(report.webgl));
  console.log('MODELS', JSON.stringify(report.models, (k, v) => (k === 'meshes' ? undefined : v)));
  for (const id of ['ximang', 'xiyi']) {
    const m = report.models[id];
    check(!!m, id + '-loaded');
    check(m && m.missing.length === 0, id + '-clips-present', JSON.stringify(m && m.clips.map((c) => c.name + ':' + c.duration)));
    check(m && Object.values(m.clipChecks).every((c) => c.ok), id + '-clips-playable', JSON.stringify(m && m.clipChecks));
    check(m && m.bbox && m.bbox.size[1] > 1.6 && m.bbox.size[1] < 2.2, id + '-height', JSON.stringify(m && m.bbox.size));
  }
  const xiyiMats = report.models.xiyi.materials;
  const mist = xiyiMats.find((m) => m.name === 'MAT_xiyi_mist');
  check(!!mist && mist.alphaMode === 'BLEND', 'xiyi-mist-alphaMode-BLEND', JSON.stringify(mist));
  const mistRuntime = (report.models.xiyi.runtimeMeshes || []).flatMap((x) => x.materials).find((m) => m.name === 'MAT_xiyi_mist');
  check(!!mistRuntime && mistRuntime.transparent === true && mistRuntime.depthWrite === false, 'xiyi-mist-transparent-depthWrite-false', JSON.stringify(mistRuntime));
  // v1.9.1: the outer ghost robe must also be an alpha-blended, double-sided, self-lit material.
  const robe = xiyiMats.find((m) => m.name === 'MAT_xiyi_robe');
  check(!!robe && robe.alphaMode === 'BLEND' && robe.doubleSided === true && robe.baseColorTexture === true && robe.emissiveTexture === true, 'xiyi-robe-alphaMode-BLEND', JSON.stringify(robe));
  const robeRuntime = (report.models.xiyi.runtimeMeshes || []).flatMap((x) => x.materials).find((m) => m.name === 'MAT_xiyi_robe');
  check(!!robeRuntime && robeRuntime.transparent === true && robeRuntime.depthWrite === false && robeRuntime.mapHasAlpha === true && robeRuntime.emissiveMap === true, 'xiyi-robe-transparent-mapHasAlpha-emissiveMap', JSON.stringify(robeRuntime));
  check(report.models.xiyi.meshes.some((m) => m.skinned && m.bones > 10), 'xiyi-skinnedmesh', '');
  check(report.errors.length === 0, 'no-page-errors', JSON.stringify(report.errors));

  await shot('three_both_idle.png');
  await evaluate("window.__glbQa.showSolo('xiyi'); window.__glbQa.setClipAndRender('xiyi','Float',0.9); true");
  await sleep(300); await shot('three_xiyi_float.png');
  await evaluate("window.__glbQa.setClipAndRender('xiyi','Dispel',0.44); true");
  await sleep(250); await shot('three_xiyi_dispel.png');
  await evaluate("window.__glbQa.setClipAndRender('xiyi','Loom',0.4); true");
  await sleep(250); await shot('three_xiyi_loom.png');
  await evaluate("window.__glbQa.showSolo('ximang'); window.__glbQa.setClipAndRender('ximang','Idle',0.8); true");
  await sleep(300); await shot('three_ximang_idle.png');
  await evaluate("window.__glbQa.setClipAndRender('ximang','Attack',0.42); true");
  await sleep(250); await shot('three_ximang_attack.png');
  await evaluate("window.__glbQa.setClipAndRender('ximang','Run',0.25); true");
  await sleep(250); await shot('three_ximang_run.png');
  // error event log from console
  const lateErrors = ws.events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => JSON.stringify(e.params.exceptionDetails.text || ''));
  check(lateErrors.length === 0, 'no-runtime-exceptions', JSON.stringify(lateErrors));
  console.log('RESULT', problems.length ? 'FAIL' : 'PASS', JSON.stringify(problems));
} catch (e) {
  console.log('QA_ERROR', e && e.stack || e);
  problems.push(String(e));
} finally {
  try { if (ws) { await ws.send('Browser.close').catch(() => {}); ws.close(); } } catch {}
  try { if (child) child.kill(); } catch {}
  try { server.close(); } catch {}
  await sleep(500);
  try { await rm(PROFILE, { recursive: true, force: true }); } catch {}
  process.exit(problems.length ? 1 : 0);
}