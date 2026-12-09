// Title-screen location choice. The page loads the chosen place straight away (the saved choice, or
// ?loc=), so the title shows one card per location: the loaded one starts the drive, another reloads into
// that place and is remembered. Arrow keys / Tab move between cards, Enter or a click / tap picks.
import { LOCATIONS, COMPACT } from './locations/index.js';

export function createLocationPicker({ current, query, remember }) {
  const start = document.getElementById('start');
  const list = document.getElementById('places');
  // the loading screen names the place being built
  const where = document.getElementById('loadPlace');
  if (where) where.textContent = current === COMPACT ? 'Compact drive · Marine Drive' : `${current.name} · ${current.subtitle}`;
  if (current.blurb && start) {
    const p = start.querySelector('p.blurb');
    if (p) p.textContent = current.blurb;
  }
  if (!start || !list) return { cards: [] };

  const go = (entry) => {
    if (entry === current || entry.id === current.id) return false;
    if (!entry.ready) return true;
    remember(entry.id);
    const next = new URL(location.href);
    // the URL carries the choice too, so it holds without site storage (private mode)
    next.searchParams.delete('map');
    next.searchParams.set('loc', entry.id);
    location.href = next.href;
    return true;
  };

  const cards = [];
  const make = (entry, i, small) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'place' + (small ? ' small' : '');
    b.dataset.loc = entry.id;
    const here = entry.id === current.id, soon = !entry.ready;
    if (here) b.classList.add('here');
    if (soon) { b.classList.add('soon'); b.setAttribute('aria-disabled', 'true'); }
    const tag = here ? 'Ready' : soon ? 'Coming soon' : small ? 'Switch' : 'Load';
    b.innerHTML = `<span class="num">${small ? '' : String(i + 1).padStart(2, '0')}</span><span class="nm"></span><span class="sb"></span><span class="tag">${tag}</span>`;
    b.querySelector('.nm').textContent = entry.name;
    b.querySelector('.sb').textContent = entry.subtitle;
    b.setAttribute('aria-label', `${entry.name}, ${entry.subtitle}${here ? ' (loaded, press to drive)' : soon ? ' (coming soon)' : ''}`);
    b.addEventListener('click', (event) => {
      // the loaded place lets the click reach #start, which starts the drive
      if (!here) { event.stopPropagation(); go(entry); }
    });
    cards.push(b);
    return b;
  };
  LOCATIONS.forEach((entry, i) => list.append(make(entry, i, false)));
  list.append(make(COMPACT, LOCATIONS.length, true));

  // keyboard: arrows move focus between the cards; Enter / Space on another place switches to it
  addEventListener('keydown', (e) => {
    if (start.classList.contains('hidden')) return;
    const at = cards.indexOf(document.activeElement);
    if (/^Arrow(Left|Right|Up|Down)$/.test(e.code)) {
      const step = e.code === 'ArrowLeft' || e.code === 'ArrowUp' ? -1 : 1;
      const from = at < 0 ? cards.findIndex(c => c.classList.contains('here')) : at;
      cards[(from + step + cards.length) % cards.length].focus();
      e.preventDefault(); e.stopPropagation();
      return;
    }
    if ((e.code === 'Enter' || e.code === 'Space') && at >= 0 && !cards[at].classList.contains('here')) {
      e.preventDefault(); e.stopPropagation();
      const entry = [...LOCATIONS, COMPACT][at];
      go(entry);
    }
  }, true);
  return { cards };
}
