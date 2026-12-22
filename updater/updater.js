import { validateManifest, planUpdate } from './core.js';
import { resolveGameRoot, scanLocalTree, applyUpdate } from './fs.js';

const OFFICIAL_ORIGIN = 'https://qiqi0287.github.io';
const OFFICIAL_SITE_ROOT = '/ashen-labyrinth/';
const OFFICIAL_BASE = OFFICIAL_ORIGIN + OFFICIAL_SITE_ROOT;

const el = {};
const state = {
  baseUrl: null,
  manifest: null,
  localFiles: null,
  rootHandle: null,
  folderName: '',
  plan: null,
  busy: false,
  scanned: false,
  supported: false,
};

function byId(id) {
  return document.getElementById(id);
}

function fmtBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1048576).toFixed(2) + ' MB';
  return (n / 1073741824).toFixed(2) + ' GB';
}

function fmtTime(value) {
  if (!value) return '未知';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN', { hour12: false });
}

function setStatus(element, message, kind) {
  if (!element) return;
  element.textContent = message || '';
  if (kind) element.dataset.kind = kind;
  else delete element.dataset.kind;
}

function clearElement(element) {
  while (element && element.firstChild) element.removeChild(element.firstChild);
}

function makeNode(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function resolveBase() {
  const params = new URLSearchParams(location.search);
  const override = params.get('base');
  if (override) {
    try {
      const url = new URL(override, location.href);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('unsupported protocol');
      url.search = '';
      url.hash = '';
      if (!url.pathname.endsWith('/')) url.pathname += '/';
      return url;
    } catch (error) {
      console.warn('[updater] ignored invalid base override', error);
    }
  }
  const here = new URL('./', location.href);
  const localSiteRoot = new URL('../', here);
  if (location.origin === OFFICIAL_ORIGIN && localSiteRoot.pathname === OFFICIAL_SITE_ROOT) return localSiteRoot;
  return new URL(OFFICIAL_BASE);
}

function detectSupport() {
  if (!window.isSecureContext) return '当前页面不是安全上下文（HTTPS 或 localhost），不能在浏览器里写入本地文件夹。请直接打开在线更新器：' + OFFICIAL_BASE + 'updater/';
  if (typeof window.showDirectoryPicker !== 'function') return '当前浏览器不支持 File System Access API。请使用 Microsoft Edge 或 Google Chrome 打开本页。';
  return '';
}

function syncControls() {
  const hasManifest = !!state.manifest;
  el.chooseFolder.disabled = !hasManifest || !state.supported || state.busy;
  el.rescanFolder.hidden = !state.rootHandle;
  el.rescanFolder.disabled = !state.rootHandle || state.busy;
  el.optionCleanup.disabled = !state.scanned || !state.localFiles || state.busy;
  el.optionStrict.disabled = !state.scanned || !state.localFiles || state.busy || !el.optionCleanup.checked;
  const changes = state.plan ? state.plan.counts.add + state.plan.counts.update + state.plan.counts.delete : 0;
  el.startUpdate.disabled = !changes || !state.localFiles || state.busy;
}

function describeError(error) {
  if (!error) return '未知错误';
  return error.message || String(error);
}

async function loadManifest() {
  const manifestUrl = new URL('updater/manifest.json', state.baseUrl);
  manifestUrl.searchParams.set('t', String(Date.now()));
  setStatus(el.manifestStatus, '正在读取线上最新清单…', 'info');
  try {
    const response = await fetch(manifestUrl, { cache: 'no-store' });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const raw = await response.json();
    const manifest = validateManifest(raw);
    state.manifest = manifest;
    el.factCount.textContent = String(manifest.files.length);
    el.factSize.textContent = fmtBytes(manifest.files.reduce((sum, file) => sum + file.size, 0));
    el.factTime.textContent = fmtTime(manifest.generatedAt);
    el.managedScope.textContent = manifest.managed.map((root) => root.replace(/\/$/, '')).join('、');
    setStatus(el.manifestStatus, '线上清单已载入。', 'success');
    if (manifest.label) el.factTime.textContent += ' · ' + manifest.label;
  } catch (error) {
    el.factCount.textContent = '读取失败';
    el.factSize.textContent = '—';
    el.factTime.textContent = '—';
    setStatus(el.manifestStatus, '无法读取更新清单：' + describeError(error) + '。请检查网络；旧版本下载用户可直接打开 ' + OFFICIAL_BASE + 'updater/。', 'error');
  }
  syncControls();
}

async function chooseFolder() {
  if (state.busy) return;
  if (!state.supported) return;
  try {
    const picked = await window.showDirectoryPicker({ mode: 'readwrite', id: 'ashen-game-root' });
    const resolved = await resolveGameRoot(picked);
    state.rootHandle = resolved.root;
    state.folderName = picked.name + (resolved.nested ? ' / ' + resolved.root.name : '');
    state.localFiles = null;
    state.plan = null;
    state.scanned = false;
    el.folderLabel.textContent = state.folderName;
    el.folderLabel.title = state.folderName;
    el.planPanel.hidden = true;
    el.rescanFolder.hidden = false;
    await scanSelectedRoot();
  } catch (error) {
    if (error && error.name === 'AbortError') {
      setStatus(el.folderStatus, '已取消选择文件夹。', 'info');
    } else {
      setStatus(el.folderStatus, '无法使用这个文件夹：' + describeError(error), 'error');
    }
  }
  syncControls();
}

async function scanSelectedRoot() {
  if (state.busy || !state.rootHandle || !state.manifest) return;
  state.busy = true;
  state.scanned = false;
  state.localFiles = null;
  state.plan = null;
  el.planPanel.hidden = true;
  setStatus(el.folderStatus, '正在扫描本地文件并计算校验值（文件较多时需要几秒）…', 'info');
  setStatus(el.updateStatus, '扫描完成后再开始更新。', 'info');
  el.progress.max = 1;
  el.progress.value = 0;
  syncControls();
  try {
    const localFiles = await scanLocalTree(state.rootHandle, state.manifest, {
      onProgress: (progress) => {
        if (progress && progress.phase === 'hash') setStatus(el.folderStatus, '正在校验本地文件 ' + progress.done + ' / ' + progress.total + '…', 'info');
      },
    });
    state.localFiles = localFiles;
    state.scanned = true;
    el.planPanel.hidden = false;
    setStatus(el.folderStatus, '扫描完成，共读取 ' + localFiles.length + ' 个受管目录内的文件。', 'success');
    refreshPlan();
  } catch (error) {
    setStatus(el.folderStatus, '扫描失败：' + describeError(error), 'error');
    el.planPanel.hidden = true;
  } finally {
    state.busy = false;
    syncControls();
  }
}

function refreshPlan() {
  if (!state.manifest || !state.localFiles) {
    state.plan = null;
    syncControls();
    return;
  }
  const cleanup = el.optionCleanup.checked;
  const strict = cleanup && el.optionStrict.checked;
  state.plan = planUpdate(state.manifest, state.localFiles, { cleanup, strict });
  renderPlan();
  syncControls();
}

function metric(label, value, variant) {
  const box = makeNode('div', 'metric' + (variant ? ' metric-' + variant : ''));
  box.appendChild(makeNode('span', 'metric-label', label));
  box.appendChild(makeNode('strong', 'metric-value', String(value)));
  return box;
}

function renderFileGroup(title, entries, options) {
  const opts = options || {};
  const details = makeNode('details', 'file-group');
  details.open = !!opts.open;
  const summary = makeNode('summary', 'file-summary');
  summary.appendChild(makeNode('span', 'file-group-title', title));
  summary.appendChild(makeNode('span', 'file-group-count', entries.length + ' 个'));
  details.appendChild(summary);
  const list = makeNode('ul', 'file-list');
  const shown = entries.slice(0, 240);
  for (const entry of shown) {
    const li = makeNode('li', 'file-row');
    li.appendChild(makeNode('code', 'file-path', entry.path));
    const extra = opts.showSize ? fmtBytes(entry.size) : '';
    const reason = entry.reason === 'size' ? '大小不同' : entry.reason === 'hash' ? '内容不同' : '';
    if (extra || reason) li.appendChild(makeNode('span', 'file-note', [extra, reason].filter(Boolean).join(' · ')));
    list.appendChild(li);
  }
  if (entries.length > shown.length) list.appendChild(makeNode('li', 'file-more', '还有 ' + (entries.length - shown.length) + ' 个文件未逐条列出。'));
  details.appendChild(list);
  return details;
}

function renderPlan() {
  const plan = state.plan;
  clearElement(el.planSummary);
  clearElement(el.planLists);
  if (!plan) return;
  const counts = plan.counts;
  el.planSummary.appendChild(metric('新增', counts.add, 'add'));
  el.planSummary.appendChild(metric('更新', counts.update, 'update'));
  el.planSummary.appendChild(metric('删除旧文件', counts.delete, 'delete'));
  el.planSummary.appendChild(metric('保持不变', counts.unchanged));
  const summaryLine = makeNode('p', 'plan-download');
  summaryLine.textContent = counts.add + counts.update > 0
    ? '需要下载并写入 ' + (counts.add + counts.update) + ' 个文件，共 ' + fmtBytes(plan.downloadBytes) + '。'
    : '没有需要下载的新文件。';
  el.planSummary.appendChild(summaryLine);

  if (counts.add + counts.update + counts.delete === 0) {
    const clean = makeNode('p', 'empty-plan', '本地游戏已经与线上最新版一致，无需更新。');
    el.planLists.appendChild(clean);
    setStatus(el.updateStatus, '本地已经是最新版本。', 'success');
    return;
  }
  if (counts.add) el.planLists.appendChild(renderFileGroup('新增', plan.adds, { showSize: true, open: true }));
  if (counts.update) el.planLists.appendChild(renderFileGroup('更新', plan.updates, { showSize: true, open: true }));
  if (counts.delete) {
    const label = el.optionCleanup.checked && el.optionStrict.checked ? '删除（包括 tools/ 严格清理）' : '删除（旧版废弃文件）';
    el.planLists.appendChild(renderFileGroup(label, plan.deletes, { showSize: false, open: true }));
  }
  if (el.optionCleanup.checked && !el.optionStrict.checked) {
    el.planLists.appendChild(makeNode('p', 'hint', 'tools/ 中的额外文件默认保留。若要把 tools/ 也镜像为线上版本，请勾选“严格镜像”。'));
  }
  const ready = [];
  if (counts.add) ready.push('新增 ' + counts.add);
  if (counts.update) ready.push('更新 ' + counts.update);
  if (counts.delete) ready.push('删除 ' + counts.delete);
  setStatus(el.updateStatus, '检查完成：' + ready.join('，') + '。确认后点击“开始更新”。', 'info');
}

function makeFetchFile() {
  return async (entry) => {
    const url = new URL(entry.path, state.baseUrl);
    url.searchParams.set('t', String(Date.now()) + '-' + Math.random().toString(36).slice(2));
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error('下载失败 ' + entry.path + '（HTTP ' + response.status + '）');
    return await response.arrayBuffer();
  };
}

async function startUpdate() {
  if (state.busy || !state.plan || !state.rootHandle) return;
  const plan = state.plan;
  const writes = [...plan.adds, ...plan.updates];
  const cleanup = el.optionCleanup.checked;
  const strict = cleanup && el.optionStrict.checked;
  if (!writes.length && !plan.deletes.length) return;
  const confirmLines = [
    '即将更新所选的本地游戏文件夹：',
    '写入 / 更新：' + writes.length + ' 个文件（' + fmtBytes(plan.downloadBytes) + '）',
    '删除旧文件：' + plan.deletes.length + ' 个',
  ];
  if (strict && plan.deletes.some((entry) => entry.path.startsWith('tools/'))) confirmLines.push('严格镜像会清理 tools/ 中的额外文件。');
  confirmLines.push('', '更新过程中请不要关闭窗口。继续吗？');
  if (!window.confirm(confirmLines.join('\n'))) return;
  state.busy = true;
  state.localFiles = null;
  syncControls();
  el.progress.max = Math.max(1, plan.downloadBytes);
  el.progress.value = 0;
  setStatus(el.updateStatus, '正在下载并写入文件…', 'info');
  try {
    const result = await applyUpdate(state.rootHandle, plan, {
      fetchFile: makeFetchFile(),
      onProgress: (progress) => {
        if (!progress) return;
        if (progress.phase === 'write') {
          el.progress.max = Math.max(1, progress.totalBytes);
          el.progress.value = progress.doneBytes;
          setStatus(el.updateStatus, '下载并写入 ' + progress.done + ' / ' + progress.total + '：' + progress.path, 'info');
        } else if (progress.phase === 'delete') {
          el.progress.max = Math.max(1, progress.total);
          el.progress.value = progress.done;
          setStatus(el.updateStatus, '删除旧文件 ' + progress.done + ' / ' + progress.total + '：' + progress.path, 'info');
        }
      },
    });
    state.plan = null;
    state.localFiles = null;
    el.progress.max = 1;
    el.progress.value = 1;
    setStatus(el.updateStatus, '更新完成：写入 ' + result.written + ' 个文件（' + fmtBytes(result.doneBytes) + '），删除 ' + result.deleted + ' 个旧文件。请刷新游戏页面（Ctrl+F5）。', 'success');
    setStatus(el.folderStatus, '本地文件已经同步。建议重新扫描一次确认。', 'success');
  } catch (error) {
    setStatus(el.updateStatus, '更新中断：' + describeError(error) + '。已写入的文件不会自动回滚，请重新扫描后再试。', 'error');
    state.plan = null;
    state.localFiles = null;
  } finally {
    state.busy = false;
    syncControls();
  }
}

function setup() {
  el.supportNotice = byId('support-notice');
  el.manifestStatus = byId('manifest-status');
  el.factCount = byId('fact-count');
  el.factSize = byId('fact-size');
  el.factTime = byId('fact-time');
  el.factSource = byId('fact-source');
  el.managedScope = byId('managed-scope');
  el.chooseFolder = byId('choose-folder');
  el.rescanFolder = byId('rescan-folder');
  el.folderLabel = byId('folder-label');
  el.folderStatus = byId('folder-status');
  el.planPanel = byId('plan-panel');
  el.planSummary = byId('plan-summary');
  el.planLists = byId('plan-lists');
  el.optionCleanup = byId('option-cleanup');
  el.optionStrict = byId('option-strict');
  el.startUpdate = byId('start-update');
  el.progress = byId('update-progress');
  el.updateStatus = byId('update-status');

  state.baseUrl = resolveBase();
  el.factSource.textContent = state.baseUrl.href;
  el.factSource.title = state.baseUrl.href;

  const supportIssue = detectSupport();
  state.supported = !supportIssue;
  if (supportIssue) {
    el.supportNotice.hidden = false;
    el.supportNotice.textContent = supportIssue;
  }

  el.chooseFolder.addEventListener('click', chooseFolder);
  el.rescanFolder.addEventListener('click', scanSelectedRoot);
  el.startUpdate.addEventListener('click', startUpdate);
  const onOptionChange = () => {
    if (!state.localFiles) { syncControls(); return; }
    refreshPlan();
  };
  el.optionCleanup.addEventListener('change', onOptionChange);
  el.optionStrict.addEventListener('change', onOptionChange);

  if (new URLSearchParams(location.search).has('qa')) {
    // Browser QA hook: lets a test supply an OPFS directory handle without driving the native picker.
    window.__ashenUpdaterQa = {
      selectDirectoryHandle: async (handle) => {
        if (state.busy) return false;
        state.rootHandle = handle;
        state.folderName = handle.name || 'qa-root';
        state.localFiles = null;
        state.plan = null;
        state.scanned = false;
        el.folderLabel.textContent = state.folderName;
        el.folderLabel.title = state.folderName;
        el.rescanFolder.hidden = false;
        await scanSelectedRoot();
        return true;
      },
      getState: () => ({ plan: state.plan, scanned: state.scanned, busy: state.busy }),
    };
  }

  syncControls();
  loadManifest();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup, { once: true });
else setup();
