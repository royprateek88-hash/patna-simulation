// Cinematic trailer that plays while the game loads underneath.
// Laptop gets the 16:9 cut, phones (portrait) the 9:16 cut. Skip with the button, Esc, Enter or Space.
// ?intro=0 turns it off; headless captures never see it.
const Q = new URLSearchParams(location.search);
const box = document.getElementById('intro');

if (box && !Q.has('capture') && !Q.has('autostart') && Q.get('intro') !== '0') {
  const video = box.querySelector('video'), sound = box.querySelector('.snd'), skip = box.querySelector('.skip');
  const pick = () => (matchMedia('(orientation: portrait)').matches ? '9x16' : '16x9');
  let cut = pick();
  const load = () => {
    video.poster = `assets/intro/poster-${cut}.jpg`;
    video.src = `assets/intro/intro-${cut}.mp4`;
  };
  load();
  box.classList.remove('hidden');
  video.muted = true;
  video.play().catch(() => {});

  // phone rotated mid-trailer: swap to the other cut at the same moment
  matchMedia('(orientation: portrait)').addEventListener('change', () => {
    const next = pick(); if (next === cut) return;
    const t = video.currentTime; cut = next; load();
    video.addEventListener('loadedmetadata', () => { video.currentTime = t; video.play().catch(() => {}); }, { once: true });
  });

  const setSound = (on) => {
    video.muted = !on; sound.textContent = on ? 'Sound off' : 'Sound on';
    sound.classList.toggle('on', on);
    if (on) video.play().catch(() => {});
  };
  let done = false;
  const end = () => {
    if (done) return; done = true;
    box.classList.add('out');
    removeEventListener('keydown', keys, true);
    setTimeout(() => { video.pause(); video.removeAttribute('src'); video.load(); box.remove(); }, 700);
  };
  const keys = (e) => {
    // the trailer owns the keyboard while it plays, so Enter/Space don't start the drive underneath it
    e.stopImmediatePropagation(); e.preventDefault();
    if (['Escape', 'Enter', 'Space'].includes(e.code)) end();
    if (e.code === 'KeyM') setSound(video.muted);
  };
  addEventListener('keydown', keys, true);
  sound.addEventListener('click', (e) => { e.stopPropagation(); setSound(video.muted); });
  skip.addEventListener('click', (e) => { e.stopPropagation(); end(); });
  // first tap anywhere turns the sound on (browsers only allow muted autoplay)
  box.addEventListener('click', () => { if (video.muted) setSound(true); });
  video.addEventListener('ended', end);
  video.addEventListener('error', end);
}
