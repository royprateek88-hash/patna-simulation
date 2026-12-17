// World metres, north/east. The river checkpoints use the carriageway's own
// elevation so driving under a span cannot finish a race on top of it.
export function locations(world) {
  const points = {};
  function street(id, name, x, z) {
    points[id] = { name, x, z, y: world.heightAt(x, z) };
  }
  street('junction', 'Patna Junction', -1803, -228);
  street('fraser', 'Fraser Road', -782, -90);
  street('dak', 'Dak Bungalow', -1166, -2);
  street('boring', 'Boring Road', -464, -2537);
  street('canal', 'Boring Canal Road', -336, -1903);
  street('hospital', 'Aparajita Hospital · approach', -216, -1821);
  street('bailey', 'Bailey Road', -1048, -1429);
  street('west', 'Gandhi Maidan · West', -262, 166);
  street('maidan', 'Gandhi Maidan · South', -570, 681);
  street('east', 'Gandhi Maidan · East', -316, 843);
  street('market', 'Exhibition Road', -611, 408);
  for (const [id, name, s] of [
    ['digha', 'Digha · start', 800],
    ['river', 'Ganga Path', 1700],
    ['kurji', 'Kurji · riverfront', 2800],
    ['drive', 'Marine Drive', 4000],
    ['ghat', 'Bans Ghat · approach', 5500],
  ]) {
    points[id] = { name, ...world.spawn(new URLSearchParams({ s })) };
  }
  // Junction traffic joins the westbound carriageway. The race comes from
  // Digha on the other side of a continuous median. Keep the two stops on
  // their respective carriageways, including their own deck elevations.
  const westbound = world.cws[1];
  for (const id of ['drive', 'ghat']) {
    const p = points[id];
    const i = world.index.nearestOn(westbound, p.x, p.z);
    points[id + 'West'] = {
      name: p.name + ' · westbound',
      x: westbound.x[i] + westbound.nx[i] * 1.85,
      z: westbound.z[i] + westbound.nz[i] * 1.85,
      y: westbound.elevation(i),
      yaw: Math.atan2(westbound.tx[i], westbound.tz[i]),
    };
  }
  return points;
}

// A + stop boards a passenger, a - stop drops the party, a > gate can be
// crossed at speed. Timed work starts on reaching the first stop.
function route(id, title, ride, reward, seconds, path, line, extra = {}) {
  return {
    id,
    title,
    ride,
    reward,
    seconds,
    line,
    ...extra,
    stops: path.split(' ').map((token) => ({
      point: token.slice(1),
      action: token[0],
    })),
  };
}
// Keep in-progress saves from the original two-stop introduction playable.
const welcome = route('welcome', 'Patna Mein Swagat', 'Fortuner', 2500, 0, '=junction =driveWest',
  'Chabi Junction pe hai. Fortuner Marine Drive tak pahucha do.');
