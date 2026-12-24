// QA for the incremental updater's pure planning logic and deploy-time manifest builder.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_IGNORE_PATTERNS,
  isIgnored,
  planUpdate,
  scopesForOptions,
  validateManifest,
} from '../../updater/core.js';
import { buildSiteManifest, writeSiteManifest } from '../deploy/game_update_manifest.mjs';

const logLines = [];
const originalLog = console.log.bind(console);
console.log = (...args) => { const line = args.map((value) => typeof value === 'string' ? value : JSON.stringify(value)).join(' '); logLines.push(line); originalLog(...args); };

const results = [];
let failed = 0;
function check(name, fn) {
  try { fn(); results.push({ name, ok: true }); console.log('PASS', name); }
  catch (error) { failed += 1; results.push({ name, ok: false, error: error.message }); console.log('FAIL', name, '-', error.message); }
}
async function checkAsync(name, fn) {
  try { await fn(); results.push({ name, ok: true }); console.log('PASS', name); }
  catch (error) { failed += 1; results.push({ name, ok: false, error: error.message }); console.log('FAIL', name, '-', error.message); }
}

const H = (value) => createHash('sha256').update(value).digest('hex');

const manifest = validateManifest({
  schema: 1,
  generatedAt: '2026-12-22T00:00:00.000Z',
  managed: ['game/', 'tools/', 'vendor/', 'updater/'],
  deleteScopes: ['game/', 'updater/'],
  strictDeleteScopes: [],
  ignore: DEFAULT_IGNORE_PATTERNS,
  files: [
    { path: 'game/a.js', size: 10, sha256: H('a'.repeat(10)) },
    { path: 'game/b.js', size: 12, sha256: H('b'.repeat(12)) },
    { path: 'game/missing.js', size: 7, sha256: H('missing') },
    { path: 'game/resized.js', size: 14, sha256: H('resized') },
    { path: 'tools/t.txt', size: 5, sha256: H('tools') },
    { path: 'updater/updater.js', size: 3, sha256: H('ui') },
  ],
});

const localFiles = [
  { path: 'game/a.js', size: 10, sha256: H('a'.repeat(10)) },
  { path: 'game/b.js', size: 12, sha256: H('x'.repeat(12)) },
  { path: 'game/resized.js', size: 13, sha256: null },
  { path: 'game/old.js', size: 3, sha256: null },
  { path: 'game/README.md', size: 4, sha256: null },
  { path: 'game/launch.log', size: 9, sha256: null },
  { path: 'tools/t.txt', size: 5, sha256: H('tools') },
  { path: 'tools/extra.mjs', size: 4, sha256: null },
  { path: 'tools/character-base/README.md', size: 4, sha256: null },
  { path: 'vendor/old.bin', size: 4, sha256: null },
  { path: 'updater/old.css', size: 4, sha256: null },
  { path: 'updater/manifest.json', size: 4, sha256: null },
  { path: 'tools/node_modules/pkg/index.js', size: 4, sha256: null },
  { path: 'README.md', size: 4, sha256: null },
];

check('manifest validation accepts the supported schema', () => {
  assert.equal(manifest.schema, 1);
  assert.equal(manifest.files.length, 6);
  assert.equal(manifest.managed.length, 4);
});
check('manifest validation rejects path traversal', () => {
  assert.throws(() => validateManifest({ ...manifest, files: [{ path: 'game/../secret.txt', size: 1, sha256: H('x') }] }));
  assert.throws(() => validateManifest({ ...manifest, files: [{ path: '../README.md', size: 1, sha256: H('x') }] }));
});
check('manifest validation rejects duplicates and out-of-scope files', () => {
  assert.throws(() => validateManifest({ ...manifest, files: [manifest.files[0], manifest.files[0]] }));
  assert.throws(() => validateManifest({ ...manifest, files: [{ path: 'docs/a.md', size: 1, sha256: H('x') }] }));
});
check('manifest validation rejects bad hashes and out-of-scope delete scopes', () => {
  assert.throws(() => validateManifest({ ...manifest, files: [{ path: 'game/bad.js', size: 1, sha256: 'not-a-hash' }] }));
  assert.throws(() => validateManifest({ ...manifest, deleteScopes: ['docs/'] }));
});
check('ignore rules cover logs, temp files, hidden paths and dependency directories', () => {
  assert.equal(isIgnored('game/launch.log'), true);
  assert.equal(isIgnored('game/theme.css'), false);
  assert.equal(isIgnored('game/.hidden/x.js'), true);
  assert.equal(isIgnored('tools/extra.bak'), true);
  assert.equal(isIgnored('tools/node_modules/pkg/index.js'), true);
  assert.equal(isIgnored('updater/manifest.json'), true);
  assert.equal(isIgnored('tools/README.md'), true);
  assert.equal(isIgnored('game/README.md'), true);
  assert.equal(isIgnored('tools/design-notes.txt'), false);
});
check('default plan adds, updates and deletes exactly the expected files', () => {
  const plan = planUpdate(manifest, localFiles, { cleanup: true });
  assert.deepEqual(plan.adds.map((f) => f.path), ['game/missing.js', 'updater/updater.js']);
  assert.deepEqual(plan.updates.map((f) => [f.path, f.reason]), [['game/b.js', 'hash'], ['game/resized.js', 'size']]);
  assert.deepEqual(plan.deletes.map((f) => f.path), ['game/old.js', 'updater/old.css']);
  assert.equal(plan.counts.unchanged, 2);
  assert.equal(plan.counts.add, 2);
  assert.equal(plan.counts.update, 2);
  assert.equal(plan.counts.delete, 2);
  assert.equal(plan.downloadBytes, 12 + 14 + 7 + 3);
});
check('safe cleanup preserves tools/, vendor/ extras and ignores docs/logs/node_modules', () => {
  const plan = planUpdate(manifest, localFiles, { cleanup: true });
  assert.equal(plan.deletes.some((f) => f.path.startsWith('tools/')), false);
  assert.equal(plan.deletes.some((f) => f.path.startsWith('vendor/')), false);
  assert.equal(plan.deletes.some((f) => f.path.endsWith('.log')), false);
  assert.equal(plan.deletes.some((f) => f.path.endsWith('.md')), false);
  assert.equal(plan.deletes.some((f) => f.path.includes('node_modules')), false);
  assert.equal(plan.deletes.some((f) => f.path === 'updater/manifest.json'), false);
  assert.equal(plan.deletes.some((f) => f.path === 'README.md'), false);
});
check('default cleanup scopes cover only game/ and updater/', () => {
  assert.deepEqual(scopesForOptions(manifest, { cleanup: true }), ['game/', 'updater/']);
  assert.deepEqual(scopesForOptions(manifest, { cleanup: true, strict: true }), ['game/', 'updater/']);
});
check('cleanup can be disabled', () => {
  const plan = planUpdate(manifest, localFiles, { cleanup: false });
  assert.equal(plan.deletes.length, 0);
  assert.equal(plan.adds.length, 2);
});
check('same-size local files without a SHA are conservatively updated', () => {
  const one = validateManifest({ ...manifest, files: [manifest.files[0]] });
  const plan = planUpdate(one, [{ path: 'game/a.js', size: 10 }]);
  assert.equal(plan.updates.length, 1);
  assert.equal(plan.updates[0].reason, 'hash');
});

