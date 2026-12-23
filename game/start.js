// 开始界面：主菜单、设置与开发者说明。游戏本体在 /game/play/，角色预览在 /game/characters/。
(() => {
  const SETTINGS_KEY = 'ashen.settings';
  const DEFAULTS = Object.freeze({ defaultView: 'third', sprintMode: 'hold', sensitivity: 1, quality: 'auto', windowMode: 'windowed' });

  function readSettings() {
    try {
      const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      const merged = { ...DEFAULTS, ...raw };
      merged.defaultView = merged.defaultView === 'first' ? 'first' : 'third';
      merged.quality = ['auto', 'high', 'balanced'].includes(merged.quality) ? merged.quality : 'auto';
      merged.windowMode = merged.windowMode === 'fullscreen' ? 'fullscreen' : 'windowed';
      merged.sprintMode = merged.sprintMode === 'toggle' ? 'toggle' : 'hold';
      const sens = Number(merged.sensitivity);
      merged.sensitivity = Number.isFinite(sens) ? Math.min(2, Math.max(0.5, sens)) : 1;
      return merged;
    } catch {
      return { ...DEFAULTS };
    }
  }
  function saveSettings(settings) {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
  }

  const startButton = document.getElementById('start-button');
  const previewButton = document.getElementById('preview-button');
  const monstersButton = document.getElementById('monsters-button');
  const settingsButton = document.getElementById('settings-button');
  const devnotesButton = document.getElementById('devnotes-button');
  const settingsModal = document.getElementById('settings-modal');
  const devnotesModal = document.getElementById('devnotes-modal');
  const difficultyModal = document.getElementById('difficulty-modal');
  const viewSelect = document.getElementById('setting-view');
  const sensitivityRange = document.getElementById('setting-sensitivity');
  const sensitivityValue = document.getElementById('sensitivity-value');
  const qualitySelect = document.getElementById('setting-quality');
  const windowModeSelect = document.getElementById('setting-window-mode');
  const sprintModeSelect = document.getElementById('setting-sprint-mode');
  const settingsStatus = document.getElementById('settings-status');
  const settingsReset = document.getElementById('settings-reset');
  const settingsDone = document.getElementById('settings-done');
  const devnotesDone = document.getElementById('devnotes-done');
  const closeButtons = Array.from(document.querySelectorAll('[data-close]'));
  let settings = readSettings();
  let openModalId = null;

  // 开始游戏：先选择难度，再进入对局
  let leaving = false;
  function startGame(difficulty) {
    if (leaving) return;
    leaving = true;
    const id = difficulty === 'hard' ? 'hard' : 'normal';
    if (startButton) {
      startButton.disabled = true;
      startButton.setAttribute('aria-busy', 'true');
      const label = startButton.querySelector('.menu-label');
      if (label) label.textContent = '正在进入长廊…';
      else startButton.textContent = '正在进入长廊…';
    }
    window.location.href = './play/?difficulty=' + id;
  }
  if (startButton) startButton.addEventListener('click', () => openModal('difficulty-modal'));
  document.querySelectorAll('#difficulty-modal [data-difficulty]').forEach((button) => {
    button.addEventListener('click', () => startGame(button.dataset.difficulty));
  });
  // 角色预览
  previewButton?.addEventListener('click', () => { window.location.href = './characters/'; });
  // 怪物档案
  monstersButton?.addEventListener('click', () => { window.location.href = './monsters/'; });

  function openModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    closeAllModals();
    modal.hidden = false;
    openModalId = id;
    if (id === 'settings-modal') syncSettingsUi();
    if (id === 'devnotes-modal') devnotesDone?.focus({ preventScroll: true });
    if (id === 'difficulty-modal') modal.querySelector('[data-difficulty]')?.focus({ preventScroll: true });
  }
  function closeModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.hidden = true;
    if (openModalId === id) openModalId = null;
    if (id === 'settings-modal') settingsButton?.focus({ preventScroll: true });
    if (id === 'devnotes-modal') devnotesButton?.focus({ preventScroll: true });
    if (id === 'difficulty-modal') startButton?.focus({ preventScroll: true });
  }
  function closeAllModals() {
    for (const modal of [settingsModal, devnotesModal, difficultyModal]) if (modal && !modal.hidden) modal.hidden = true;
    openModalId = null;
  }
  closeButtons.forEach((el) => el.addEventListener('click', () => closeModal(el.dataset.close)));
  settingsButton?.addEventListener('click', () => openModal('settings-modal'));
  devnotesButton?.addEventListener('click', () => openModal('devnotes-modal'));
  settingsDone?.addEventListener('click', () => closeModal('settings-modal'));
  devnotesDone?.addEventListener('click', () => closeModal('devnotes-modal'));
  window.addEventListener('keydown', (event) => {
    if (event.code === 'Escape' && openModalId) {
      event.preventDefault();
      closeModal(openModalId);
    }
  });

  function syncSettingsUi() {
    if (!viewSelect || !sensitivityRange || !qualitySelect) return;
    viewSelect.value = settings.defaultView;
    sensitivityRange.value = String(settings.sensitivity);
    qualitySelect.value = settings.quality;
    if (windowModeSelect) windowModeSelect.value = settings.windowMode;
    if (sprintModeSelect) sprintModeSelect.value = settings.sprintMode;
    if (sensitivityValue) sensitivityValue.textContent = Number(settings.sensitivity).toFixed(2);
    if (settingsStatus) settingsStatus.textContent = '';
  }
  function applySettingChange() {
    settings.defaultView = viewSelect?.value === 'first' ? 'first' : 'third';
    const sens = Number(sensitivityRange?.value);
    settings.sensitivity = Number.isFinite(sens) ? Math.min(2, Math.max(0.5, sens)) : 1;
    settings.quality = ['auto', 'high', 'balanced'].includes(qualitySelect?.value) ? qualitySelect.value : 'auto';
    settings.windowMode = windowModeSelect?.value === 'fullscreen' ? 'fullscreen' : 'windowed';
    settings.sprintMode = sprintModeSelect?.value === 'toggle' ? 'toggle' : 'hold';
    if (sensitivityValue) sensitivityValue.textContent = settings.sensitivity.toFixed(2);
    saveSettings(settings);
    if (settingsStatus) settingsStatus.textContent = '已保存 · 重新进入游戏后生效';
  }
  viewSelect?.addEventListener('change', applySettingChange);
  imageSafeRange();
  function imageSafeRange() {
    sensitivityRange?.addEventListener('input', applySettingChange);
  }
  qualitySelect?.addEventListener('change', applySettingChange);
  windowModeSelect?.addEventListener('change', applySettingChange);
  sprintModeSelect?.addEventListener('change', applySettingChange);
  settingsReset?.addEventListener('click', () => {
    settings = { ...DEFAULTS };
    saveSettings(settings);
    syncSettingsUi();
    if (settingsStatus) settingsStatus.textContent = '已恢复默认设置';
  });
  syncSettingsUi();
  if (new URLSearchParams(location.search).has('choose')) openModal('difficulty-modal');
})();