export const story = [
  route(
    'arrival',
    'Naya Shehar',
    'Classic350',
    2500,
    0,
    '=junction =driveWest',
    'Train, Patna Junction, aur Mama ji ke ghar ka pehla din.',
  ),
  route(
    'rush',
    'Boring Road Rush',
    'Swift',
    3000,
    300,
    '+boring -maidan',
    'Office ka time hai bhaiya, Maidan jaldi pahucha dijiye!',
    { hour: 9 },
  ),
  route(
    'race',
    'Marine Drive Midnight',
    'Thar',
    4500,
    215,
    '=digha >river >kurji >drive >ghat',
    'Raat ke baarah. Paanch nishaan. Ek hi mauka.',
    { hour: 0 },
  ),
  route(
    'escort',
    'Gandhi Maidan VIP',
    'Bolero',
    5000,
    240,
    '=west >maidan >east =market',
    'Kaali gaadi peeche hai. Kaafila saath rakhna.',
    { escort: true },
  ),
  route(
    'medic',
    'Bailey Road Emergency',
    'Innova',
    4000,
    160,
    '+bailey >canal -hospital',
    'Patient ko hospital le chalo. Siren pe raasta milega.',
    { service: 'ambulance' },
  ),
  route(
    'rain',
    'Patna Ki Baarish',
    'Scorpio',
    5500,
    320,
    '+dak +market -west',
    'Paani bhar raha hai! Dono jagah se logon ko nikaalo.',
    { storm: true, hour: 16 },
  ),
  route(
    'chhath',
    'Chhath Special',
    'Ertiga',
    6000,
    420,
    '+junction +fraser -ghatWest',
    'Sooraj doobne se pehle poore parivaar ko ghat le chalo.',
    { sunset: true },
  ),
  route(
    'auto',
    'Auto Wala Bhaiya',
    'Auto',
    2000,
    0,
    '+junction -dak +market -maidan +west -fraser +canal -boring',
    'Chaar sawaari, har trip ke paanch sau. Aaj ka target do hazaar.',
  ),
  route(
    'train',
    'Junction Express',
    'Baleno',
    6500,
    225,
    '+east -junction',
    'Train chhoot jaayegi! Seedha Junction chaliye.',
  ),
  route(
    'king',
    'Patna Ka King',
    'Fortuner',
    15000,
    1200,
    '=junction >dak >maidan >bailey >boring >drive =ghat',
    'Junction se Ganga tak. Aaj poora Patna tumhe jaanega.',
    { rep: 90, hour: 17 },
  ),
];
export const jobs = [
  route('cab', 'City cab', 'Swift', 850, 210, '+fraser -boring', 'Boring Road chalenge bhaiya?'),
  route(
    'food',
    'Litti delivery',
    'Motorbike_03',
    550,
    155,
    '=market =junction',
    'Garam litti hai, Junction pe parcel de dena.',
  ),
  route(
    'patrol',
    'Police duty',
    'Bolero',
    1250,
    210,
    '=west =market =dak =junction',
    'Har chowk pe ruk kar patrol report karo.',
    { service: 'police' },
  ),
  route(
    'rescue',
    'Ambulance duty',
    'Innova',
    1450,
    240,
    '+fraser -hospital',
    'Emergency call hai. Patient ko sambhaal ke le jaana.',
    { service: 'ambulance' },
  ),
  route(
    'watch', 'Night Watch', 'Bolero', 1950, 205, '=dak +market -west',
    'Exhibition Road par ek musafir akela hai. Maidan ke gate tak surakshit pahuchao.',
    { service: 'police', hour: 22, dwell: [1, 3, 2],
      objectives: ['Sign on', 'Verify pickup', 'Reunite family'],
      radio: ['Control · Report at Dak Bungalow', 'Control · Hold for 3s at Exhibition Road', 'West gate · Family waiting'] },
  ),
  route(
    'detail', 'Riverfront Convoy', 'Bolero', 2700, 285, '=digha >river >kurji =drive',
    'Kaafile ko Kurji se Marine Drive le chalo. Black Fortuner ko 30 m ke andar rakho.',
    { service: 'police', hour: 6, escort: true,
      objectives: ['Meet convoy', 'Lead convoy', 'Pass Kurji', 'Park together'],
      radio: ['Control · Meet the Fortuner at Digha', 'Convoy rolling · Keep a steady pace',
        'Ganga Path clear · Continue to Kurji', 'Final stretch · Stop at Marine Drive'] },
  ),
];
export function encounter(from) {
  return route(
    'help',
    'Lift chahiye',
    'Alto',
    700,
    240,
    '+' + from + ' -junction',
    'Auto nahi mil raha. Junction tak lift de doge?',
  );
}
export const prices = { Motorbike_03: 0, Auto: 3500, Swift: 6500, Thar: 12000, Scorpio: 18000, Fortuner: 28000 };
export const label = (id) => (id === 'Motorbike_03' ? 'Used bike' : id);
export const saveKey = 'patna.career.v1';
export function fresh() {
  return {
    cash: 5000,
    rep: 0,
    chapter: 0,
    ride: 'Motorbike_03',
    owned: ['Motorbike_03'],
    tuned: [],
    home: false,
    fuel: 100,
    health: 100,
    run: null,
    records: {},
    cleanStreak: 0,
    bestStreak: 0,
  };
}
export function restore(raw) {
  const s = JSON.parse(raw);
  if (
    !s ||
    !Number.isInteger(s.chapter) ||
    s.chapter < 0 ||
    s.chapter > story.length ||
    ![s.cash, s.rep, s.fuel, s.health].every((n) => Number.isFinite(n) && n >= 0) ||
    s.fuel > 100 ||
    s.health > 100 ||
    !Array.isArray(s.owned) ||
    !s.owned.includes(s.ride) ||
    !s.owned.every((k) => Object.hasOwn(prices, k)) ||
    !Array.isArray(s.tuned) ||
    !s.tuned.every((k) => s.owned.includes(k))
  )
    return fresh();
  // Optional fields extend v1 saves without invalidating an active checkpoint.
  const records = {};
  for (const id of [...story, ...jobs].map(v => v.id).concat('help')) {
    const row = s.records?.[id];
    if (row && Number.isSafeInteger(row.wins) && row.wins > 0 && Number.isFinite(row.time) &&
        row.time >= 0 && ['S','A','B','C'].includes(row.grade)) records[id] = row;
  }
  s.records = records;
  s.cleanStreak = Number.isSafeInteger(s.cleanStreak) && s.cleanStreak > 0 ? s.cleanStreak : 0;
  s.bestStreak = Math.max(s.cleanStreak, Number.isSafeInteger(s.bestStreak) ? s.bestStreak : 0);
  const m = mission(s);
  if (
    !m ||
    !Number.isInteger(s.run.i) ||
    !m.stops[s.run.i] ||
    !Number.isFinite(s.run.left) ||
    s.run.left < 0 ||
    s.run.left > m.seconds
  )
    s.run = null;
  if (s.run) {
    const r = s.run;
    if (!Number.isFinite(r.elapsed) || r.elapsed < 0) r.elapsed = m.seconds - r.left;
    if (!Number.isSafeInteger(r.hits) || r.hits < 0) r.hits = 0;
    r.alerted = !!r.alerted;
  }
  const pose = s.run?.pose;
  if (
    pose &&
    (![pose.x, pose.y, pose.z, pose.yaw].every(Number.isFinite) ||
      Math.abs(pose.x) > 30000 ||
      Math.abs(pose.z) > 30000 ||
      Math.abs(pose.y) > 200)
  )
    delete s.run.pose;
  return s;
}
export function mission(s) {
  const r = s.run;
  if (!r) return null;
  if (r.id === 'welcome') return welcome;
  if (r.id === 'help' && ['market', 'west', 'boring', 'dak', 'bailey', 'canal', 'fraser'].includes(r.from))
    return encounter(r.from);
  return story.slice(0, s.chapter + 1).find(m => m.id === r.id) || jobs.find(m => m.id === r.id);
}
export function passengers(m, i) {
  const party = [];
  for (const stop of m.stops.slice(0, i)) {
    if (stop.action === '+') party.push(stop.point);
    if (stop.action === '-') party.length = 0;
  }
  return party;
}
export function runGrade(run, m) {
  if (run.alerted || run.hits >= 3) return 'C';
  if (run.hits) return 'B';
  return !m.seconds || run.left >= m.seconds * .2 ? 'S' : 'A';
}

export function completeStop(s, m) {
  if (++s.run.i < m.stops.length) return 0;
  const r = s.run, grade = runGrade(r, m), prev = s.records[m.id];
  const elapsed = Math.round((r.elapsed ?? 0) * 100) / 100;
  s.records[m.id] = {
    wins: (prev?.wins || 0) + 1,
    time: Math.min(prev?.time ?? Infinity, elapsed),
    grade: !prev || 'SABC'.indexOf(grade) < 'SABC'.indexOf(prev.grade) ? grade : prev.grade,
  };
  s.cleanStreak = grade === 'S' || grade === 'A' ? s.cleanStreak + 1 : 0;
  s.bestStreak = Math.max(s.cleanStreak, s.bestStreak);
  const replay = m === welcome ? s.chapter > 0 : story.includes(m) && story[s.chapter] !== m;
  const payout = (replay ? Math.floor(m.reward / 3) : m.reward) + (s.home ? 250 : 0);
  s.cash += payout;
  if (story[s.chapter] === m || (m === welcome && !s.chapter)) {
    s.chapter++;
    s.rep += 10;
  } else if (!replay) s.rep += 3;
  s.run = null;
  return payout;
}
