// Keep the film out of the boot downloads and the Free Roam / Story choice.
const dialog = document.getElementById('filmPlayer');
const film = dialog.querySelector('video');
const fallback = dialog.querySelector('p');
const watch = document.getElementById('watchFilm');

watch.addEventListener('click', () => {
  fallback.hidden = true;
  dialog.showModal();
  film.src = fallback.querySelector('a').href;
  // Start in the user gesture so mobile browsers allow the soundtrack.
  film.play().catch(error => {
    if (dialog.open && error.name === 'NotSupportedError') fallback.hidden = false;
  });
});

film.addEventListener('error', () => {
  if (dialog.open && film.hasAttribute('src')) fallback.hidden = false;
});
film.addEventListener('ended', () => dialog.close());
document.getElementById('closeFilm').addEventListener('click', () => dialog.close());
// Keep player shortcuts in the native controls, away from game input.
dialog.addEventListener('keydown', event => event.stopPropagation());
dialog.addEventListener('close', () => {
  film.pause();
  film.removeAttribute('src');
  film.load();
  watch.focus();
});
