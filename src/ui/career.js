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
  runGrade,
} from '../gameplay/career.js';
import { missionScene } from '../gameplay/mission-scene.js';
import { CHECK_SPEED } from '../realmap/checkpoints.js';

const money = (n) => '₹' + n.toLocaleString('en-IN');
const clock = (n) => Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0');
const button = (action, name, disabled = false) =>
  `<button data-do="${action}" ${disabled ? 'disabled' : ''}>${name}</button>`;
const row = (title, desc, cta) =>
  `<article><div><strong>${title}</strong><small>${desc}</small></div>${cta}</article>`;
// Temporary stage lineup. Set to false to restore the campaign, jobs and roadside offers.
const arrivalOnly = true;
const tabs = ['Story', 'Jobs', 'Garage', 'Property'];
const timeText = n => clock(n) + '.' + Math.floor(n * 10 % 10);
const bearings = ['↑', '↖', '←', '↙', '↓', '↘', '→', '↗'];
const actionText = { '+': 'Pickup', '-': 'Drop', '>': 'Gate', '=': 'Stop' };
const recordText = r => r ? `<em class="record">Best ${r.grade} · ${timeText(r.time)} · ${r.wins} clear${r.wins === 1 ? '' : 's'}</em>` : '';
const setText = (el, value) => { if (el.textContent !== value) el.textContent = value; };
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
  // Keep the original run in its usual save slot so older builds can still resume it.
  const pausedRun = arrivalOnly && s.run && s.run.id !== 'arrival' ? s.run : null;
  if (pausedRun) {
    s.run = restore(JSON.stringify({ ...s, run: s.arrivalCheckpoint })).run;
    if (s.run?.id !== 'arrival') s.run = null;
    delete s.arrivalCheckpoint;
  }
  const arrivalComplete = () => !!s.records.arrival?.wins;
  function playArrival() {
    return startCineChapter(story[0], arrivalComplete() && !s.run, s.run?.scene);
  }
  function save() {
    if (s.run && vehicle && vehicle === game.car) {
      const { x, y, z, yaw } = vehicle;
      s.run.pose = { x, y, z, yaw };
    }
    try {
      localStorage.setItem(saveKey, JSON.stringify(pausedRun ? { ...s, run: pausedRun, arrivalCheckpoint: s.run } : s));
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
  let result = '', retry = null, hudTitle, hudHint, hudMeta, meter;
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
    const card = (item, action) => {
      const duty = item.service === 'police';
      const title = duty ? '<i class="dispatch">BIHAR POLICE</i>' : '';
      return `<article class="assignment ${duty ? 'duty' : ''}"><div>${title}<strong>${item.title}</strong>
        <small>${item.line}</small><small class="route">${item.stops.map(v => points[v.point].name).join(' → ')}</small>
        <div class="terms">${label(item.ride)}　·　${money(item.reward + (s.home ? 250 : 0))}　·　${item.seconds ? clock(item.seconds) : 'No timer'}</div>
        ${recordText(s.records[item.id])}</div>${button(action, 'Start', !!m || s.rep < (item.rep || 0))}</article>`;
    };
    let body = '';
    if (arrivalOnly && (!active || tab === 0)) {
      const action = s.run ? 'Continue' : arrivalComplete() ? 'Replay' : 'Start';
      body = `<section class="career-cover"><small>ACT 1　 /　 PART 1</small><h2>Naya Shehar</h2>
        <div>Train se Patna Junction. Phir Mama ji ke saath Marine Drive.</div>
        ${button('arrival', action)}</section>`;
    } else if (!active) {
      body = `<section class="career-cover"><small>STORY MODE</small><h2>Apna Shehar, Apna Raaj</h2>
        <div>${s.run ? 'Saved checkpoint · ' + mission(s).title : s.chapter
          ? 'Chapter ' + s.chapter + ' complete · ' + label(s.ride)
          : '₹5,000 aur ek second-hand bike. Junction se kahaani shuru karo.'}</div>
        ${button('join', s.run || s.chapter ? 'Continue' : 'Enter story')}</section>
        <div class="rules">10 chapters · ${jobs.length} repeatable jobs · Garage &amp; property</div>`;
    } else if (tab === 0) {
      if (next && !m) body = card(next, 'story');
      if (!next) body = '<h2>Patna Ka King · 10/10</h2>';
      body += story.map((v,i) => i === s.chapter && !m ? '' : row(
        String(i+1).padStart(2, '0') + '　' + v.title,
        label(v.ride) + ' · ' + money(i < s.chapter ? Math.floor(v.reward/3) + (s.home ? 250 : 0) : v.reward) + recordText(s.records[v.id]),
        i < s.chapter ? button('replay-' + i, 'Replay', !!m) : '<b>' + (i === s.chapter ? 'NEXT' : 'LOCKED') + '</b>',
      )).join('');
    } else if (tab === 1) {
      body = (offer ? card(offer, 'help') : '') +
        jobs.filter(j=>j.service==='police').map(j=>card(j,j.id)).join('') +
        jobs.filter(j=>j.service!=='police').map(j=>card(j,j.id)).join('');
    } else if (tab === 2) {
      body = row(
        'Roadside service',
        status() + ' · shared across rides',
        button('fuel', 'Fuel ₹300', s.fuel >= 100) + button('repair', 'Repair ₹500', s.health >= 100 && !game.car.condition && !game.car.panelHits),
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
    const count = arrivalOnly ? 1 : story.length;
    const completed = arrivalOnly ? Number(arrivalComplete()) : s.chapter;
    const progress = Math.round(completed * 100 / count);
    const score = !arrivalOnly && active && tab < 2 ? `<div class="rules">Clean streak <b>${s.cleanStreak}</b>　 Best <b>${s.bestStreak}</b>　·　S rank · No hits or alerts. Keep 20% spare on timed runs.</div>` : '';
    panel.innerHTML = `<div class="book"><header><div><small>PATNA　 /　 ${completed} OF ${count}</small><h2>${money(s.cash)}　·　${s.rep} REP</h2></div>${button('close', 'Resume ×')}</header>
      <div class="chapters"><div style="width:${progress}%"></div></div>
      ${active ? '<nav>' + tabs.map((n, i) => arrivalOnly && i === 1 ? '' : button('tab' + i, n, i === tab)).join('') + '</nav>' : ''}
      <div class="pages">${!saved ? '<p>Save unavailable · progress may be lost</p>' : ''}${notice ? '<p>' + notice + '</p>' : ''}
      ${active && !m && tab<2 ? result : ''}
      ${m ? row(m.title, points[m.stops[s.run.i].point].name + ' · ' + status(), button('quit', 'Abandon')) : ''}
      ${score}${body}${active && !m ? button('leave', 'Return to free roam') : ''}</div></div>`;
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
    vehicle = game.replace(id, pose, m?.service);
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
    result = ''; retry = null; damageCd = 0; display = 0;
    if (!resume) s.run = { id: m.id, i: 0, left: m.seconds, elapsed: 0, hits: 0, alerted: !!police.level, from: m.id === 'help' ? m.stops[0].point : undefined };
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
    hud.toast(m.radio?.[s.run.i] || m.line, 5);
  }
  function end(message, won = false) {
    tab = jobs.includes(m) ? 1 : 0;
    if (!won) {
      s.cleanStreak = 0;
      retry = m;
      result = row(m.title, message, button('retry','Retry'));
    }
    display = 0;
    badge.removeAttribute('data-state');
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
    notice = '';
    hud.toast(message, 5);
    save();
  }
  function buy(cost, apply) {
    if (s.cash < cost) {
      notice = arrivalOnly ? 'Balance kam hai.' : 'Balance kam hai. Jobs se kamao.';
      return;
    }
    s.cash -= cost;
    apply();
    save();
  }
  let storyPlaying = false;
  function startCineChapter(item, isReplay = false, resumeScene = null) {
    if (!game.story || storyPlaying) return;
    tab = 0;
    storyPlaying = true;
    active = true;
    const startedAt = performance.now();
    if (!isReplay && !resumeScene) {
      s.run = { id: item.id, i: 0, left: 0, elapsed: 0, hits: 0, alerted: false, scene: null };
      save();
    }
    if (!panel.hidden) toggle();
    game.story.play(item.id, {
      resume: resumeScene ?? undefined,
      onScene: (sceneId) => {
        if (!isReplay && s.run?.id === item.id) { s.run.scene = sceneId; save(); }
      },
      onDone: (res) => {
        storyPlaying = false;
        if (res?.completed) {
          const elapsed = Math.round(((performance.now() - startedAt) / 1000) * 100) / 100;
          const prev = s.records[item.id];
          s.records[item.id] = { wins: (prev?.wins || 0) + 1, time: Math.min(prev?.time ?? Infinity, elapsed), grade: 'S' };
          const payout = (isReplay ? Math.floor(item.reward / 3) : item.reward) + (s.home ? 250 : 0);
          s.cash += payout;
          if (!isReplay && story[s.chapter] === item) {
            s.chapter++;
            s.rep += 10;
            s.cleanStreak++;
            s.bestStreak = Math.max(s.cleanStreak, s.bestStreak);
          }
          s.run = null;
          save();
          result = row(item.title, 'Part complete · +' + money(payout), '<b class="medal">S</b>');
          hud.toast(item.title + ' · +' + money(payout), 5);
        } else {
          s.run = null;
          save();
          hud.toast('Story paused · J se dobara shuru karo', 4);
        }
      },
    }).catch((err) => {
      storyPlaying = false;
      s.run = null;
      save();
      console.error('[career story]', err);
    });
  }
  panel.onclick = (e) => {
    const a = e.target.closest('button')?.dataset.do;
    if (!a || !panel.contains(e.target) || e.target.closest('button').disabled) return;
    notice = '';
    if (a === 'close') return toggle();
    if (arrivalOnly) {
      if (a === 'arrival') return playArrival();
      if (!['tab0', 'tab2', 'tab3', 'leave', 'fuel', 'repair', 'flat', 'tune'].includes(a) && !a.startsWith('ride-')) return;
    }
    if (a.startsWith('tab')) tab = Number(a.slice(-1));
    else if (a === 'quit') end('Mission cancelled · restart available');
    else if (a === 'fuel' || a === 'repair') {
      const field = a === 'fuel' ? 'fuel' : 'health',
        cost = a === 'fuel' ? 300 : 500;
      if (a==='repair' && (!game.driving && !game.nearCar || game.car.speed>1 || game.burning())) {
        notice='Stop beside the vehicle and wait for any fire to go out.';
      } else if (s.cash < cost && s[field] < 10) {
        s[field] = 15;
        if(a==='repair')game.assist();
        notice = 'Emergency assistance · 15%';
        save();
      } else
        buy(cost, () => {
          s[field] = 100;
          if(a==='repair')game.repair();
        });
    } else if (a === 'flat')
      buy(12000, () => {
        s.home = true;
      });
    else if (!m) {
      const cineItem = a === 'story' ? story[s.chapter] : a === 'replay-0' ? story[0] : a === 'join' && s.run?.id === 'arrival' ? story[0] : null;
      const isCine = !!(cineItem?.id === 'arrival' && game.story);
      if (!isCine && !game.driving && !game.nearCar && !(a === 'join' && s.run)) notice = 'Gaadi ke paas aao.';
      else if (!isCine && game.driving && game.car.speed > 1.5) notice = 'Pehle gaadi roko.';
      else if (a === 'join') {
        active = true;
        if (s.run?.id === 'arrival' && game.story) return startCineChapter(story[0], false, s.run.scene);
        if (s.run) start(mission(s), true);
        else if (game.driving || game.nearCar) swap(s.ride);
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
        const replay = a.startsWith('replay-') ? Number(a.slice(7)) : -1;
        const item = a === 'retry' ? retry : replay >= 0 && replay < s.chapter ? story[replay]
          : a === 'story' ? story[s.chapter] : a === 'help' ? offer : jobs.find((j) => j.id === a);
        if (item?.id === 'arrival' && game.story) return startCineChapter(item, replay >= 0);
        if (item && (!s.health || !s.fuel)) notice = 'Garage · Repair or refuel first';
        else if (item?.service && police?.level) notice = 'Pehle wanted level clear karo.';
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
        if (s.run) s.run.hits++;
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
      if (r.i) r.elapsed += dt;
      if (police.level) r.alerted = true;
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
      const dwell = m.dwell?.[r.i] ?? .65;
      if (ready && (gate || hold >= dwell)) {
        if (m.id === 'welcome' && !r.i) swap(m.ride);
        const prev = s.records[m.id];
        const reward = completeStop(s, m);
        if (reward) {
          const grade = runGrade(r, m), record = s.records[m.id];
          const pb = prev && record.time < prev.time;
          const summary = timeText(r.elapsed) + ' · ' + r.hits + ' impacts' + (r.alerted ? ' · Police alert' : '');
          result = row(m.title + (pb ? ' · Personal best' : ''), summary + ' · +' + money(reward), '<b class="medal">' + grade + '</b>');
          return end(grade + ' rank · +' + money(reward) + ' · ' + (pb ? 'Personal best' : m.title), true);
        }
        checkpoint();
        hud.toast(
          m.radio ? m.radio[r.i] : m.id === 'auto'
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
      if ((display -= dt) > 0) return;
      const angle = Math.atan2(target.x - car.x, target.z - car.z) - car.yaw;
      const bearing = bearings[((Math.round(angle * 4 / Math.PI) % 8) + 8) % 8];
      const action = !driving ? 'Gaadi mein baitho' : gap >= 30 ? 'Wait for VIP'
        : near && !gate ? ready ? 'Hold ' + Math.ceil((dwell-hold)*10)/10 + 's' : 'Stop'
        : m.objectives?.[r.i] ?? actionText[stop.action];
      const distance = d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m';
      const timed = r.i && m.seconds;
      const time = timed ? clock(Math.ceil(r.left)) : r.i ? clock(r.elapsed) : 'To start';
      const extra = m.service && police.approach ? 'Check post · ' + CHECK_SPEED + ' km/h'
        : m.escort && r.i ? 'Convoy ' + Math.round(gap) + ' m' : r.hits ? r.hits + ' impacts' : r.alerted ? 'Alerted' : 'Clean';
      hint = (near ? '' : bearing + ' ') + action + ' · ' + target.name;
      renderBadge(m.title + '　' + (r.i + 1) + '/' + m.stops.length, hint,
        distance + '　·　' + time + '　·　' + extra, ready && !gate ? hold/dwell : r.i/m.stops.length,
        timed && r.left <= 30 ? 'urgent' : m.service === 'police' ? 'duty' : 'running');
      display = ready && !gate ? .07 : .15;
    } else {
      if (!arrivalOnly && (delay -= dt) < 0) {
        delay = 45 + Math.random() * 60;
        incident(car);
      }
      if ((display -= dt) > 0) return;
      renderBadge(money(s.cash) + ' · ' + s.rep + ' REP', hint || (retry ? 'Retry · ' + retry.title : status()), '', 0, 'idle');
      display = .25;
    }
  }
  function renderBadge(title, hint, meta, progress, state) {
    if (!hudTitle) {
      badge.innerHTML = '<b></b><span></span><small></small><i></i>';
      [hudTitle, hudHint, hudMeta, meter] = badge.children;
    }
    setText(hudTitle, 'J　' + title);
    setText(hudHint, !s.fuel || !s.health ? 'Garage · service needed' : hint);
    setText(hudMeta, meta);
    if (badge.dataset.state !== state) badge.dataset.state = state;
    const value = 'scaleX(' + progress.toFixed(2) + ')';
    if (meter.style.transform !== value) meter.style.transform = value;
  }
  function refresh() {
    if (!active) {
      hudTitle = null;
      badge.removeAttribute('data-state');
      badge.textContent = 'J　Story';
    }
  }
  refresh();
  window.addEventListener('pagehide', () => {
    if (active) save();
  });
  return {
    toggle,
    get entry() {
      if (arrivalOnly) return {
        title: s.run ? 'Continue Story' : arrivalComplete() ? 'Replay Story' : 'Story Mode',
        detail: 'Act 1 · Naya Shehar',
      };
      const item = mission(s) || story[s.chapter];
      return {
        title: s.run || s.chapter ? 'Continue Story' : 'Story Mode',
        detail: item ? item.title : 'All chapters complete · Jobs & garage',
      };
    },
    enterStory() {
      if (arrivalOnly) return playArrival();
      active = true;
      if (game.story && (s.run?.id === 'arrival' || (!s.run && story[s.chapter]?.id === 'arrival')))
        return startCineChapter(story[0], false, s.run?.scene);
      if (s.run) start(mission(s), true);
      else if (story[s.chapter]) start(story[s.chapter]);
      else { swap(s.ride); tab = 1; }
      intro = 0;
      display = 0;
    },
    get workshopFee(){return active ? 500 : 0;},
    get needsRepair(){return active && s.health<100;},
    workshop(){
      if(!active)return true;
      if(s.cash<500)return false;
      buy(500,()=>{s.health=100;});
      return true;
    },
    fine(amount) {
      if (!active) return 0;
      const paid = Math.min(s.cash, amount);
      s.cash -= paid;
      s.cleanStreak = 0;
      save();
      return paid;
    },
    update(dt) {
      if (active && !storyPlaying) update(dt);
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
