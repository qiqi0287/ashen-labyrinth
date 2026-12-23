/* Ashen Labyrinth - global ambient music (original track "Grey Veil - Ember Nocturne").
 * Loaded as a classic script on /game/, /game/play/, /game/characters/ and /game/monsters/.
 * Web Audio keeps the 60 s loop gapless; the first user gesture starts it (browser autoplay rules).
 * Position is carried between pages with sessionStorage; M toggles music on/off (persisted locally).
 * GameAudio calls window.AshenAmbient.setDuck(true) while chase music is playing.
 */
(() => {
  if (window.AshenAmbient) return;
  const FILE = 'ambient_grey_veil.wav';
  const VERSION = '1.10.0';
  const MUSIC_KEY = 'ashen.ambient.muted';
  const POS_KEY = 'ashen.ambient.pos';
  const BASE_VOLUME = 0.36;
  const DUCK_VOLUME = 0.11;
  const FADE_IN_TC = 0.55;
  const scriptEl = document.currentScript || Array.from(document.scripts).reverse().find((el) => /\/ambient\.js(?:\?|$)/.test(el.src || ''));
  function resolveBase() {
    if (scriptEl && scriptEl.src) return new URL('./assets/audio/', scriptEl.src).href;
    const p = location.pathname;
    const i = p.indexOf('/game/');
    if (i >= 0) return location.origin + p.slice(0, i + 6) + 'assets/audio/';
    return new URL('./assets/audio/', location.href).href;
  }
  const BASE = resolveBase();
  const SRC = BASE + FILE + '?v=' + encodeURIComponent(VERSION);
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  const state = {
    supported: !!AudioCtor,
    ctx: null,
    gain: null,
    buffer: null,
    ready: false,
    failed: false,
    error: null,
    gestureSeen: false,
    started: false,
    muted: false,
    ducked: false,
    suppressed: false,
    startOffset: 0,
    startCtxTime: 0,
    targetGain: 0,
    sourceNode: null,
    loadPromise: null,
  };
  function readBool(key) {
    try { return localStorage.getItem(key) === '1'; } catch { return false; }
  }
  function readOffset() {
    try {
      const v = Number.parseFloat(sessionStorage.getItem(POS_KEY) || '0');
      if (!Number.isFinite(v) || v < 0) return 0;
      const d = state.buffer && Number.isFinite(state.buffer.duration) ? state.buffer.duration : 0;
      return d > 0 ? v % d : v;
    } catch { return 0; }
  }
  function currentOffset() {
    if (!state.started || !state.ctx || !state.buffer) return readOffset();
    const d = state.buffer.duration || 60;
    const v = state.startOffset + (state.ctx.currentTime - state.startCtxTime);
    return ((v % d) + d) % d;
  }
  function saveOffset() {
    if (!state.ctx || !state.buffer) return;
    try { sessionStorage.setItem(POS_KEY, String(currentOffset())); } catch {}
  }
  function ensureContext() {
    if (state.ctx) return state.ctx;
    if (!state.supported) return null;
    try {
      const ctx = new AudioCtor();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(ctx.destination);
      state.ctx = ctx;
      state.gain = gain;
    } catch (error) {
      state.supported = false;
      state.failed = true;
      state.error = String(error && error.message || error);
    }
    return state.ctx;
  }
  function targetGain() {
    if (state.muted || state.suppressed) return 0;
    return state.ducked ? DUCK_VOLUME : BASE_VOLUME;
  }
  function applyGain(timeConstant = 0.16) {
    if (!state.ctx || !state.gain) return;
    const target = targetGain();
    state.targetGain = target;
    const now = state.ctx.currentTime;
    try {
      state.gain.gain.cancelScheduledValues(now);
      state.gain.gain.setTargetAtTime(target, now, timeConstant);
    } catch {
      try { state.gain.gain.value = target; } catch {}
    }
  }
  async function beginPlayback() {
    if (!state.ready || state.started || state.failed) return false;
    const ctx = ensureContext();
    if (!ctx) return false;
    if (!state.gain) {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(ctx.destination);
      state.gain = gain;
    }
    if (ctx.state === 'suspended') {
      try { await ctx.resume(); } catch {}
    }
    if (state.started) return true;
    try {
      const source = ctx.createBufferSource();
      source.buffer = state.buffer;
      source.loop = true;
      source.connect(state.gain);
      const offset = Math.max(0, Math.min(state.buffer.duration - 0.001, readOffset()));
      source.start(0, offset);
      state.sourceNode = source;
      state.startOffset = offset;
      state.startCtxTime = ctx.currentTime;
      state.started = true;
      applyGain(FADE_IN_TC);
      return true;
    } catch (error) {
      state.failed = true;
      state.error = String(error && error.message || error);
      return false;
    }
  }
  function loadBuffer() {
    if (state.loadPromise) return state.loadPromise;
    if (!ensureContext()) {
      state.failed = true;
      return Promise.resolve(false);
    }
    state.loadPromise = (async () => {
      try {
        const response = await fetch(SRC, { cache: 'force-cache' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = await response.arrayBuffer();
        const ctx = state.ctx;
        const buffer = await new Promise((resolve, reject) => {
          const p = ctx.decodeAudioData(data, resolve, reject);
          if (p && typeof p.then === 'function') p.then(resolve, reject);
        });
        state.buffer = buffer;
        state.ready = true;
        if (state.gestureSeen) beginPlayback();
        return true;
      } catch (error) {
        state.failed = true;
        state.error = String(error && error.message || error);
        try { console.warn('[ambient] failed to load ' + FILE, error); } catch {}
        return false;
      }
    })();
    return state.loadPromise;
  }
  function onGesture() {
    state.gestureSeen = true;
    ensureContext();
    if (state.ctx && state.ctx.state === 'suspended') state.ctx.resume().catch(() => {});
    if (state.ready) beginPlayback();
    else loadBuffer();
  }
  function setMuted(value) {
    state.muted = !!value;
    try { localStorage.setItem(MUSIC_KEY, state.muted ? '1' : '0'); } catch {}
    applyGain(state.muted ? 0.08 : 0.30);
    try { window.dispatchEvent(new CustomEvent('ashen:ambient-muted', { detail: { muted: state.muted } })); } catch {}
  }
  function toggleMuted() { setMuted(!state.muted); return state.muted; }
  function setDuck(active) {
    const next = !!active;
    if (state.ducked === next) return;
    state.ducked = next;
    applyGain(0.18);
  }
  function setBloodMoon(active) {
    const next = !!active;
    if (state.suppressed === next) return;
    state.suppressed = next;
    applyGain(0.2);
  }
  function getInfo() {
    const ctx = state.ctx;
    return {
      supported: state.supported,
      file: SRC,
      ready: state.ready,
      failed: state.failed,
      error: state.error,
      gestureSeen: state.gestureSeen,
      started: state.started,
      muted: state.muted,
      ducked: state.ducked,
      suppressed: state.suppressed,
      baseVolume: BASE_VOLUME,
      duckVolume: DUCK_VOLUME,
      targetGain: state.targetGain,
      currentGain: state.gain ? Number(state.gain.gain.value) : 0,
      contextState: ctx ? ctx.state : 'none',
      duration: state.buffer ? state.buffer.duration : null,
      offset: Number(currentOffset().toFixed(3)),
      loop: true,
    };
  }
  state.muted = readBool(MUSIC_KEY);
  if (state.supported) {
    ensureContext();
    window.addEventListener('pointerdown', onGesture, { capture: true, passive: true });
    window.addEventListener('keydown', onGesture, { capture: true });
    window.addEventListener('pagehide', saveOffset);
    window.addEventListener('beforeunload', saveOffset);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveOffset(); });
    window.setInterval(saveOffset, 1500);
    setTimeout(loadBuffer, 160);
    window.addEventListener('keydown', (event) => {
      if (event.code !== 'KeyM' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const el = event.target;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      toggleMuted();
    }, { capture: true });
  }
  window.AshenAmbient = {
    version: '1.0',
    getInfo,
    setDuck,
    setBloodMoon,
    setMuted,
    toggleMuted,
    tryStart: () => { onGesture(); return beginPlayback(); },
    file: FILE,
  };
})();
