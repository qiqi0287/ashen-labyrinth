/* 零依赖静态服务器：node tools/serve.mjs
 * 默认 http://127.0.0.1:8123/，可用 PORT / HOST 环境变量覆盖。
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 8123);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.fbx': 'application/octet-stream',
  '.stl': 'model/stl',
  '.wasm': 'application/wasm',
  '.ktx2': 'image/ktx2',
  '.dds': 'image/vnd-ms.dds',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

const server = createServer(async (request, response) => {
  try {
    if (!request.url) throw new Error('empty url');
    const url = new URL(request.url, 'http://localhost');
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch (_) { pathname = url.pathname; }
    if (pathname.endsWith('/')) pathname += 'index.html';

    const filePath = resolve(root, normalize(pathname).replace(/^[\\/]+/, ''));
    if (filePath !== root && !filePath.startsWith(root + sep)) {
      response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Forbidden');
      return;
    }

    let info;
    try {
      info = await stat(filePath);
    } catch (_) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found: ' + pathname);
      return;
    }

    let target = filePath;
    if (info.isDirectory()) target = join(filePath, 'index.html');

    const body = await readFile(target);
    const type = MIME[extname(target).toLowerCase()] || 'application/octet-stream';
    response.writeHead(200, {
      'Content-Type': type,
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
    });
    if (request.method === 'HEAD') response.end();
    else response.end(body);
  } catch (err) {
    response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Server error: ' + (err && err.message ? err.message : err));
  }
});

server.listen(port, host, () => {
  console.log(`Tripo Lab running at http://${host}:${port}/`);
  console.log('Press Ctrl+C to stop.');
});
