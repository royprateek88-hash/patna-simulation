// The pause menu: resume, reset, graphics and sound settings, controls. While it is open the
// simulation waits (main.js checks menu.open) and the last frame stays on screen behind it.
//
// createMenu({ settings, save, apply, quality, actions: { reset, restart }, onToggle })
//   apply(settings)  pushes the live settings (bloom, grain, volume, ...) into the running game
//   quality          the preset running now ('low' | 'balanced' | 'high' | 'ultra'); a different
//                    choice needs a reload, which the menu offers
import { fillCarPicker } from './car-picker.js';

const PRESETS = [['auto', 'Auto'], ['low', 'Low'], ['balanced', 'Balanced'], ['high', 'High'], ['ultra', 'Ultra']];
const NOTES = {
  auto: 'Picks a preset for this device.',
  low: 'For phones and older laptops: no post-processing, shorter view.',
  balanced: 'Adaptive contact shadows, bloom and wet roads. Targets 60 FPS.',
  high: 'Everything on. Resolution adapts to keep frames smooth.',
  ultra: 'Sharpest shadows, most people and trees; resolution adapts to hold the frame rate.',
};

export function createMenu({ settings, save, apply, quality, automaticQuality = quality, laptop = false, actions, getStarterCar, onToggle }) {
  const root = document.createElement('div');
  root.id = 'pause'; root.className = 'hidden';
  root.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="Paused">
      <div class="head"><h2>Paused</h2><span>GANGA <b>PATH</b></span></div>
      <div class="cols">
        <nav>
          <button data-act="resume" class="main">Resume</button>
          <button data-act="reset">Reset to road</button>
          <button data-act="controls">Controls</button>
          <button data-act="car">Change car</button>
          <button data-act="restart">Restart drive</button>
        </nav>
        <section class="pane" data-pane="settings">
          <h3>Graphics</h3>
          <div class="seg" data-key="quality">${PRESETS.map(([value, label]) => `<button data-value="${value}">${label}</button>`).join('')}</div>
          <p class="note" data-note></p>
          <label class="row check"><span>Laptop mode<br><small>Lower GPU and crowd load on Balanced or Low</small></span><input type="checkbox" data-key="laptop"></label>
          <label class="row check"><span>Ambient occlusion</span><input type="checkbox" data-key="ao"></label>
          <label class="row check"><span>Film grain and vignette</span><input type="checkbox" data-key="grain"></label>
          <label class="row check"><span>Estimated buildings<br><small>houses no dataset records; applies as districts load</small></span><input type="checkbox" data-key="estimatedBuildings"></label>
          <label class="row"><span>Bloom</span><input type="range" min="0" max="1.6" step="0.05" data-key="bloom"></label>
          <label class="row"><span>Camera motion</span><input type="range" min="0" max="1" step="0.05" data-key="shake"></label>
          <h3>Controls and sound</h3>
          <label class="row"><span>Look sensitivity</span><input type="range" min="0.3" max="2.2" step="0.05" data-key="sensitivity"></label>
          <label class="row check"><span>Sound</span><input type="checkbox" data-key="sound"></label>
          <label class="row"><span>Volume</span><input type="range" min="0" max="1" step="0.02" data-key="volume"></label>
        </section>
        <section class="pane hidden" data-pane="controls"></section>
        <section class="pane hidden" data-pane="car">
          <div class="starter-car">
            <label for="pauseStarterCar">Your car</label>
            <select id="pauseStarterCar"></select>
          </div>
          <button data-act="apply-car" class="main">Restart with this car</button>
        </section>
      </div>
    </div>`;
  document.body.append(root);
  const note = root.querySelector('[data-note]'), panes = [...root.querySelectorAll('.pane')];
  const help = document.querySelector('#help .keys');
  if (help) root.querySelector('[data-pane="controls"]').innerHTML = `<h3>Controls</h3><div class="keys">${help.innerHTML}</div>`;
  let open = false;

  let chosePreset = false, requestedLaptop = laptop;
  const carPicker = root.querySelector('#pauseStarterCar');
  function sync() {
    for (const input of root.querySelectorAll('input[data-key]')) {
      if (input.type === 'checkbox') input.checked = !!settings[input.dataset.key]; else input.value = settings[input.dataset.key];
    }
    for (const button of root.querySelectorAll('.seg button')) button.classList.toggle('on', button.dataset.value === settings.quality);
    const chosen = settings.quality, target = chosen === 'auto' ? (chosePreset ? automaticQuality : quality) : chosen;
    const laptopSwitch = root.querySelector('[data-key="laptop"]');
    laptopSwitch.checked = requestedLaptop;
    laptopSwitch.disabled = target !== 'balanced' && target !== 'low';
    const differs = target !== quality || (!laptopSwitch.disabled && laptopSwitch.checked !== laptop);
    note.innerHTML = NOTES[chosen] + (differs ? ' <button data-act="reload">Reload to apply</button>' : chosen === 'auto' ? ` Running ${quality}.` : '');
    root.querySelector('[data-key="ao"]').disabled = quality === 'low';
  }
  function show(pane) { for (const p of panes) p.classList.toggle('hidden', p.dataset.pane !== pane); }
  function toggle(next = !open) {
    if (next === open) return open;
    open = next; root.classList.toggle('hidden', !open);
    if (open) { sync(); show('settings'); if (document.pointerLockElement) document.exitPointerLock?.(); root.querySelector('[data-act="resume"]').focus({ preventScroll: true }); }
    onToggle?.(open);
    return open;
  }

  root.addEventListener('input', (event) => {
    const input = event.target.closest('input[data-key]'); if (!input) return;
    settings[input.dataset.key] = input.type === 'checkbox' ? input.checked : Number(input.value);
    if (input.dataset.key === 'laptop') {
      requestedLaptop = input.checked;
      save(); sync(); return;
    }
    apply(settings); save();
  });
  // the backdrop closes the menu only for a click that also started on it
  let downOnBackdrop = false;
  root.addEventListener('pointerdown', (event) => { downOnBackdrop = event.target === root; });
  root.addEventListener('click', (event) => {
    const preset = event.target.closest('.seg button');
    if (preset) { chosePreset = true; settings.quality = preset.dataset.value; save(); sync(); return; }
    const act = event.target.closest('[data-act]')?.dataset.act;
    if (act === 'resume') toggle(false);
    else if (act === 'reset') { actions.reset(); toggle(false); }
    else if (act === 'restart') actions.restart();
    else if (act === 'reload') actions.reload(chosePreset);
    else if (act === 'controls') show(panes[1].classList.contains('hidden') ? 'controls' : 'settings');
    else if (act === 'car') {
      fillCarPicker(carPicker, getStarterCar());
      show('car');
      carPicker.focus();
    } else if (act === 'apply-car') actions.restartWithCar(carPicker.value);
    else if (event.target === root && downOnBackdrop) toggle(false);
  });
  // keys typed in the menu stay in the menu; Escape resumes
  root.addEventListener('keydown', (event) => { event.stopPropagation(); if (event.code === 'Escape') { event.preventDefault(); toggle(false); } });
  root.addEventListener('keyup', (event) => event.stopPropagation());

  return { toggle, get open() { return open; } };
}
