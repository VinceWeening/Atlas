// De schuifbalk van de pagina op de pc. De gewone neemt een lichte strook langs de rand in, waar de lucht niet onder
// doorloopt. Deze zweeft eroverheen: zichtbaar tijdens het scrollen en met de muis bij de rand, en te verslepen.
const RAND = 18;
const MIN = 44;
const BOVEN = 84; // onder de kop, zodat hij niet over de vensterknoppen van de Windows-app heen ligt
const ONDER = 6;

if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
  const pagina = document.documentElement;
  pagina.classList.add('eigen-schuifbalk');
  const balk = document.createElement('div');
  balk.className = 'g-schuifbalk';
  balk.setAttribute('aria-hidden', 'true');
  document.body.append(balk);
  let rust: ReturnType<typeof setTimeout> | undefined;
  let sleep: { y: number; top: number } | null = null;

  const maten = () => {
    const ruimte = pagina.scrollHeight - innerHeight;
    const spoor = innerHeight - BOVEN - ONDER;
    const hoogte = Math.max(MIN, (spoor * innerHeight) / pagina.scrollHeight);
    return { ruimte, hoogte, baan: spoor - hoogte };
  };
  const teken = () => {
    const { ruimte, hoogte, baan } = maten();
    balk.hidden = ruimte < 2;
    balk.style.height = `${hoogte}px`;
    balk.style.transform = `translateY(${BOVEN + (ruimte > 0 ? (scrollY / ruimte) * baan : 0)}px)`;
  };
  const toon = () => {
    teken();
    balk.classList.add('zichtbaar');
    clearTimeout(rust);
    rust = setTimeout(() => { if (!sleep && !balk.matches(':hover')) balk.classList.remove('zichtbaar'); }, 900);
  };
  addEventListener('scroll', toon, { passive: true });
  addEventListener('resize', teken);
  addEventListener('pointermove', (e) => { if (e.clientX > innerWidth - RAND) toon(); }, { passive: true });
  balk.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    sleep = { y: e.clientY, top: scrollY };
    balk.setPointerCapture(e.pointerId);
    balk.classList.add('sleept');
  });
  balk.addEventListener('pointermove', (e) => {
    if (!sleep) return;
    const { ruimte, baan } = maten();
    scrollTo({ top: sleep.top + ((e.clientY - sleep.y) / baan) * ruimte, behavior: 'instant' });
  });
  const los = () => { sleep = null; balk.classList.remove('sleept'); toon(); };
  balk.addEventListener('pointerup', los);
  balk.addEventListener('pointercancel', los);
}

export {};
