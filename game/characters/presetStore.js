/* Shared character preset persistence (IndexedDB) for the preview editor and the game. */
const DB_NAME = 'ashen-character-presets';
const DB_VERSION = 1;
const STORE = 'presets';
const SELECTED_KEY = 'ashen.selectedCharacter';
const VALID = new Set(['dania', 'robot', 'blonde', 'mint', 'ram']);

export function characterOverlayKey(meshName, materialIndex) {
  return (meshName || '') + '::' + (Number(materialIndex) || 0);
}
function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB open failed'));
  });
}
export async function loadCharacterPreset(id) {
  if (!VALID.has(id)) return null;
  try {
    const db = await openDb();
    const value = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return value;
  } catch (error) {
    console.warn('[preset-store] load failed', error);
    return null;
  }
}
export async function saveCharacterPreset(id, overlays) {
  if (!VALID.has(id)) return false;
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ id, overlays: Array.isArray(overlays) ? overlays : [], savedAt: Date.now(), version: 1 });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
    db.close();
    return true;
  } catch (error) {
    console.warn('[preset-store] save failed', error);
    return false;
  }
}
export async function clearCharacterPreset(id) {
  if (!VALID.has(id)) return false;
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch (error) {
    console.warn('[preset-store] clear failed', error);
    return false;
  }
}
export function getSelectedCharacter() {
  try {
    const value = localStorage.getItem(SELECTED_KEY);
    return VALID.has(value) ? value : 'dania';
  } catch { return 'dania'; }
}
export function setSelectedCharacter(id) {
  if (!VALID.has(id)) return false;
  try { localStorage.setItem(SELECTED_KEY, id); return true; } catch { return false; }
}
