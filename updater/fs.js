// File System Access API helpers for the incremental updater.
import { DEFAULT_IGNORE_PATTERNS, isIgnored } from './core.js';

const GAME_MARKER = 'game/play/play.js';

function normalizeRel(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

export function dirnameOf(relPath) {
  const parts = normalizeRel(relPath).split('/');
  parts.pop();
  return parts;
}

export function basenameOf(relPath) {
  const parts = normalizeRel(relPath).split('/');
  return parts[parts.length - 1];
}

export async function getDirectoryAt(root, relDir) {
  const parts = normalizeRel(relDir).split('/').filter(Boolean);
  let dir = root;
  for (const part of parts) dir = await dir.getDirectoryHandle(part);
  return dir;
}

async function findDirectoryAt(root, relDir) {
  try { return await getDirectoryAt(root, relDir); } catch (error) { if (error && error.name === 'NotFoundError') return null; throw error; }
}

async function getFileByPath(root, relPath) {
  const parts = normalizeRel(relPath).split('/');
  const name = parts.pop();
  const dir = await getDirectoryAt(root, parts.join('/'));
  return dir.getFileHandle(name);
}

async function hasFile(root, relPath) {
  try {
    const handle = await getFileByPath(root, relPath);
    const file = await handle.getFile();
    return !!file;
  } catch (error) {
    return false;
  }
}

export async function resolveGameRoot(rootHandle) {
  if (await hasFile(rootHandle, GAME_MARKER)) return { root: rootHandle, nested: false };
  const dirs = [];
  for await (const entry of rootHandle.values()) {
    if (entry.kind === 'directory') dirs.push(entry);
  }
  if (dirs.length === 1 && await hasFile(dirs[0], GAME_MARKER)) return { root: dirs[0], nested: true };
  throw new Error('没有在所选文件夹里找到 game/play/play.js。请选择包含 game/、tools/、vendor/ 的完整游戏根目录。');
}

async function walkDirectory(dirHandle, prefix, options) {
  for await (const [name, handle] of dirHandle.entries()) {
    const relPath = prefix + name;
    if (isIgnored(relPath, options.ignore)) continue;
    if (handle.kind === 'directory') {
      await walkDirectory(handle, relPath + '/', options);
    } else {
      const file = await handle.getFile();
      options.files.push({ path: relPath, size: file.size, sha256: null });
      options.handles.set(relPath, handle);
    }
  }
}

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export async function sha256Hex(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Scan every managed directory in the selected local game folder.
 * Only local files that match a manifest path and byte size need a SHA-256 hash.
 */
export async function scanLocalTree(rootHandle, manifest, { onProgress } = {}) {
  const files = [];
  const handles = new Map();
  const ignore = manifest.ignore || DEFAULT_IGNORE_PATTERNS;
  for (const rootPath of manifest.managed || []) {
    const relDir = normalizeRel(rootPath);
    const dirHandle = await findDirectoryAt(rootHandle, relDir);
    if (!dirHandle) continue;
    await walkDirectory(dirHandle, relDir ? relDir + '/' : '', { files, handles, ignore });
  }
  const manifestMap = new Map((manifest.files || []).map((file) => [file.path, file]));
  const needHash = files.filter((entry) => {
    const target = manifestMap.get(entry.path);
    return target && Number(target.size) === entry.size;
  });
  let hashed = 0;
  for (const entry of needHash) {
    const handle = handles.get(entry.path);
    const file = await handle.getFile();
    entry.sha256 = await sha256Hex(await file.arrayBuffer());
    hashed += 1;
    if (onProgress) onProgress({ phase: 'hash', path: entry.path, done: hashed, total: needHash.length });
  }
  return files;
}

async function writeBufferAt(root, relPath, buffer) {
  const parts = normalizeRel(relPath).split('/');
  const name = parts.pop();
  let dir = root;
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
  const fileHandle = await dir.getFileHandle(name, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer));
  } finally {
    await writable.close();
  }
}

async function removeEntryAt(root, relPath) {
  const parts = normalizeRel(relPath).split('/');
  const name = parts.pop();
  try {
    const dir = await getDirectoryAt(root, parts.join('/'));
    await dir.removeEntry(name);
  } catch (error) {
    if (error && error.name === 'NotFoundError') return false;
    throw error;
  }
  return true;
}

/**
 * Download, verify, write additions/updates, then delete obsolete entries.
 * fetchFile(entry) must resolve to an ArrayBuffer/Uint8Array.
 */
export async function applyUpdate(rootHandle, plan, { fetchFile, onProgress } = {}) {
  if (typeof fetchFile !== 'function') throw new Error('缺少文件下载函数');
  const writes = [...plan.adds, ...plan.updates];
  const totalBytes = writes.reduce((sum, file) => sum + Number(file.size || 0), 0);
  let doneBytes = 0;
  let written = 0;
  for (const entry of writes) {
    const buffer = await fetchFile(entry);
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (bytes.byteLength !== entry.size) throw new Error('文件大小校验失败：' + entry.path);
    const digest = await sha256Hex(bytes);
    if (digest !== entry.sha256) throw new Error('文件 SHA-256 校验失败：' + entry.path);
    await writeBufferAt(rootHandle, entry.path, bytes);
    written += 1;
    doneBytes += bytes.byteLength;
    if (onProgress) onProgress({ phase: 'write', path: entry.path, done: written, total: writes.length, doneBytes, totalBytes });
  }
  let deleted = 0;
  for (const entry of plan.deletes || []) {
    if (await removeEntryAt(rootHandle, entry.path)) deleted += 1;
    if (onProgress) onProgress({ phase: 'delete', path: entry.path, done: deleted, total: (plan.deletes || []).length });
  }
  return { written, deleted, doneBytes };
}
