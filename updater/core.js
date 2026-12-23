// Pure planning logic shared by the browser updater and the Node QA tests.
// No DOM / File System Access dependencies live here.

export const MANIFEST_SCHEMA = 1;

export const DEFAULT_IGNORE_PATTERNS = [
  '*.log',
  '*.tmp',
  '*.bak',
  '*.md',
  '*.pyc',
  'node_modules',
  '__pycache__',
  'Thumbs.db',
  'desktop.ini',
  'updater/manifest.json',
];

const SHA256_RE = /^[a-f0-9]{64}$/i;

function splitPath(value) {
  const clean = String(value == null ? '' : value).replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
  if (!clean) throw new Error('路径为空');
  const parts = clean.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || part.includes(':'))) throw new Error('路径不合法：' + value);
  return parts;
}

export function normalizePath(value) {
  return splitPath(value).join('/');
}

export function normalizeDirectoryPrefix(value) {
  return splitPath(value).join('/') + '/';
}

function patternToRegExp(pattern) {
  const special = '^$+().|{}[]';
  let out = '';
  for (const ch of String(pattern)) {
    if (ch === '*') out += '[^/]*';
    else if (ch === '?') out += '[^/]';
    else if (ch === '\\') out += '\\\\';
    else if (special.includes(ch)) out += '\\' + ch;
    else out += ch;
  }
  return new RegExp('^' + out + '$');
}

function matchesIgnorePattern(relPath, rules) {
  const segments = relPath.split('/');
  for (const rule of rules) {
    if (rule.pattern.includes('/')) {
      if (rule.re.test(relPath)) return true;
    } else if (segments.some((segment) => rule.re.test(segment))) {
      return true;
    }
  }
  return false;
}

/** Any hidden segment is ignored, plus site-configured glob patterns. Bare names match a basename. */
export function isIgnored(relPath, patterns = DEFAULT_IGNORE_PATTERNS) {
  const clean = String(relPath == null ? '' : relPath).replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
  if (!clean) return true;
  const parts = clean.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) return true;
  if (parts.some((part) => part.startsWith('.'))) return true;
  const rules = (Array.isArray(patterns) ? patterns : []).filter(Boolean).map((pattern) => ({ pattern, re: patternToRegExp(pattern) }));
  return matchesIgnorePattern(clean, rules);
}

export function isInScopes(relPath, scopes = []) {
  const clean = normalizePath(relPath);
  return (Array.isArray(scopes) ? scopes : []).some((scope) => {
    const s = String(scope || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!s) return false;
    return s.endsWith('/') ? clean.startsWith(s) : clean === s;
  });
}

/** Validate and normalize the manifest fetched from the site. Throws on unsafe or malformed paths. */
export function validateManifest(input) {
  if (!input || typeof input !== 'object') throw new Error('更新清单为空');
  if (input.schema !== MANIFEST_SCHEMA) throw new Error('不支持的更新清单版本：' + input.schema);
  const managed = Array.from(new Set((Array.isArray(input.managed) ? input.managed : []).map(normalizeDirectoryPrefix)));
  if (!managed.length) throw new Error('更新清单未声明更新范围');
  const validateScopes = (value, label) => Array.from(new Set((Array.isArray(value) ? value : []).map(normalizeDirectoryPrefix))).filter((scope) => {
    if (!managed.some((root) => scope.startsWith(root))) throw new Error(label + ' 超出更新范围：' + scope);
    return true;
  });
  const deleteScopes = validateScopes(input.deleteScopes, 'deleteScopes');
  const strictDeleteScopes = validateScopes(input.strictDeleteScopes, 'strictDeleteScopes');
  const ignore = (Array.isArray(input.ignore) ? input.ignore : DEFAULT_IGNORE_PATTERNS).filter((pattern) => typeof pattern === 'string' && pattern);
  const files = [];
  const seen = new Set();
  for (const entry of Array.isArray(input.files) ? input.files : []) {
    if (!entry || typeof entry !== 'object') throw new Error('更新清单包含无效文件项');
    const path = normalizePath(entry.path);
    if (!managed.some((root) => path.startsWith(root))) throw new Error('更新清单路径超出范围：' + path);
    if (seen.has(path)) throw new Error('更新清单包含重复路径：' + path);
    seen.add(path);
    const size = Number(entry.size);
    if (!Number.isSafeInteger(size) || size < 0) throw new Error('更新清单文件大小不合法：' + path);
    const sha256 = String(entry.sha256 || '').toLowerCase();
    if (!SHA256_RE.test(sha256)) throw new Error('更新清单文件校验值不合法：' + path);
    files.push({ path, size, sha256 });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return {
    ...input,
    schema: MANIFEST_SCHEMA,
    generatedAt: typeof input.generatedAt === 'string' ? input.generatedAt : '',
    label: typeof input.label === 'string' ? input.label : '',
    managed,
    deleteScopes,
    strictDeleteScopes,
    ignore,
    files,
  };
}

export function scopesForOptions(manifest, { cleanup = true, strict = false } = {}) {
  const scopes = cleanup ? [...(manifest.deleteScopes || []), ...(strict ? manifest.strictDeleteScopes || [] : [])] : [];
  return Array.from(new Set(scopes));
}

/** Compare local entries with a validated manifest. localFiles: [{ path, size, sha256? }]. */
export function planUpdate(manifest, localFiles, { cleanup = true, strict = false } = {}) {
  const localMap = new Map();
  for (const local of localFiles || []) {
    if (!local || typeof local.path !== 'string') continue;
    localMap.set(normalizePath(local.path), local);
  }
  const manifestMap = new Map((manifest.files || []).map((file) => [file.path, file]));
  const adds = [];
  const updates = [];
  const unchanged = [];
  for (const file of manifest.files || []) {
    const local = localMap.get(file.path);
    if (!local) adds.push(file);
    else if (Number(local.size) !== Number(file.size)) updates.push({ ...file, reason: 'size', localSize: Number(local.size) });
    else if (!local.sha256 || String(local.sha256).toLowerCase() !== file.sha256) updates.push({ ...file, reason: 'hash', localSize: Number(local.size) });
    else unchanged.push(file);
  }
  const scopes = scopesForOptions(manifest, { cleanup, strict });
  const deletes = [];
  for (const local of localFiles || []) {
    if (!local || typeof local.path !== 'string') continue;
    const path = normalizePath(local.path);
    if (manifestMap.has(path)) continue;
    if (isIgnored(path, manifest.ignore || DEFAULT_IGNORE_PATTERNS)) continue;
    if (!isInScopes(path, scopes)) continue;
    deletes.push(local);
  }
  adds.sort((a, b) => a.path.localeCompare(b.path));
  updates.sort((a, b) => a.path.localeCompare(b.path));
  deletes.sort((a, b) => a.path.localeCompare(b.path));
  const downloadBytes = [...adds, ...updates].reduce((sum, file) => sum + Number(file.size || 0), 0);
  return {
    adds,
    updates,
    deletes,
    unchanged,
    scopes,
    downloadBytes,
    counts: { add: adds.length, update: updates.length, delete: deletes.length, unchanged: unchanged.length },
  };
}
