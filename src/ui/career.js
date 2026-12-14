import {
  story,
  jobs,
  prices,
  label,
  locations,
  fresh,
  restore,
  mission,
  saveKey,
  encounter,
  completeStop,
} from '../gameplay/career.js';
import { missionScene } from '../gameplay/mission-scene.js';

const money = (n) => '₹' + n.toLocaleString('en-IN');
const clock = (n) => Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0');
const button = (action, name, disabled = false) =>
  `<button data-do="${action}" ${disabled ? 'disabled' : ''}>${name}</button>`;
const row = (title, desc, cta) =>
  `<article><div><strong>${title}</strong><small>${desc}</small></div>${cta}</article>`;
const tabs = ['Story', 'Jobs', 'Garage', 'Property'];
export function createCareer(game) {
  const { env, police, hud } = game;
  const points = locations(game.world);
  let fx;
  let s = fresh(),
    saved = true;
  try {
    s = restore(localStorage.getItem(saveKey));
  } catch {
    saved = false;
  }
  function save() {
    if (s.run && vehicle && vehicle === game.car) {
      const { x, y, z, yaw } = vehicle;
      s.run.pose = { x, y, z, yaw };
    }
    try {
      localStorage.setItem(saveKey, JSON.stringify(s));
      saved = true;
    } catch {
      saved = false;
    }
  }
  const badge = document.createElement('button');
  badge.id = 'storyBadge';
  document.getElementById('hud').append(badge);
  const panel = document.createElement('section');
  panel.id = 'career';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Patna career');
  document.body.append(panel);
  let active = false,
    tab = 0,
    m = null,
    target,
    vehicle,
    previous,
    offer,
    delay = 35,
    notice = '',
    hold = 0,
    flush = 0,
    display = 0,
    intro = 0,
    damageCd = 0,
    returnLoan = false;
  function status() {
    return `${Math.ceil(s.fuel)}% fuel · ${Math.ceil(s.health)}% condition`;
  }
  function paint() {
    const next = story[s.chapter];
    const card = (item, action) =>
      row(
        item.title,
        item.line +
          '<br>' +
          item.stops.map((v) => points[v.point].name).join(' → ') +
          ' · ' +
          money(item.reward) +
          (item.seconds ? ' · ' + clock(item.seconds) : ''),
        button(action, 'Start', !!m || s.rep < (item.rep || 0)),
      );
    let body = '';
    if (!active) {
      body = row(
        'Apna Shehar, Apna Raaj',
        s.run
          ? 'Checkpoint saved · ' + mission(s).title
          : s.chapter
            ? 'Chapter ' + s.chapter + ' complete · ' + label(s.ride)
            : '₹5,000 aur ek second-hand bike. Junction se kahaani shuru karo.',
        button('join', s.run || s.chapter ? 'Continue' : 'Enter story'),
      );
    } else if (tab === 0) {
      if (next && !m) body = card(next, 'story');
      if (!next) body = '<h2>Patna Ka King · 10/10</h2>';
      body += story
        .map((v, i) =>
          row(
            String(i + 1).padStart(2, '0') + '　' + v.title,
            label(v.ride) + ' · ' + money(v.reward),
            '<b>' + (i < s.chapter ? '✓' : i === s.chapter ? 'NEXT' : 'LOCKED') + '</b>',
          ),
        )
        .join('');
    } else if (tab === 1) {
      body = (offer ? card(offer, 'help') : '') + jobs.map((j) => card(j, j.id)).join('');
    } else if (tab === 2) {
      body = row(
        'Roadside service',
        status() + ' · shared across rides',
        button('fuel', 'Fuel ₹300', s.fuel >= 100) + button('repair', 'Repair ₹500', s.health >= 100),
      );
      body += row(
        'Engine upgrade',
        label(s.ride) + ' · +15% acceleration',
        button('tune', s.tuned.includes(s.ride) ? 'Installed' : '₹1,200', !!m || s.tuned.includes(s.ride)),
      );
      for (const [id, cost] of Object.entries(prices)) {
        const owned = s.owned.includes(id);
        body += row(
          label(id),
          owned ? 'Owned' : 'Dealership',
          button('ride-' + id, owned ? (id === s.ride ? 'Recall' : 'Drive') : money(cost), !!m),
        );
      }
    } else {
      body = row(
        'Boring Road flat',
        'Rental income · +₹250 on every completed run',
        button('flat', s.home ? 'Owned' : '₹12,000', s.home),
      );
    }
    panel.innerHTML = `<div class="book"><header><div><small>PATNA　 /　 ${s.chapter} OF 10</small><h2>${money(s.cash)}　·　${s.rep} REP</h2></div>${button('close', 'Resume ×')}</header>
      ${active ? '<nav>' + tabs.map((n, i) => button('tab' + i, n, i === tab)).join('') + '</nav>' : ''}
      <div class="pages">${!saved ? '<p>Save unavailable · progress may be lost</p>' : ''}${notice ? '<p>' + notice + '</p>' : ''}
      ${m ? row(m.title, points[m.stops[s.run.i].point].name + ' · ' + status(), button('quit', 'Abandon')) : ''}
      ${body}${active && !m ? button('leave', 'Return to free roam') : ''}</div></div>`;
  }
  function toggle() {
    if (panel.hidden && !game.allowed()) return;
    panel.hidden = !panel.hidden;
    game.pause(!panel.hidden);
    if (!panel.hidden) {
      paint();
      panel.querySelector('button').focus({ preventScroll: true });
    } else {
      notice = '';
      badge.blur();
    }
    display = 0;
  }
  badge.onclick = toggle;
  function swap(id, pose) {
    returnLoan = false;
    vehicle = game.replace(id, pose);
    if (s.tuned.includes(id)) vehicle.driveForce *= 1.15;
  }
  function checkpoint() {
    const { i } = s.run;
    target = points[m.stops[i].point];
    hold = 0;
    fx.set(m, i, target, vehicle);
    save();
  }
  function start(item, resume = false) {
    fx ??= missionScene(game);
    m = item;
    if (!resume) s.run = { id: m.id, i: 0, left: m.seconds, from: m.id === 'help' ? m.stops[0].point : undefined };
    offer = null;
    delay = 40 + Math.random() * 60;
    previous = { mode: env.mode, custom: { ...env.custom } };
    if (m.hour != null) env.setCustom('hour', m.hour);
    if (m.sunset) {
      previous.sunset = env.sunsetHour();
      env.setCustom('hour', previous.sunset - s.run.left / m.seconds);
    }
    if (m.storm) env.preset('storm');
    game.sync();
    swap(m.id === 'welcome' && !s.run.i ? s.ride : m.ride, resume ? s.run.pose : null);
    checkpoint();
    intro = game.cinema ? 1.7 : 0;
    hud.toast(m.line, 5);
  }
  function end(message) {
    fx.clear();
    env.setMode(previous.mode);
    Object.assign(env.custom, previous.custom);
    game.sync();
    target = null;
    m = null;
    s.run = null;
    intro = 0;
    // A race ends at speed. Let the player brake before exchanging the loaner.
    returnLoan = game.car === vehicle && vehicle.variant !== s.ride;
    if (returnLoan && game.driving && !game.busy && vehicle.speed < 1.3) swap(s.ride);
    notice = message;
    hud.toast(message, 5);
    save();
  }
  function buy(cost, apply) {
    if (s.cash < cost) {
      notice = 'Balance kam hai. Jobs se kamao.';
      return;
    }
    s.cash -= cost;
    apply();
    save();
  }
  panel.onclick = (e) => {
    const a = e.target.closest('button')?.dataset.do;
    if (!a) return;
    notice = '';
    if (a === 'close') return toggle();
    if (a.startsWith('tab')) tab = Number(a.slice(-1));
    else if (a === 'quit') end('Mission cancelled · restart available');
    else if (a === 'fuel' || a === 'repair') {
      const field = a === 'fuel' ? 'fuel' : 'health',
        cost = a === 'fuel' ? 300 : 500;
      if (s.cash < cost && s[field] < 10) {
        s[field] = 15;
        notice = 'Emergency assistance · 15%';
        save();
      } else
        buy(cost, () => {
          s[field] = 100;
        });
    } else if (a === 'flat')
      buy(12000, () => {
        s.home = true;
      });
    else if (!m) {
      if (!game.driving && !game.nearCar && !(a === 'join' && s.run)) notice = 'Gaadi ke paas aao.';
      else if (game.driving && game.car.speed > 1.5) notice = 'Pehle gaadi roko.';
      else if (a === 'join') {
        active = true;
        if (s.run) start(mission(s), true);
        else swap(s.ride);
        save();
        if (s.run) return toggle();
      } else if (a === 'leave') {
        active = false;
        tab = 0;
        offer = null;
        save();
        swap(game.original);
        vehicle = null;
        refresh();
        return toggle();
      } else if (a === 'tune')
        buy(1200, () => {
          s.tuned.push(s.ride);
          swap(s.ride);
        });
      else if (a.startsWith('ride-')) {
        const id = a.slice(5),
          owned = s.owned.includes(id);
        buy(owned ? 0 : prices[id], () => {
          if (!owned) s.owned.push(id);
          s.ride = id;
          swap(id);
        });
      } else {
        const item = a === 'story' ? story[s.chapter] : a === 'help' ? offer : jobs.find((j) => j.id === a);
        if (item?.service && police?.level) notice = 'Pehle wanted level clear karo.';
        else if (item && s.rep >= (item.rep || 0)) {
          start(item);
          return toggle();
        }
      }
    }
    paint();
  };
  function incident(car) {
    const nearby = ['market', 'west', 'boring', 'dak', 'bailey', 'canal', 'fraser'].filter(
      (k) => Math.hypot(car.x - points[k].x, car.z - points[k].z) < 1800,
    );
    if (!nearby.length) return;
    offer = encounter(nearby[Math.floor(Math.random() * nearby.length)]);
    hud.toast(points[offer.stops[0].point].name + ' · Lift chahiye! J → Jobs', 6);
  }
  function update(dt) {
    const car = game.car;
    const driving = game.driving && car === vehicle;
    if (returnLoan && driving && !game.busy && car.speed < 1.3) {
      swap(s.ride);
      return;
    }
    if (driving) {
      s.fuel = Math.max(0, s.fuel - (car.speed * dt) / 500);
      damageCd -= dt;
      if (car.impact > 5 && damageCd <= 0) {
        s.health = Math.max(0, s.health - (car.impact - 4) * 1.2);
        damageCd = 0.7;
      }
    }
    if ((flush += dt) > 5) {
      flush = 0;
      save();
    }
    let hint = returnLoan && driving ? 'Stop to return the loan vehicle' : '';
    if (m) {
      if (game.down || police?.detained || car !== vehicle || !s.health || (m.service && police?.level))
        return end(
          'Mission failed · ' +
            (!s.health ? 'Repair in Garage' : car !== vehicle ? 'Vehicle changed' : 'Duty interrupted'),
        );
      const r = s.run,
        stop = m.stops[r.i];
      const d = Math.hypot(car.x - target.x, car.z - target.z);
      const gap = fx.update(dt, car, d, driving && m.service && r.i > 0);
      if (gap > 75) return end('Mission failed · VIP convoy lost');
      if (r.i && m.seconds) {
        r.left = Math.max(0, r.left - dt);
        if (m.sunset) env.setCustom('hour', previous.sunset - r.left / m.seconds);
        if (!r.left) return end('Time up · J se dobara try karo');
      }
      intro = driving && car.speed < 1 ? Math.max(0, intro - dt) : 0;
      const gate = stop.action === '>',
        near = d <= (gate ? 16 : 10) && Math.abs(car.y - target.y) < 3;
      const ready = driving && !game.busy && near && gap < 30 && (gate || car.speed < 1.3);
      hold = ready ? hold + dt : 0;
      if (ready && (gate || hold >= 0.65)) {
        if (m.id === 'welcome' && !r.i) swap(m.ride);
        const reward = completeStop(s, m);
        if (reward) return end(m.title + ' ✓  +' + money(reward) + ' · ' + s.rep + ' REP');
        checkpoint();
        hud.toast(
          m.id === 'auto'
            ? 'Fare meter · ' + money(Math.floor(r.i / 2) * 500) + ' / ₹2,000'
            : stop.action === '+'
              ? 'Sawaari baith gayi'
              : stop.action === '-'
                ? 'Drop complete'
                : 'Checkpoint ✓',
          2,
        );
        display = 0;
        return;
      }
      const angle = Math.atan2(target.x - car.x, target.z - car.z) - car.yaw;
      const bearing = ['↑', '↖', '←', '↙', '↓', '↘', '→', '↗'][
        ((Math.round((angle * 4) / Math.PI) % 8) + 8) % 8
      ];
      const action = !driving
        ? 'Gaadi mein baitho'
        : gap >= 30
          ? 'Wait for VIP'
          : near && !gate
            ? 'Ruko'
            : { '+': 'Pickup', '-': 'Drop', '>': 'Gate', '=': 'Stop' }[stop.action];
      hint = `${near ? '' : bearing} ${action} · ${target.name} · ${Math.round(d)} m${r.i && m.seconds ? ' · ' + clock(r.left) : ''}`;
    } else if ((delay -= dt) < 0) {
      delay = 45 + Math.random() * 60;
      incident(car);
    }
    if ((display -= dt) <= 0) {
      display = 0.15;
      badge.innerHTML = `<b>J　${m ? m.title + '　' + (s.run.i + 1) + '/' + m.stops.length : money(s.cash) + ' · ' + s.rep + ' REP'}</b>
        <span>${!s.fuel || !s.health ? 'Garage · service needed' : hint || status()}</span>`;
    }
  }
  function refresh() {
    if (!active) badge.textContent = 'J　Story';
  }
  refresh();
  window.addEventListener('pagehide', () => {
    if (active) save();
  });
  return {
    toggle,
    update(dt) {
      if (active) update(dt);
    },
    get open() {
      return !panel.hidden;
    },
    get state() {
      return s;
    },
    get target() {
      return target;
    },
    get scriptedSky() {
      return !!(m && (m.hour != null || m.sunset || m.storm));
    },
    get escort() {
      return fx?.escort;
    },
    get priority() {
      return game.traffic.priorityVehicle;
    },
    get intro() {
      return intro;
    },
    get stalled() {
      return active && vehicle === game.car && (!s.fuel || !s.health);
    },
  };
}
