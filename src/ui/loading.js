// The loading screen: a progress bar that only ever moves forward, and the failure panel.

// Returns progress(fraction, label): the bar fills to `fraction` (0..1) and shows `label` as the stage.
export function createLoadingBar() {
  const tip = document.getElementById('loadTip');
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && tip) tip.textContent = 'Drag on the right to look around. Tap Cam to change your view.';
  if (!touch && tip)
    fetch(new URL('../../assets/ui/loading/slides.json', import.meta.url))
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data?.tips?.length || !tip.isConnected) return;
        tip.textContent = data.tips[Math.floor(Math.random() * data.tips.length)];
      })
      .catch(() => {});
  const panel = document.getElementById('loading');
  const film = document.getElementById('loadFilm');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const connection = navigator.connection;
  const constrained = navigator.deviceMemory < 4 || navigator.hardwareConcurrency < 4;
  const query = new URLSearchParams(location.search);
  // The first frame is a separate still. Playback is optional and never blocks boot.
  if (
    film &&
    !query.has('capture') &&
    query.has('debug') && ['1', 'full'].includes(query.get('intro')) &&
    !query.has('autostart') &&
    !reduced.matches &&
    !connection?.saveData &&
    !/2g|3g/.test(connection?.effectiveType ?? '') &&
    !constrained &&
    film.canPlayType('video/mp4')
  ) {
    const cine = document.getElementById('cinematic');
    const stop = () => {
      if (!film.hasAttribute('src')) return;
      observer.disconnect();
      reduced.removeEventListener('change', stop);
      film.pause();
      film.removeAttribute('src');
      film.load();
      film.remove();
    };
    const observer = new MutationObserver(() => {
      if (
        panel.dataset.failed ||
        panel.dataset.leaving ||
        (panel.dataset.choosing && (cine.hidden || cine.dataset.mode !== 'gate'))
      )
        stop();
    });
    observer.observe(panel, { attributes: true });
    observer.observe(cine, { attributes: true });
    reduced.addEventListener('change', stop, { once: true });
    film.addEventListener('error', stop, { once: true });
    film.addEventListener('playing', () => film.classList.add('playing'), { once: true });
    film.addEventListener(
      'ended',
      () => {
        film.classList.remove('playing');
        film.addEventListener('transitionend', stop, { once: true });
      },
      { once: true },
    );
    film.muted = true;
    film.src = new URL(
      touch ? '../../assets/ui/loading/kurji-mobile.mp4' : '../../assets/ui/loading/kurji.mp4',
      import.meta.url,
    ).href;
    film.play().catch(stop);
  }
  const ui = { fill: document.getElementById('loadFill'), stage: document.getElementById('loadStage'), value: 0 };
  return function loadProgress(fraction, label) {
    if (!panel?.isConnected || !Number.isFinite(fraction) || fraction < ui.value) return;
    ui.value = Math.max(ui.value, Math.min(1, fraction));
    if (ui.fill?.isConnected) ui.fill.style.transform = `scaleX(${ui.value.toFixed(3)})`;
    const percent = document.getElementById('loadPercent');
    const shown = Math.floor(ui.value * 100);
    if (percent && percent.textContent !== shown + '%') {
      percent.textContent = shown + '%';
      ui.fill.parentElement.setAttribute('aria-valuenow', shown);
    }
    if (label && ui.stage?.isConnected && ui.stage.textContent !== label) ui.stage.textContent = label;
  };
}

// Startup could not finish. The page shell (index.html) shows the message: a download problem, an
// unsupported GPU, or a crash; without the shell, the loading panel offers a retry. Always rethrows.
export function startupFailed(error, kind) {
  if (window.__gpFatal) {
    window.__gpFatal(
      error,
      typeof kind === 'string'
        ? kind
        : /fetch|load|network|import|404|decod/i.test(String(error?.message ?? error))
          ? 'load'
          : 'crash',
    );
    throw error;
  }
  const loading = document.getElementById('loading');
  if (loading) {
    loading.dataset.failed = 'true';
    const panel = document.createElement('div');
    const message = document.createElement('p'),
      retry = document.createElement('button');
    message.textContent = 'Couldn\u2019t load Patna Simulation.';
    retry.type = 'button';
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => location.reload(), { once: true });
    panel.append(message, retry);
    loading.replaceChildren(panel);
  }
  throw error;
}
