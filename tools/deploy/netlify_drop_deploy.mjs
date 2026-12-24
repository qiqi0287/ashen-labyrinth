import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
const EDGE='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROJECT='D:/软件工程设计/3D-Game-TermProject';
const OUT=PROJECT+'/docs/game';
const ZIP=PROJECT+'/dist/dania-web.zip';
const PORT=9338; const PROFILE=path.join(process.env.TEMP||'C:/Users/qiqi/AppData/Local/Temp','netlify-deploy-'+Date.now());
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
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
let child=null, ws=null;
async function getTargets(){ const r=await fetch('http://127.0.0.1:'+PORT+'/json/list'); return r.json(); }
async function ev(expr){ const r=await ws.send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true}); if(r.exceptionDetails) throw new Error(r.exceptionDetails.text+' '+(r.exceptionDetails.exception?.description||'')); return r.result?r.result.value:undefined; }
async function waitFor(expr,label,timeout=120000){ const t=Date.now(); while(Date.now()-t<timeout){ try{ if(await ev(expr)) return true; }catch{} await sleep(500); } throw new Error('timeout '+label); }
async function shot(name){ const r=await ws.send('Page.captureScreenshot',{format:'png',fromSurface:true}); await writeFile(path.join(OUT,name),Buffer.from(r.data,'base64')); console.log('SHOT',name); }
try{
  await mkdir(OUT,{recursive:true});
  child=spawn(EDGE,['--headless=new','--hide-scrollbars','--no-first-run','--no-default-browser-check','--disable-background-timer-throttling','--disable-renderer-backgrounding','--window-size=1600,1000','--remote-debugging-port='+PORT,'--user-data-dir='+PROFILE,'about:blank'],{stdio:'ignore',windowsHide:true});
  let target=null; for(let i=0;i<80;i++){ try{ target=(await getTargets()).find(t=>t.type==='page'); if(target) break; }catch{} await sleep(500); }
  ws=new MiniWS(target.webSocketDebuggerUrl); await ws.connect(); await ws.send('Runtime.enable'); await ws.send('Page.enable'); await ws.send('DOM.enable'); await ws.send('Network.enable'); await ws.send('Page.navigate',{url:'https://app.netlify.com/drop'});
  await waitFor("document.readyState==='complete'",'load',60000);
  await sleep(3000);
  const doc=await ws.send('DOM.getDocument',{depth:-1});
  const q=await ws.send('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'input[type="file"][accept*=".zip"]'});
  console.log('FILE_INPUT_NODE', JSON.stringify(q));
  if(!q.nodeId) throw new Error('Netlify file input not found');
  await ws.send('DOM.setFileInputFiles',{nodeId:q.nodeId, files:[ZIP]});
  console.log('FILE_SET', ZIP);
  let last=''; let finished=false;
  for(let i=0;i<80;i++){
    await sleep(2000);
    let info;
    try{ info=await ev("({url:location.href,text:document.body.innerText.slice(0,6000),inputs:document.querySelectorAll('input[type=file]').length})"); }catch(e){ continue; }
    if(info.url!==last){ console.log('PAGE_URL',info.url); last=info.url; }
    if(i%5===0){ console.log('PAGE_STATE',i,JSON.stringify(info.text.slice(0,800))); await shot('netlify_drop_progress.png'); }
    const text=info.text;
    const working=/publishing your project|optimizing your assets|bundling your files|uploading your project|please wait/i.test(text);
    const urlMatch=(info.url.match(/https:\/\/(?!app\.)[a-z0-9-]+\.netlify\.app[^\s)]*/i) || text.match(/https:\/\/(?!app\.)[a-z0-9-]+\.netlify\.app[^\s)]*/i));
    const failed=/couldn.t publish your project|we couldn.t publish/i.test(text);
    if(failed){ console.log('NETLIFY_ERROR', text.slice(0,1200)); finished=true; break; }
    if(!working && urlMatch){ finished=true; console.log('NETLIFY_READY', JSON.stringify({url:info.url, match:urlMatch[0], text:info.text.slice(0,3000)})); break; }
    if(i%5===0){ console.log('WAITING', i, 'working='+working, 'urls='+JSON.stringify((text.match(/https:\/\/[a-z0-9.-]+/g)||[]).slice(0,8))); }
  }
  await shot('netlify_drop_result.png');
  console.log('FINAL_URL', await ev('location.href'));
  console.log('FINAL_TEXT', (await ev('document.body.innerText')).slice(0,3000));
  console.log('NETLIFY_DEPLOY_SCRIPT_END');
}catch(e){ console.error('NETLIFY_DEPLOY_FAIL', e.stack||e); try{ await shot('netlify_drop_failure.png'); }catch{} }
finally{ try{ws&&ws.close();}catch{} try{child&&spawnSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore'});}catch{} await sleep(300); try{await rm(PROFILE,{recursive:true,force:true});}catch{} }
