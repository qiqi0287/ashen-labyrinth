// Builds updater/manifest.json from the published site staging.
// The manifest describes the game-side files the online incremental updater may sync.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_IGNORE_PATTERNS, isIgnored, validateManifest } from '../../updater/core.js';

export const MANAGED_ROOTS = ['game/', 'tools/', 'vendor/', 'updater/'];
// Safety policy after user feedback: extras in vendor/ and tools/ belong to source packages,
// full Three.js checkouts and developer workspaces. Only delete obsolete files in the game runtime
// and updater folders; vendor/tools extras are preserved. Markdown docs are never managed.
export const DEFAULT_DELETE_SCOPES = ['game/', 'updater/'];
export const STRICT_DELETE_SCOPES = [];
export const MANIFEST_IGNORE_PATTERNS = DEFAULT_IGNORE_PATTERNS;
export const MANIFEST_REL_PATH = 'updater/manifest.json';

async function walkFiles(dir, rel = '') {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const childRel = rel ? rel + '/' + entry.name : entry.name;
    if (isIgnored(childRel, MANIFEST_IGNORE_PATTERNS)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walkFiles(fullPath, childRel));
    else if (entry.isFile()) out.push(childRel);
  }
  return out;
}

export async function buildSiteManifest(siteRoot, { label = '' } = {}) {
  const allFiles = await walkFiles(siteRoot);
  const managedFiles = allFiles.filter((rel) => MANAGED_ROOTS.some((root) => rel.startsWith(root)));
  const files = [];
  let totalBytes = 0;
  for (const rel of managedFiles.sort((a, b) => a.localeCompare(b))) {
    if (rel === MANIFEST_REL_PATH) continue;
    const buffer = await readFile(path.join(siteRoot, ...rel.split('/')));
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    files.push({ path: rel, size: buffer.length, sha256 });
    totalBytes += buffer.length;
  }
  const manifest = validateManifest({
    schema: 1,
    generatedAt: new Date().toISOString(),
    label: label || '',
    managed: MANAGED_ROOTS,
    deleteScopes: DEFAULT_DELETE_SCOPES,
    strictDeleteScopes: STRICT_DELETE_SCOPES,
    ignore: MANIFEST_IGNORE_PATTERNS,
    files,
  });
  manifest.totalBytes = totalBytes;
  manifest.fileCount = files.length;
  return manifest;
}

export async function writeSiteManifest(siteRoot, options = {}) {
  const manifest = await buildSiteManifest(siteRoot, options);
  const outputPath = path.join(siteRoot, ...MANIFEST_REL_PATH.split('/'));
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return manifest;
}

async function main() {
  const siteRoot = path.resolve(process.argv[2] || 'dist/dania-web');
  const label = process.env.GAME_UPDATE_LABEL || '';
  const manifest = await writeSiteManifest(siteRoot, { label });
  console.log('UPDATE_MANIFEST_WRITTEN', MANIFEST_REL_PATH, 'files=' + manifest.files.length, 'bytes=' + manifest.totalBytes, 'generatedAt=' + manifest.generatedAt);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => { console.error(error); process.exitCode = 1; });
}
