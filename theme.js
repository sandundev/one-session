/* Appearance: a colour theme (accent palette) and a light/dark mode, remembered on this device.
   Loaded in <head> so the saved look is applied before the first paint. */
(() => {
  const THEMES = [
    ['indigo', 'Indigo', '#3d4fbf', '#8b5cf6'],
    ['orchid', 'Orchid', '#7c3aed', '#d946ef'],
    ['ocean', 'Ocean', '#0e5a8a', '#22b8cf'],
    ['sunset', 'Sunset', '#c2410c', '#f59e0b'],
    ['rose', 'Rose', '#be123c', '#ec4899'],
    ['graphite', 'Graphite', '#1f2937', '#64748b']
  ];
  const MODES = [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']];
  const read = (key, fallback) => { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* private mode: the choice just won't persist */ } };
  let theme = read('os-theme', 'indigo'), mode = read('os-mode', 'auto');
  if (!THEMES.some(t => t[0] === theme)) theme = 'indigo';
  if (!MODES.some(m => m[0] === mode)) mode = 'auto';
  const root = document.documentElement;
  const apply = () => {
    root.dataset.theme = theme;
    if (mode === 'auto') delete root.dataset.mode; else root.dataset.mode = mode;
  };
  apply();

  addEventListener('DOMContentLoaded', () => {
    const button = document.getElementById('theme-btn'), pop = document.getElementById('theme-pop');
    if (!button || !pop) return;
    pop.innerHTML = `<p class="theme-title">Appearance</p>
      <p class="theme-label" id="theme-label">Colour theme</p>
      <div class="theme-grid" role="radiogroup" aria-labelledby="theme-label">${THEMES.map(([id, name, a, b]) =>
        `<button type="button" class="theme-opt" role="radio" data-theme-id="${id}" style="--a:${a};--b:${b}"><span class="theme-chip"></span><span>${name}</span></button>`).join('')}</div>
      <p class="theme-label" id="mode-label">Mode</p>
      <div class="theme-modes" role="radiogroup" aria-labelledby="mode-label">${MODES.map(([id, name]) =>
        `<button type="button" role="radio" data-mode-id="${id}">${name}</button>`).join('')}</div>
      <p class="theme-note">Saved on this device.</p>`;
    const sync = () => {
      pop.querySelectorAll('[data-theme-id]').forEach(el => el.setAttribute('aria-checked', String(el.dataset.themeId === theme)));
      pop.querySelectorAll('[data-mode-id]').forEach(el => el.setAttribute('aria-checked', String(el.dataset.modeId === mode)));
      const current = THEMES.find(t => t[0] === theme);
      button.style.setProperty('--a', current[2]); button.style.setProperty('--b', current[3]);
      button.title = `Theme: ${current[1]} · ${MODES.find(m => m[0] === mode)[1]}`;
    };
    const setOpen = open => { pop.hidden = !open; button.setAttribute('aria-expanded', String(open)); };
    button.onclick = event => { event.stopPropagation(); setOpen(pop.hidden); };
    pop.onclick = event => {
      const t = event.target.closest('[data-theme-id]'), m = event.target.closest('[data-mode-id]');
      if (t) { theme = t.dataset.themeId; write('os-theme', theme); }
      if (m) { mode = m.dataset.modeId; write('os-mode', mode); }
      apply(); sync();
    };
    document.addEventListener('click', event => { if (!pop.hidden && !pop.contains(event.target)) setOpen(false); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && !pop.hidden) { setOpen(false); button.focus(); } });
    sync();
  });
})();
