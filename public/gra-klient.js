import { N, FLOTY, pola, moznaPostawic, naPlanszy, losowyUklad, nazwaPola } from './flota.js';
import { statek, samStatek, krzyzyk, kropka, woda, kolko, ramka } from './rysunki.js';

const $ = (id) => document.getElementById(id);
const EMOTKI = ['❤️', '😂', '😱', '😭', '😈', '💥'];
const PUSTE = 0, PUDLO = 1, PEWNE = 4; // reszta to trafienia, patrz gra.js

// ---------- pamięć przeglądarki (w Discordzie i trybie prywatnym może jej nie być) ----------
const lokalna = () => localStorage;
const sesja = () => sessionStorage;
const czytaj = (s, k) => { try { return s()[k] || ''; } catch { return ''; } };
const zapisz = (s, k, v) => { try { s()[k] = v; } catch { /* gramy bez zapisu */ } };

// Odróżnia dwie karty przeglądarki na jednym komputerze.
let idKarty = czytaj(sesja, 'karta');
if (!idKarty) {
  idKarty = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16)).join('');
  zapisz(sesja, 'karta', idKarty);
}

// ---------- stan ----------
let ws = null;
let stan = null;          // ostatni stan z serwera
let pokoj = '';           // kod pokoju, w którym jestem albo do którego wchodzę
let token = '';
let wPokoju = false;
let proby = 0;
let zegarPonow = 0;
let discord = false;
let dzwiek = czytaj(lokalna, 'dzwiek') !== 'nie';
let namierzone = null;    // pole wybrane palcem, czeka na potwierdzenie

const osoba = (id) => stan.osoby.find((o) => o.id === id);
const jestemHostem = () => stan.host === stan.ja;
const odmiana = (n, a, b, c) => (n === 1 ? a
  : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? b : c);
const waski = matchMedia('(max-width: 819px)');

function el(tag, wl = {}, ...dzieci) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(wl)) {
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v; // tylko nasze SVG, nigdy tekst od graczy
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  e.append(...dzieci.filter((d) => d !== null && d !== undefined && d !== false && d !== ''));
  return e;
}
function tost(tekst) {
  const t = el('div', {}, tekst);
  $('tosty').append(t);
  setTimeout(() => t.remove(), 2600);
}

// ---------- dźwięk ----------
let audio = null;
function graAudio(f) {
  if (!dzwiek) return;
  try {
    audio ||= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    f(audio, audio.currentTime);
  } catch { /* brak dźwięku nie psuje gry */ }
}
const nuta = (hz, za = 0, dl = 0.15, glos = 0.12) => graAudio((a, t) => {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = 'triangle';
  o.frequency.value = hz;
  g.gain.setValueAtTime(glos, t + za);
  g.gain.exponentialRampToValueAtTime(0.0001, t + za + dl);
  o.connect(g).connect(a.destination);
  o.start(t + za);
  o.stop(t + za + dl);
});
/** Szum przez filtr, który opada: krótki i jasny to plusk, długi i niski to wybuch. */
const szum = (od, doHz, dl, glos) => graAudio((a, t) => {
  const bufor = a.createBuffer(1, a.sampleRate * dl, a.sampleRate);
  const d = bufor.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const s = a.createBufferSource();
  const f = a.createBiquadFilter();
  const g = a.createGain();
  s.buffer = bufor;
  f.type = 'lowpass';
  f.frequency.setValueAtTime(od, t);
  f.frequency.exponentialRampToValueAtTime(doHz, t + dl);
  g.gain.value = glos;
  s.connect(f).connect(g).connect(a.destination);
  s.start(t);
});
const graj = {
  pudlo: () => szum(1800, 300, 0.35, 0.25),
  trafiony: () => szum(900, 60, 0.6, 0.6),
  zatopiony: () => { szum(1200, 40, 1.1, 0.8); nuta(98, 0.1, 0.7, 0.16); nuta(73, 0.35, 0.9, 0.16); },
  tura: () => { nuta(523); nuta(784, 0.11, 0.2); },
  gotowy: () => nuta(440, 0, 0.12),
  koniec: () => [392, 523, 659, 784].forEach((h, i) => nuta(h, i * 0.14, 0.35)),
};

// ---------- połączenie ----------
const wyslij = (t, dane = {}) => { if (ws?.readyState === 1) ws.send(JSON.stringify({ t, ...dane })); };

