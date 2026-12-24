// QA-only browser codec for dist/dania-web/updater tests. Loaded over HTTP by updater_page_qa.mjs.
// It drives the real UI, using the ?qa hook to substitute an OPFS directory for the native picker.
const TEST_DIR = 'qa-updater-sync';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hook() {
  if (!window.__ashenUpdaterQa) throw new Error('updater QA hook unavailable');
  return window.__ashenUpdaterQa;
}

function qaState() {
  return hook().getState();
}

function metrics() {
  return Array.from(document.querySelectorAll('#plan-summary .metric-value')).map((node) => Number(node.textContent));
}

async function waitUntil(predicate, label, timeout) {
  const started = Date.now();
  while (Date.now() - started < (timeout || 20000)) {
    if (predicate()) return;
    await sleep(70);
  }
  throw new Error('timeout waiting for ' + label);
}

async function writeTextFile(root, relPath, text) {
  const parts = relPath.split('/');
  const name = parts.pop();
  let dir = root;
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
  const fileHandle = await dir.getFileHandle(name, { create: true });
  const writer = await fileHandle.createWritable();
  await writer.write(new TextEncoder().encode(text));
  await writer.close();
}

export async function prepare(localFiles) {
  const storageRoot = await navigator.storage.getDirectory();
  try { await storageRoot.removeEntry(TEST_DIR, { recursive: true }); } catch (error) {}
  const root = await storageRoot.getDirectoryHandle(TEST_DIR, { create: true });
  window.__qaRoot = root;
  for (const [relPath, text] of Object.entries(localFiles)) await writeTextFile(root, relPath, text);
  window.confirm = () => true;
  await hook().selectDirectoryHandle(root);
  await waitUntil(() => !document.getElementById('plan-panel').hidden && metrics().length === 4, 'plan panel', 20000);
  const snapshot = qaState();
  return {
    metrics: metrics(),
    plan: snapshot.plan ? snapshot.plan.counts : null,
    folder: document.getElementById('folder-label').textContent,
    planHidden: document.getElementById('plan-panel').hidden,
    startDisabled: document.getElementById('start-update').disabled,
  };
}

export function readMetrics() {
  return metrics();
}

export async function applyUpdate() {
  const button = document.getElementById('start-update');
  if (button.disabled) throw new Error('start update button is disabled');
  button.click();
  await waitUntil(() => document.getElementById('update-status').textContent.includes('更新完成'), 'update complete', 30000);
  return {
    statusKind: document.getElementById('update-status').dataset.kind || '',
    statusText: document.getElementById('update-status').textContent,
    folderStatus: document.getElementById('folder-status').textContent,
    state: { busy: qaState().busy, scanned: qaState().scanned, hasPlan: !!qaState().plan },
    startDisabled: document.getElementById('start-update').disabled,
    progressValue: Number(document.getElementById('update-progress').value),
    progressMax: Number(document.getElementById('update-progress').max),
  };
}

export async function rescan() {
  document.getElementById('rescan-folder').click();
  await waitUntil(() => {
    const snapshot = qaState();
    return snapshot.scanned && !snapshot.busy && !!snapshot.plan && document.getElementById('folder-status').textContent.includes('扫描完成');
  }, 'rescan', 30000);
  return { metrics: metrics(), plan: qaState().plan ? qaState().plan.counts : null };
}

export async function testResolveGameRoot() {
  const fsModule = await import('/updater/fs.js');
  const storageRoot = await navigator.storage.getDirectory();
  try { await storageRoot.removeEntry('qa-resolve-test', { recursive: true }); } catch (error) {}
  const outer = await storageRoot.getDirectoryHandle('qa-resolve-test', { create: true });
  const inner = await outer.getDirectoryHandle('game-root', { create: true });
  await writeTextFile(inner, 'game/play/play.js', 'qa-marker');
  let resolved = null;
  try {
    const result = await fsModule.resolveGameRoot(outer);
    resolved = { nested: result.nested, name: result.root.name };
  } catch (error) {
    resolved = { error: error.message };
  }
  const notGame = await outer.getDirectoryHandle('not-a-game', { create: true });
  let wrongFolderError = '';
  try { await fsModule.resolveGameRoot(notGame); } catch (error) { wrongFolderError = error.message; }
  await storageRoot.removeEntry('qa-resolve-test', { recursive: true });
  return { resolved, wrongFolderError };
}

export async function readFiles(paths) {
  const root = window.__qaRoot;
  const out = {};
  for (const relPath of paths) {
    const parts = relPath.split('/');
    const name = parts.pop();
    try {
      let dir = root;
      for (const part of parts) dir = await dir.getDirectoryHandle(part);
      const handle = await dir.getFileHandle(name);
      const file = await handle.getFile();
      out[relPath] = await file.text();
    } catch (error) {
      out[relPath] = null;
    }
  }
  return out;
}

export async function cleanup() {
  const storageRoot = await navigator.storage.getDirectory();
  try { await storageRoot.removeEntry(TEST_DIR, { recursive: true }); } catch (error) {}
  return true;
}