const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'ashen-updater-qa-'));
const site = path.join(tempRoot, 'site');
await checkAsync('deploy-time manifest generator selects and hashes managed files only', async () => {
  const fixtures = {
    'game/index.html': '<!doctype html>game',
    'game/play/play.js': 'console.log("play")',
    'game/theme.css': 'body{}',
    'game/README.md': 'game doc',
    'game/launch.log': 'runtime log',
    'game/.secret': 'hidden',
    'tools/asset.bin': 'asset-bytes',
    'tools/qa/extra.mjs': 'qa-extra',
    'tools/README.md': 'tools doc',
    'tools/character-base/README.md': 'tool doc',
    'vendor/three/three.module.js': 'three',
    'updater/index.html': '<!doctype html>updater',
    'updater/README.md': 'updater doc',
    'updater/manifest.json': 'stale-manifest',
    'README.md': 'root readme',
    '.nojekyll': '',
    'docs/ignored.md': 'not managed',
  };
  for (const [rel, content] of Object.entries(fixtures)) {
    const full = path.join(site, ...rel.split('/'));
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, content, 'utf8');
  }
  const built = await buildSiteManifest(site, { label: 'qa-label' });
  const paths = built.files.map((f) => f.path);
  assert.deepEqual(paths, [
    'game/index.html', 'game/play/play.js', 'game/theme.css',
    'tools/asset.bin', 'tools/qa/extra.mjs', 'updater/index.html', 'vendor/three/three.module.js',
  ]);
  assert.equal(built.label, 'qa-label');
  assert.equal(built.files.some((f) => f.path === 'updater/manifest.json'), false);
  assert.equal(built.files.some((f) => f.path.startsWith('docs/')), false);
  assert.equal(built.files.some((f) => f.path === 'README.md'), false);
  assert.equal(built.files.some((f) => /\.md$/i.test(f.path)), false);
  assert.deepEqual(built.deleteScopes, ['game/', 'updater/']);
  assert.deepEqual(built.strictDeleteScopes, []);
  assert.equal(built.ignore.includes('*.md'), true);
  for (const file of built.files) {
    assert.equal(file.sha256, H(fixtures[file.path]), 'hash mismatch for ' + file.path);
  }
  const written = await writeSiteManifest(site, { label: 'qa-label' });
  const saved = JSON.parse(await readFile(path.join(site, 'updater', 'manifest.json'), 'utf8'));
  assert.equal(saved.schema, 1);
  assert.equal(saved.files.length, built.files.length);
  assert.equal(saved.fileCount, built.files.length);
  assert.equal(saved.totalBytes, built.totalBytes);
  assert.equal(written.generatedAt, saved.generatedAt);
});
await checkAsync('generated manifest validates and hashes all selected files from disk', async () => {
  const saved = JSON.parse(await readFile(path.join(site, 'updater', 'manifest.json'), 'utf8'));
  const validated = validateManifest(saved);
  for (const file of validated.files) {
    const buffer = await readFile(path.join(site, ...file.path.split('/')));
    assert.equal(buffer.length, file.size);
    assert.equal(createHash('sha256').update(buffer).digest('hex'), file.sha256);
  }
});

await rm(tempRoot, { recursive: true, force: true });
console.log('UPDATER_CORE_QA', 'checks=' + results.length, 'failed=' + failed);
if (results.some((r) => !r.ok)) {
  console.log('FAILED', JSON.stringify(results.filter((r) => !r.ok)));
  process.exitCode = 1;
}
const logPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'game', 'updater_core_qa_log.txt');
await mkdir(path.dirname(logPath), { recursive: true });
await writeFile(logPath, logLines.join('\n') + '\n', 'utf8');