function polacz(naOtwarcie, sciezka = 'ws') {
  clearTimeout(zegarPonow);
  if (ws) { ws.onclose = null; ws.onmessage = null; ws.close(); }
  const s = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/${sciezka}`);
  ws = s;
  let otwarte = false;
  $('lacze').textContent = 'Łączę z serwerem…';
  $('lacze').hidden = false;
  s.onopen = () => { otwarte = true; proby = 0; $('lacze').hidden = true; naOtwarcie(); };
  s.onmessage = (e) => odbierz(JSON.parse(e.data));
  s.onclose = (e) => {
    $('lacze').hidden = false;
    if (e.code === 4000) { $('lacze').textContent = 'Gra jest otwarta w innym oknie.'; return; }
    // Część klientów Discorda przepuszcza ruch tylko pod /.proxy.
    if (!otwarte && discord && sciezka === 'ws') { polacz(naOtwarcie, '.proxy/ws'); return; }
    proby++;
    zegarPonow = setTimeout(() => polacz(wPokoju ? wejdz : naOtwarcie, sciezka), Math.min(8000, 500 * 2 ** proby));
  };
}
setInterval(() => wyslij('ping'), 25000); // przy okazji darmowy hosting nie usypia serwera w trakcie gry

const kluczTokenu = (kod) => `token:${kod}`;
function wejdz() {
  token ||= czytaj(sesja, kluczTokenu(pokoj)) || czytaj(lokalna, kluczTokenu(pokoj));
  wyslij('dolacz', { pokoj, token, karta: idKarty, imie: $('imie').value.trim() });
}
function stworz() {
  token = '';
  wyslij('dolacz', { nowy: true, karta: idKarty, imie: $('imie').value.trim() });
}

function doStartu(komunikat) {
  const zDiscorda = pokoj;
  wPokoju = false; stan = null; token = ''; pokoj = discord ? zDiscorda : '';
  clearTimeout(zegarPonow);
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
  $('lacze').hidden = true;
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  if (!discord) history.replaceState(null, '', location.pathname);
  document.title = 'Statki';
  ekranStartu();
  if (komunikat) tost(komunikat);
}

function odbierz(m) {
  switch (m.t) {
    case 'witaj':
      pokoj = m.kod; token = m.token; wPokoju = true;
      zapisz(sesja, kluczTokenu(pokoj), token);
      zapisz(lokalna, kluczTokenu(pokoj), token);
      if (!discord) history.replaceState(null, '', `?pokoj=${pokoj}`);
      break;
    case 'stan': przyjmijStan(m); break;
    case 'blad': tost(m.m); break;
    case 'emotka': pokazEmotke(m); break;
    case 'brakPokoju': doStartu(`Pokoju ${m.kod} już nie ma. Stwórz nowy.`); break;
    case 'wyrzucony': doStartu('Host usunął Cię z pokoju.'); break;
  }
}

// ---------- ekrany ----------
function pokazEkran(id) {
  for (const e of ['start', 'poczekalnia', 'bitwa']) $(e).hidden = e !== id;
  if (id !== 'bitwa') { $('celownik').hidden = true; wymiary(); }
}

function ekranStartu() {
  pokazEkran('start');
  $('imie').value ||= czytaj(lokalna, 'imie');
  const zaproszenie = !!pokoj;
  $('btnStart').textContent = zaproszenie ? 'Dołącz do gry' : 'Stwórz pokój';
  $('startLid').textContent = discord ? 'Zagrasz z osobą, która otworzy tę aktywność.'
    : zaproszenie ? `Zaproszenie do pokoju ${pokoj}. Wpisz imię i ustaw flotę.`
      : 'Stwórz pokój, wyślij link i zatopcie się nawzajem.';
  $('formKod').hidden = zaproszenie;
  $('btnWlasny').hidden = !zaproszenie || discord;
}

function rysujPoczekalnie() {
  pokazEkran('poczekalnia');
  const host = jestemHostem();
  $('zapro').hidden = discord;
  $('pKod').textContent = stan.kod;
  $('pLink').value = `${location.origin}/?pokoj=${stan.kod}`;
  $('uwagaLokalna').hidden = !/^(localhost|127\.|\[::1\])/.test(location.hostname);
  $('listaOsob').replaceChildren(...stan.osoby.map((o) => {
    const opis = [o.id === stan.ja && 'Ty', o.id === stan.host && 'host', o.widz && 'tylko patrzy',
      !o.jest && 'rozłączono', o.wygrane && `${o.wygrane} ${odmiana(o.wygrane, 'wygrana', 'wygrane', 'wygranych')}`]
      .filter(Boolean).join(', ');
    return el('li', { class: o.jest ? '' : 'nieobecny' }, el('span', { class: 'kto' }, o.name), opis && el('small', {}, opis),
      host && o.id !== stan.ja && el('button', {
        class: 'btn cichy', 'aria-label': `Usuń: ${o.name}`, onclick: () => wyslij('wyrzuc', { id: o.id }),
      }, 'Usuń'));
  }));
  const zajete = stan.osoby.filter((o) => !o.widz).length;
  const grajacy = stan.osoby.filter((o) => !o.widz && o.jest).length;
  const widz = osoba(stan.ja).widz;
  $('btnWidz').textContent = widz ? 'Chcę grać' : 'Tylko popatrzę';
  $('btnWidz').disabled = widz && zajete >= stan.maxGraczy;
  $('btnBot').hidden = !host;
  $('btnBot').disabled = zajete >= stan.maxGraczy;
  document.querySelectorAll('.seg').forEach((s) => s.querySelectorAll('button').forEach((b) => {
    b.setAttribute('aria-pressed', String(String(stan.opcje[s.dataset.opcja]) === b.dataset.v));
    b.disabled = !host;
  }));
  $('btnGraj').hidden = !host;
  $('btnGraj').disabled = grajacy < 2;
  $('czekaj').textContent = host
    ? (grajacy < 2 ? 'Czekamy na drugą osobę. Możesz też dodać bota.' : '')
    : `Bitwę zaczyna ${osoba(stan.host)?.name || 'host'}.`;
}

// ---------- plansza ----------
class Plansza {
  constructor() {
    this.el = el('div', { class: 'plansza', role: 'group' });
    this.osie = { k: [], w: [] };
    this.pola = [];
    this.el.append(el('span'));
    for (const l of 'ABCDEFGHIJ') this.osie.k.push(this.el.appendChild(el('span', { class: 'os', 'aria-hidden': 'true' }, l)));
    for (let r = 0; r < N; r++) {
      this.osie.w.push(this.el.appendChild(el('span', { class: 'os', 'aria-hidden': 'true' }, String(r + 1))));
      for (let c = 0; c < N; c++) {
        const b = el('button', { class: 'pole', type: 'button', tabindex: this.pola.length ? '-1' : '0', 'data-p': String(this.pola.length) });
        this.pola.push(this.el.appendChild(b));
      }
    }
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('viewBox', '0 0 100 100');
    this.svg.setAttribute('aria-hidden', 'true');
    this.el.append(this.svg);
    this.el.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') this.wskaz(e.target.dataset.p); });
    this.el.addEventListener('pointerleave', () => this.wskaz());
    this.el.addEventListener('focusin', (e) => {
      this.pola.forEach((b) => { b.tabIndex = b === e.target ? 0 : -1; });
    });
    this.el.addEventListener('keydown', (e) => {
      const p = Number(e.target.dataset.p);
      const d = { ArrowLeft: p % N ? -1 : 0, ArrowRight: p % N < N - 1 ? 1 : 0, ArrowUp: -N, ArrowDown: N }[e.key];
      if (d === undefined || Number.isNaN(p)) return;
      e.preventDefault();
      this.pola[p + d]?.focus();
      this.wskaz(p + d);
    });
  }

  /** Podświetla literę i numer wskazanego pola. */
  wskaz(p) {
    const ok = p !== undefined && this.pola[p];
    this.osie.k.forEach((e, i) => e.classList.toggle('wskazana', !!ok && i === p % N));
    this.osie.w.forEach((e, i) => e.classList.toggle('wskazana', !!ok && i === Math.floor(p / N)));
  }

  /** Pole pod punktem ekranu, także poza planszą (wtedy r i c wychodzą poza 0–9). */
  zPunktu(x, y) {
    const r = this.el.getBoundingClientRect();
    const k = r.width / 11;
    return { r: Math.floor((y - r.top) / k) - 1, c: Math.floor((x - r.left) / k) - 1 };
  }

  rysuj({ statki = [], strzaly = [], swieze = [], ostatni = null, opisStatkow = false }) {
    const moje = new Set(opisStatkow ? statki.flatMap(pola) : []);
    this.svg.innerHTML = ramka + statki.map((s) => statek(s, s)).join('')
      + strzaly.map((s, p) => (s === PUSTE ? '' : s === PUDLO ? kropka(p) : s === PEWNE ? woda(p) : krzyzyk(p, swieze.includes(p)))).join('')
      + (ostatni === null ? '' : kolko(ostatni));
    this.pola.forEach((b, p) => {
      const s = strzaly[p] || PUSTE;
      b.setAttribute('aria-label', `${nazwaPola(p)}${['', ', pudło', ', trafiony', ', zatopiony', ', woda'][s]}${moje.has(p) ? ', Twój statek' : ''}`);
      b.classList.toggle('wolne', s === PUSTE);
    });
  }
}
const lewa = new Plansza();
const prawa = new Plansza();
$('lewa').querySelector('.miejsce-planszy').append(lewa.el);
$('prawa').querySelector('.miejsce-planszy').append(prawa.el);

/** Bok kratki dobrany do ekranu, w pełnych pikselach, a tło strony przesunięte pod planszę. */
function wymiary() {
  const w = document.documentElement.clientWidth;
  const h = innerHeight;
  const styl = document.documentElement.style;
  const wBitwie = !$('bitwa').hidden;
  const c = !wBitwie ? 32
    : waski.matches ? Math.max(26, Math.min(44, Math.floor((w - 16) / 11), Math.floor((h - 250) / 11)))
      : Math.max(24, Math.min(48, Math.floor((w - 48) / 24), Math.floor((h - 270) / 11)));
  styl.setProperty('--c', `${c}px`);
  styl.setProperty('--m', `${Math.floor(c * 0.42)}px`);
  const kotwica = wBitwie ? (waski.matches && prawa.el.offsetWidth && !$('prawa').hidden ? prawa.el : lewa.el) : $('startPlansza').firstElementChild;
  const r = kotwica?.getBoundingClientRect();
  if (r?.width) {
    styl.setProperty('--sx', `${(r.left + scrollX) % c}px`);
    styl.setProperty('--sy', `${(r.top + scrollY) % c}px`);
  }
}
addEventListener('resize', () => { wymiary(); if (stan?.gra?.etap === 'ustawianie') rysujUstawianie(); });

// ---------- bitwa ----------
function przyjmijStan(m) {
  const przed = stan;
  stan = m;
  if (!m.gra) {
    flotaU = null;
    document.title = 'Statki';
    rysujPoczekalnie();
    return;
  }
  const g = m.gra;
  if (!przed?.gra || (przed.gra.etap === 'koniec' && g.etap !== 'koniec')) { flotaU = null; $('info').textContent = ''; }
  pokazEkran('bitwa');
  if (g.tura !== stan.ja) namierzone = null;
  opiszZdarzenia(m.zdarzenia);
  rysujBitwe(m.zdarzenia);
  const moja = g.tura === stan.ja;
  if (moja && przed?.gra?.tura !== stan.ja) setTimeout(graj.tura, m.zdarzenia.some((z) => z.t === 'strzal') ? 450 : 0);
  document.title = moja ? '● Twój strzał' : 'Statki';
}

function rysujBitwe(zdarzenia = []) {
  const g = stan.gra;
  const ja = g.gracze.find((x) => x.id === stan.ja);
  const imie = (x) => osoba(x.id)?.name || '?';
  // Gracz ma swoją planszę po lewej, a po prawej tę, do której strzela.
  const [a, b] = ja ? [ja, g.gracze.find((x) => x !== ja)] : g.gracze;
  $('wynik').textContent = [a, b].map((x) => `${imie(x)} ${osoba(x.id)?.wygrane || 0}`).join(' : ').replace(/^(.*) (\d+) : (.*) (\d+)$/, '$1  $2 : $4  $3');
  $('mPoczekalnia').hidden = !jestemHostem();

  const ustawiam = g.etap === 'ustawianie' && ja && !ja.gotowy;
  $('przybornik').hidden = !ustawiam;
  $('prawa').hidden = !!ustawiam;
  $('pole').classList.toggle('waskie', !ustawiam);
  $('lewa').classList.toggle('mala', !!ja && !ustawiam);
  $('emotki').hidden = !!ustawiam && waski.matches;
  // Na telefonie najpierw plansza rywala, bo do niej się strzela.
  $('lewa').style.order = ja && !ustawiam && waski.matches ? 2 : '';

  const h2 = $('tytul');
  const moja = g.tura === stan.ja;
  h2.classList.toggle('moja', moja);
  h2.textContent = g.etap === 'koniec'
    ? (g.zwyciezca === stan.ja ? 'Wygrywasz bitwę!' : `${imie(g.gracze.find((x) => x.id === g.zwyciezca))} wygrywa bitwę`)
    : g.etap === 'strzelanie' ? (moja ? 'Twój strzał' : `Strzela: ${imie(g.gracze.find((x) => x.id === g.tura))}`)
      : ustawiam ? 'Ustaw swoją flotę' : 'Flota gotowa';
  if (g.etap === 'ustawianie') {
    const czekamy = g.gracze.filter((x) => !x.gotowy && x.id !== stan.ja).map(imie);
    if (!ja) h2.textContent = 'Ustawianie flot';
    $('info').textContent = czekamy.length ? `${ustawiam ? 'Jeszcze ustawia' : 'Czekamy, statki ustawia'}: ${czekamy.join(', ')}` : 'Druga flota czeka już na Ciebie';
  }
  const rozlaczony = g.gracze.map((x) => osoba(x.id)).find((o) => o && !o.jest);
  if (rozlaczony) $('info').textContent = `${rozlaczony.name}: brak połączenia, czekamy na powrót`;
  $('koniecAkcje').hidden = !(jestemHostem() && g.etap === 'koniec') && !(ja?.gotowy && g.etap === 'ustawianie');
  $('btnDoPokoju').hidden = g.etap !== 'koniec';
  $('btnNastepna').hidden = false;
  $('btnNastepna').textContent = g.etap === 'koniec' ? 'Następna bitwa' : 'Popraw ustawienie';
  $('btnNastepna').classList.toggle('glowny', g.etap === 'koniec');
  if (g.etap === 'koniec' && !jestemHostem()) $('info').textContent = `Następną bitwę zaczyna ${osoba(stan.host)?.name || 'host'}`;

  if (ustawiam) { flotaU ||= g.flota.map((dl) => ({ dl, r: null, c: null, pion: false })); wymiary(); rysujUstawianie(); return; }

  for (const [strona, plansza, x] of [[$('lewa'), lewa, a], [$('prawa'), prawa, b]]) {
    strona.dataset.miejsce = x.id;
    strona.querySelector('h3').textContent = x === ja ? 'Moje statki' : `Wody: ${imie(x)}`;
    strona.classList.toggle('cel', g.etap === 'strzelanie' && g.tura !== x.id);
    const cel = g.etap === 'strzelanie' && moja && x !== ja;
    plansza.el.classList.remove('ustawiana');
    plansza.el.classList.toggle('strzelnica', !!cel);
    plansza.el.setAttribute('aria-label', strona.querySelector('h3').textContent);
    plansza.rysuj({
      statki: x.statki, strzaly: x.strzaly, opisStatkow: x === ja,
      swieze: zdarzenia.filter((z) => z.t === 'strzal' && z.cel === x.id).map((z) => z.pole),
      ostatni: g.ostatni?.cel === x.id && g.etap !== 'koniec' ? g.ostatni.pole : null,
    });
    plansza.pola.forEach((k, p) => k.classList.toggle('namierzone', !!cel && p === namierzone));
    // Lista floty: zatopione skreślone
    const zat = x.statki.filter((s) => s.zatopiony).map((s) => s.dl);
    strona.querySelector('.flota').replaceChildren(...g.flota.map((dl) => {
      const i = zat.indexOf(dl);
      if (i >= 0) zat.splice(i, 1);
      const e = el('span', { class: i >= 0 ? 'zat' : '', role: 'img', 'aria-label': `Statek ${dl}${i >= 0 ? ', zatopiony' : ''}`, html: samStatek(dl, { zatopiony: i >= 0 }) });
      if (i >= 0) e.firstElementChild.insertAdjacentHTML('beforeend', `<path d="M0 8 L${dl * 10} 2" stroke="#cc2439" stroke-width="1.6" stroke-linecap="round"/>`);
      return e;
    }));
  }
  celownik();
  wymiary();
}

function celownik() {
  $('celownik').hidden = namierzone === null;
  if (namierzone !== null) $('btnStrzal').textContent = `Strzał w ${nazwaPola(namierzone)}`;
}
function strzel(p) {
  namierzone = null;
  celownik();
  wyslij('strzel', { pole: p });
}
let palec = false;
prawa.el.addEventListener('pointerdown', (e) => { palec = e.pointerType === 'touch'; });
prawa.el.addEventListener('keydown', () => { palec = false; });
prawa.el.addEventListener('click', (e) => {
  const p = Number(e.target.dataset.p);
  const g = stan?.gra;
  if (Number.isNaN(p) || g?.etap !== 'strzelanie' || g.tura !== stan.ja) return;
  if (!e.target.classList.contains('wolne')) return;
  // Na telefonie łatwo trafić obok, więc pierwszy dotyk tylko namierza.
  if (palec && namierzone !== p) {
    namierzone = p;
    prawa.pola.forEach((k, i) => k.classList.toggle('namierzone', i === p));
    prawa.wskaz(p);
    celownik();
    return;
  }
  prawa.wskaz();
  strzel(p);
});
$('btnStrzal').onclick = () => { prawa.wskaz(); if (namierzone !== null) strzel(namierzone); };

function opiszZdarzenia(zdarzenia) {
  for (const z of zdarzenia) {
    if (z.t === 'gotowy' && z.id !== stan.ja) graj.gotowy();
    if (z.t === 'start') $('info').textContent = `Zaczyna ${z.id === stan.ja ? 'Twoja flota' : osoba(z.id)?.name}`;
    if (z.t === 'strzal') {
      graj[z.wynik]();
      const slowo = { pudlo: 'pudło', trafiony: 'trafiony!', zatopiony: 'trafiony, zatopiony!' }[z.wynik];
      $('info').textContent = `${z.id === stan.ja ? '' : `${osoba(z.id)?.name}, `}${nazwaPola(z.pole)}: ${slowo}`;
    }
    if (z.t === 'koniec') setTimeout(graj.koniec, 700);
  }
}

// ---------- ustawianie floty ----------
let flotaU = null;        // [{ dl, r, c, pion }], r === null znaczy: jeszcze na tacce
let wybrany = null;       // indeks statku z tacki
let pionowo = false;      // jak stanie następny statek z tacki
let duch = null;          // podgląd { dl, r, c, pion }

const stoi = (s) => s.r !== null;
const inne = (i) => flotaU.filter((s, j) => j !== i && stoi(s));
const wolno = (s, i) => moznaPostawic(s, inne(i), stan.gra.opcje.stykanie);

function rysujUstawianie() {
  const naTacce = flotaU.map((s, i) => i).filter((i) => !stoi(flotaU[i]));
  if (!naTacce.includes(wybrany)) wybrany = naTacce[0] ?? null;
  $('lewa').querySelector('h3').textContent = 'Moje statki';
  $('lewa').classList.remove('cel');
  $('lewa').querySelector('.flota').replaceChildren();
  lewa.el.classList.add('ustawiana');
  lewa.el.classList.remove('strzelnica');
  lewa.el.setAttribute('aria-label', 'Moja plansza');
  lewa.rysuj({ statki: flotaU.filter((s, i) => stoi(s) && i !== chwyt?.i), opisStatkow: true });
  if (duch) lewa.svg.innerHTML += statek(duch, { duch: true, zly: !duch.ok });
  $('tacka').replaceChildren(...naTacce.filter((i) => i !== chwyt?.i || !chwyt.ruszony).map((i) => {
    const dl = flotaU[i].dl;
    return el('button', {
      class: i === wybrany ? 'wybrany' : '', type: 'button', 'aria-pressed': String(i === wybrany),
      'aria-label': `Statek o długości ${dl}`, html: samStatek(dl),
      onpointerdown: (e) => chwyc(e, i, 0),
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); wybrany = i; rysujUstawianie(); } },
    });
  }));
  $('podpowiedz').textContent = naTacce.length
    ? `Przeciągnij statek na planszę albo dotknij pola. Stanie ${pionowo ? 'pionowo' : 'poziomo'}.`
    : 'Dotknij statku, żeby go obrócić. Przeciągnij, żeby przesunąć.';
  $('tacka').hidden = !naTacce.length;
  $('przybornik').querySelector('h3').textContent = naTacce.length ? 'Statki do ustawienia' : 'Flota ustawiona';
  $('btnObroc').disabled = !naTacce.length;
  $('btnWyczysc').disabled = !flotaU.some(stoi);
  $('btnGotowe').disabled = !!naTacce.length;
}

let chwyt = null; // { i, seg, x, y, ruszony, wzor, lot }
function chwyc(e, i, seg) {
  if (e.button) return;
  e.preventDefault();
  const s = flotaU[i];
  chwyt = { i, seg, x: e.clientX, y: e.clientY, ruszony: false, wzor: { ...s, pion: stoi(s) ? s.pion : pionowo && s.dl > 1 }, id: e.pointerId };
  addEventListener('pointermove', ciagnij);
  addEventListener('pointerup', pusc);
  addEventListener('pointercancel', zaniechaj);
}
function ciagnij(e) {
  if (!chwyt || e.pointerId !== chwyt.id) return;
  const { wzor } = chwyt;
  if (!chwyt.ruszony) {
    if (Math.hypot(e.clientX - chwyt.x, e.clientY - chwyt.y) < 7) return;
    chwyt.ruszony = true;
    const k = lewa.el.getBoundingClientRect().width / 11;
    if (!stoi(wzor)) chwyt.seg = Math.floor((wzor.dl - 1) / 2);
    const [w, h] = wzor.pion ? [1, wzor.dl] : [wzor.dl, 1];
    chwyt.lot = el('div', { class: 'wlocie', html: `<svg width="${w * k}" height="${h * k}" viewBox="0 0 ${w * 10} ${h * 10}">${statek({ dl: wzor.dl, pion: wzor.pion })}</svg>` });
    document.body.append(chwyt.lot);
  }
  const k = lewa.el.getBoundingClientRect().width / 11;
  const os = (chwyt.seg + 0.5) * k;
  chwyt.lot.style.transform = `translate(${e.clientX - (wzor.pion ? k / 2 : os)}px,${e.clientY - (wzor.pion ? os : k / 2)}px)`;
  const p = lewa.zPunktu(e.clientX, e.clientY);
  const s = { dl: wzor.dl, pion: wzor.pion, r: p.r - (wzor.pion ? chwyt.seg : 0), c: p.c - (wzor.pion ? 0 : chwyt.seg) };
  const blisko = p.r >= 0 && p.r < N && p.c >= 0 && p.c < N;
  if (blisko) {
    // Przy krawędzi statek dosuwa się do planszy zamiast wystawać.
    s.r = Math.max(0, Math.min(s.r, N - (s.pion ? s.dl : 1)));
    s.c = Math.max(0, Math.min(s.c, N - (s.pion ? 1 : s.dl)));
  }
  duch = blisko ? { ...s, ok: wolno(s, chwyt.i) } : null;
  chwyt.lot.style.visibility = duch ? 'hidden' : '';
  rysujUstawianie();
}
function pusc(e) {
  if (!chwyt || e.pointerId !== chwyt.id) return;
  const { i, ruszony } = chwyt;
  const s = flotaU[i];
  if (!ruszony) {
    if (stoi(s)) obroc(i); else wybrany = i;
  } else if (duch?.ok) {
    Object.assign(s, { r: duch.r, c: duch.c, pion: duch.pion });
    graj.gotowy();
  } else if (!duch) Object.assign(s, { r: null, c: null }); // wyrzucony poza planszę wraca na tackę
  zaniechaj();
}
function zaniechaj() {
  chwyt?.lot?.remove();
  chwyt = null;
  duch = null;
  removeEventListener('pointermove', ciagnij);
  removeEventListener('pointerup', pusc);
  removeEventListener('pointercancel', zaniechaj);
  if (stan?.gra?.etap === 'ustawianie' && flotaU) rysujUstawianie();
}
/** Obraca w miejscu, a jeśli się nie mieści, szuka najbliższego przesunięcia. */
function obroc(i) {
  const s = flotaU[i];
  if (s.dl === 1) return;
  for (let d = 0; d < s.dl; d++) {
    const n = { ...s, pion: !s.pion };
    if (n.pion) { n.r -= d; n.c += d; } else { n.c -= d; n.r += d; }
    for (const x of [n, { ...n, r: s.pion ? s.r : n.r, c: s.pion ? n.c : s.c }]) {
      if (naPlanszy(x) && wolno(x, i)) { flotaU[i] = x; return; }
    }
  }
  tost('Tu nie ma miejsca na obrót');
}
function postaw(p) {
  if (wybrany === null) return;
  const { dl } = flotaU[wybrany];
  const pion = pionowo && dl > 1;
  const s = { dl, pion, r: Math.min(Math.floor(p / N), N - (pion ? dl : 1)), c: Math.min(p % N, N - (pion ? 1 : dl)) };
  if (!wolno(s, wybrany)) {
    tost(stan.gra.opcje.stykanie ? 'To miejsce jest zajęte' : 'Statki nie mogą się stykać');
    return;
  }
  flotaU[wybrany] = s;
  graj.gotowy();
}
const statekNa = (p) => flotaU.findIndex((s) => stoi(s) && pola(s).includes(p));
const ustawiam = () => stan?.gra?.etap === 'ustawianie' && !$('przybornik').hidden;
lewa.el.addEventListener('pointerdown', (e) => {
  const p = Number(e.target.dataset.p);
  if (!ustawiam() || Number.isNaN(p) || e.button) return;
  const i = statekNa(p);
  if (i >= 0) chwyc(e, i, pola(flotaU[i]).indexOf(p));
});
lewa.el.addEventListener('click', (e) => {
  const p = Number(e.target.dataset.p);
  if (!ustawiam() || Number.isNaN(p)) return;
  const i = statekNa(p);
  if (i < 0) postaw(p);
  else if (e.detail === 0) obroc(i); // klawiatura; mysz i palec obsługuje pusc()
  duch = null;
  rysujUstawianie();
});
lewa.el.addEventListener('pointermove', (e) => {
  if (!ustawiam() || chwyt || e.pointerType !== 'mouse' || wybrany === null) return;
  const p = Number(e.target.dataset.p);
  let nowy = null;
  if (!Number.isNaN(p) && statekNa(p) < 0) {
    const { dl } = flotaU[wybrany];
    const pion = pionowo && dl > 1;
    nowy = { dl, pion, r: Math.min(Math.floor(p / N), N - (pion ? dl : 1)), c: Math.min(p % N, N - (pion ? 1 : dl)) };
    nowy.ok = wolno(nowy, wybrany);
  }
  if (JSON.stringify(nowy) === JSON.stringify(duch)) return;
  duch = nowy;
  rysujUstawianie();
});
lewa.el.addEventListener('pointerleave', () => { if (ustawiam() && !chwyt && duch) { duch = null; rysujUstawianie(); } });
const przelacz = () => { pionowo = !pionowo; duch = null; rysujUstawianie(); };
$('btnObroc').onclick = przelacz;
addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && ustawiam() && !chwyt) przelacz(); });
$('btnLosuj').onclick = () => { flotaU = losowyUklad(stan.gra.flota, stan.gra.opcje.stykanie); rysujUstawianie(); };
$('btnWyczysc').onclick = () => { flotaU.forEach((s) => Object.assign(s, { r: null, c: null, pion: false })); rysujUstawianie(); };
$('btnGotowe').onclick = () => wyslij('ustaw', { statki: flotaU });

function pokazEmotke({ id, e }) {
  if (!stan) return;
  const zrodlo = (id !== stan.ja && document.querySelector(`[data-miejsce="${id}"]`)) || $('emotki');
  const r = zrodlo.getBoundingClientRect();
  if (!r.width) return;
  const x = r.x + r.width / 2 - 26;
  const y = r.y + r.height / 2 - 26;
  const cel = -150;
  const b = el('div', { class: 'emotka' }, e);
  $('lot').append(b);
  b.animate([
    { transform: `translate(${x}px,${y}px) scale(.4)`, opacity: 0 },
    { transform: `translate(${x}px,${y + cel * 0.5}px) scale(1.15)`, opacity: 1, offset: 0.25 },
    { transform: `translate(${x}px,${y + cel}px) scale(1)`, opacity: 1, offset: 0.75 },
    { transform: `translate(${x}px,${y + cel * 1.1}px) scale(1)`, opacity: 0 },
  ], { duration: 1900, easing: 'ease-out', fill: 'both' }).onfinish = () => b.remove();
}

// ---------- przyciski ----------
function zatwierdzImie() {
  const v = $('imie').value.trim();
  if (!v) { $('imie').focus(); tost('Najpierw wpisz imię.'); return false; }
  zapisz(lokalna, 'imie', v);
  return true;
}
$('formStart').onsubmit = (e) => { e.preventDefault(); if (zatwierdzImie()) polacz(pokoj ? wejdz : stworz); };
$('formKod').onsubmit = (e) => {
  e.preventDefault();
  const kod = $('kod').value.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(kod)) { tost('Kod pokoju to cztery litery.'); return; }
  if (!zatwierdzImie()) return;
  pokoj = kod;
  token = '';
  polacz(wejdz);
};
$('btnWlasny').onclick = () => { pokoj = ''; ekranStartu(); };
$('btnKopiuj').onclick = async () => {
  try { await navigator.clipboard.writeText($('pLink').value); } catch {
    $('pLink').select();
    if (!document.execCommand('copy')) { tost('Zaznaczone. Skopiuj ręcznie.'); return; }
  }
  tost('Link skopiowany');
};
$('btnWidz').onclick = () => wyslij('widz', { v: !osoba(stan.ja).widz });
$('btnBot').onclick = () => wyslij('bot');
$('btnGraj').onclick = () => wyslij('start');
$('btnNastepna').onclick = () => wyslij(stan.gra.etap === 'koniec' ? 'start' : 'popraw');
const przerwij = () => { zamknijMenu(); wyslij('poczekalnia'); };
$('btnDoPokoju').onclick = przerwij;
$('mPoczekalnia').onclick = przerwij;
const wyjdz = () => { zamknijMenu(); wyslij('wyjdz'); flotaU = null; doStartu(); };
$('btnWyjdz').onclick = wyjdz;
$('mWyjdz').onclick = wyjdz;
document.querySelectorAll('.seg button').forEach((b) => {
  b.onclick = () => {
    const klucz = b.closest('.seg').dataset.opcja;
    const { v } = b.dataset;
    wyslij('opcje', { opcje: { [klucz]: klucz === 'flota' ? v : v === 'true' } });
  };
});
function zamknijMenu() { $('menu').hidden = true; $('btnMenu').setAttribute('aria-expanded', 'false'); }
$('btnMenu').onclick = () => {
  $('menu').hidden = !$('menu').hidden;
  $('btnMenu').setAttribute('aria-expanded', String(!$('menu').hidden));
};
document.addEventListener('click', (e) => { if (!e.target.closest('#menu, #btnMenu')) zamknijMenu(); });
function napisDzwiek() {
  $('btnDzwiek').textContent = `Dźwięk: ${dzwiek ? 'tak' : 'nie'}`;
  $('btnDzwiek').setAttribute('aria-pressed', String(dzwiek));
}
$('btnDzwiek').onclick = () => { dzwiek = !dzwiek; zapisz(lokalna, 'dzwiek', dzwiek ? 'tak' : 'nie'); napisDzwiek(); graj.gotowy(); };
napisDzwiek();
function pokazZasady() {
  zamknijMenu();
  const o = stan?.gra?.opcje || stan.opcje;
  const ile = FLOTY[o.flota].join(', ');
  $('zasadyLista').replaceChildren(...[
    ['Cel', 'Zatop całą flotę, zanim druga osoba zatopi Twoją.'],
    ['Flota', `Każdy ustawia statki o długości ${ile}. ${o.stykanie ? 'Mogą się stykać, ale nie nachodzić.' : 'Nie mogą się stykać, nawet rogami.'}`],
    ['Strzał', 'Kropka to pudło, czerwony krzyżyk to trafienie.'],
    ['Kolejka', o.seria ? 'Po trafieniu strzelasz jeszcze raz. Po pudle strzela druga osoba.' : 'Strzelacie na zmianę, także po trafieniu.'],
    ['Zatopiony', o.stykanie ? 'Statek tonie, gdy trafisz wszystkie jego pola.' : 'Statek tonie, gdy trafisz wszystkie jego pola. Woda dookoła zaznaczy się sama.'],
    ['Następna bitwa', 'Zaczyna osoba, która przegrała poprzednią.'],
  ].flatMap(([t, d]) => [el('dt', {}, t), el('dd', {}, d)]));
  $('dZasady').showModal();
}
document.querySelectorAll('[data-zasady]').forEach((b) => { b.onclick = pokazZasady; });
document.querySelectorAll('[data-zamknij]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });
$('emotki').append(...EMOTKI.map((e) => el('button', { 'aria-label': `Wyślij ${e}`, onclick: () => wyslij('emotka', { e }) }, e)));

// Rysunek na stronie startowej: rozegrana do połowy plansza
{
  const p = new Plansza();
  const strzaly = new Array(N * N).fill(PUSTE);
  for (const i of [3, 17, 25, 48, 52, 66, 81, 94, 39]) strzaly[i] = PUDLO;
  for (const i of [31, 41, 51, 61, 75, 76]) strzaly[i] = 2;
  for (const i of [20, 21, 22, 30, 32, 40, 42, 50, 60, 62, 70, 71, 72]) strzaly[i] = PEWNE;
  strzaly[52] = PEWNE;
  p.rysuj({
    strzaly, ostatni: 76,
    statki: [{ dl: 4, r: 3, c: 1, pion: true, zatopiony: true }, { dl: 3, r: 7, c: 5 }, { dl: 3, r: 0, c: 5 }, { dl: 2, r: 3, c: 7, pion: true }, { dl: 1, r: 9, c: 2 }],
  });
  p.pola.forEach((b) => { b.tabIndex = -1; b.disabled = true; });
  p.el.style.setProperty('--k', 'var(--c)');
  $('startPlansza').append(p.el);
}

// ---------- start ----------
const adres = new URLSearchParams(location.search);
const clientId = document.querySelector('meta[name=discord-client-id]').content;
if (adres.has('frame_id') && /^\d+$/.test(clientId)) {
  // Uruchomione jako aktywność: wszyscy z tej samej aktywności trafiają do jednego pokoju.
  discord = true;
  $('lacze').hidden = false;
  const sdk = await import('./discord-sdk.js');
  pokoj = `D:${await sdk.polacz(clientId)}`;
  $('lacze').hidden = true;
  ekranStartu();
} else {
  pokoj = (adres.get('pokoj') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  ekranStartu();
  // Odświeżenie strony w trakcie gry wraca prosto do stołu.
  if (pokoj && $('imie').value && czytaj(sesja, kluczTokenu(pokoj))) polacz(wejdz);
}
