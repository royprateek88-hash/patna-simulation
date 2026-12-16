import { axes, distance } from './minds.js';

export function attachInspector(sim, visible) {
  const box = document.createElement('pre');
  box.style.cssText =
    'position:fixed;top:12px;left:12px;z-index:5000;background:#08121cec;color:#d2fbe9;padding:14px;font:12px/1.45 monospace;max-width:92vw;max-height:82vh;overflow:hidden;pointer-events:none;white-space:pre-wrap';
  document.body.append(box);
  box.hidden = !visible;
  window.addEventListener('keydown', (e) => {
    if (e.code === 'F8' && !e.repeat) {
      box.hidden = !box.hidden;
      e.preventDefault();
    }
  });
  let last = 0,
    frames = 0,
    decisions = 0;
  sim.present = () => {
    if (box.hidden || !sim.focus) return;
    const now = performance.now();
    frames++;
    if (last && now - last < 400) return;
    const hz = last ? 1000 / (now - last) : 0;
    const drivers = sim.traffic.vehicles.filter((v) => v.active && !v.parked);
    const people = sim.crowd.people,
      units = sim.dispatch.pool.filter((u) => u.active);
    const counts = {},
      lod = [0, 0, 0, 0];
    const lines = [
      'PATNA   /   WORLD AI    F8',
      drivers.length + ' drivers   ' + people.length + ' walkers   ' + units.length + ' units',
      (frames * hz).toFixed(0) +
        ' fps   AI ' +
        sim.cost.toFixed(3) +
        ' ms avg   ' +
        sim.peak.toFixed(2) +
        ' peak   ' +
        Math.round((sim.decisions - decisions) * hz) +
        ' decisions/s',
    ];
    for (const list of [drivers, people, units]) {
      let close = null;
      for (const v of list) {
        const m = v.mind;
        lod[m?.lod ?? (v.model ? 0 : 3)]++;
        if (!m) continue;
        counts[m.state] = (counts[m.state] || 0) + 1;
        if (!close || distance(v, sim.focus) < distance(close, sim.focus)) close = v;
      }
      if (close) {
        const m = close.mind;
        lines.push(
          '',
          m.key +
            '   ' +
            (m.occupation || 'service') +
            ' / ' +
            (m.goal || 'duty') +
            '   ' +
            m.state +
            '   ' +
            Math.round(distance(close, sim.focus)) +
            'm',
          axes.map((k) => k + ' ' + Math.round(100 * m.traits[k])).join('  ')
        );
      }
    }
    lines.push(
      '',
      'LOD near / mid / far / waiting   ' + lod.join(' / '),
      Object.entries(counts)
        .map(([s, n]) => s + ' ' + n)
        .join('   '),
      'Fares ' +
        sim.fares.boarded +
        ' boarded   ' +
        sim.fares.dropped +
        ' dropped   ' +
        sim.fares.riding.size +
        ' riding',
      'Pursuits ' + units.filter((u) => u.mind.state === 'pursue').length + '   Events ' + sim.events.active.length
    );
    lines.push(
      'Citations ' +
        sim.events.totals.citation +
        '   Rescues ' +
        sim.events.totals.rescue +
        '   Foreground ' +
        sim.events.disposition.foreground +
        '   Regional ' +
        sim.events.disposition.regional
    );
    lines.push(
      'Contact ' +
        sim.contacts.physical +
        ' / damage ' +
        sim.contacts.damaging +
        ' / near misses ' +
        sim.contacts.nearMiss,
      'Route plans ' +
        sim.dispatch.nav.stats.success +
        '/' +
        sim.dispatch.nav.stats.plans +
        '   transfers ' +
        sim.dispatch.nav.stats.transfers,
      'Journeys ' + JSON.stringify(sim.journeys.stats),
      'Outcomes ' + JSON.stringify(sim.events.outcomes)
    );
    for (const e of sim.events.active)
      lines.push('#' + e.id + ' ' + e.reason + ' · ' + e.phase + ' · ' + Math.ceil(e.until - sim.t) + 's');
    box.textContent = lines.join('\n');
    sim.peak = 0;
    decisions = sim.decisions;
    last = now;
    frames = 0;
  };
}
