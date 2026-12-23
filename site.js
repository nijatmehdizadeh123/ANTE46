// Thicuon : menu mobile et confirmation d'âge. Aucun outil de mesure ni de publicité.
{
  document.documentElement.classList.add('js');
  const menu = document.querySelector('.menu'), nav = document.querySelector('nav.main');
  menu?.addEventListener('click', () => menu.setAttribute('aria-expanded', nav.classList.toggle('open')));

  const gate = document.querySelector('.gate'), KEY = 'thicuon-18', DAYS = 180;
  let ok = false;
  try { ok = Date.now() - Number(localStorage.getItem(KEY) || 0) < DAYS * 864e5; } catch {}
  if (gate) {
    gate.hidden = ok;
    gate.querySelector('button').addEventListener('click', () => {
      gate.hidden = true;
      try { localStorage.setItem(KEY, Date.now()); } catch {}
    });
  }
  const reset = document.querySelector('#reset-age');
  reset?.addEventListener('click', () => {
    try { localStorage.removeItem(KEY); } catch {}
    if (gate) gate.hidden = false;
    document.querySelector('#reset-msg').textContent = 'Votre choix a été effacé de ce navigateur.';
  });
}
