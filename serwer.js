/* Serwer: pliki strony po HTTP i pokoje gry po WebSocket. Cały stan żyje w pamięci. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Gra, ZlyRuch } from './gra.js';
import { FLOTY } from './public/flota.js';

const PORT = Number(process.env.PORT) || 3001; // 3000 zajmuje gra w karty
const PUBLIC = fileURLToPath(new URL('./public', import.meta.url));
const MAX_GRACZY = 2;
const MAX_POKOI = 500;
const PUSTY_POKOJ_MS = 30 * 60e3;   // tyle czeka pokój, z którego wszyscy wyszli
const NIEOBECNY_MS = 60e3;          // po tym czasie host traci rolę, a gość znika z poczekalni
const EMOTKI = ['❤️', '😂', '😱', '😭', '😈', '💥'];
const BOTY = ['Bot Gienek', 'Bot Halinka', 'Bot Zdzichu', 'Bot Bożena'];

// ---------- pliki ----------
const TYPY = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
};
const serwer = http.createServer((req, res) => {
  let sciezka;
  try { sciezka = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { sciezka = '/'; }
  if (sciezka === '/zdrowie') return res.end('ok');
  if (sciezka === '/') sciezka = '/index.html';
  const plik = path.join(PUBLIC, sciezka);
  if (!plik.startsWith(PUBLIC + path.sep)) { res.writeHead(404); return res.end(); }
  fs.readFile(plik, (blad, dane) => {
    if (blad) { res.writeHead(404); return res.end('Nie ma takiej strony'); }
    const ext = path.extname(plik);
    if (sciezka === '/index.html') {
      const id = (process.env.DISCORD_CLIENT_ID || '').replace(/\D/g, '');
      dane = dane.toString().replace('%DISCORD_CLIENT_ID%', id);
    }
    res.writeHead(200, {
      'Content-Type': TYPY[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.woff2' ? 'public, max-age=604800' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(dane);
  });
});

// ---------- pokoje ----------
const pokoje = new Map();
const losowe = (n) => crypto.randomBytes(n).toString('hex');

function nowyKod() {
  const znaki = 'ABCDEFGHJKLMNPRSTUWXYZ';
  for (;;) {
    const kod = Array.from({ length: 4 }, () => znaki[crypto.randomInt(znaki.length)]).join('');
    if (!pokoje.has(kod)) return kod;
  }
}

function nowyPokoj(kod) {
  if (pokoje.size >= MAX_POKOI) throw new ZlyRuch('Serwer jest pełny. Spróbuj później.');
  const p = {
    kod, host: null, osoby: [], gra: null, wyniki: {},
    opcje: { flota: 'polska', stykanie: false, seria: true },
    zaczyna: null, nr: 0, zegary: [], pustyOd: 0,
  };
  pokoje.set(kod, p);
  return p;
}

const miejsc = (p) => MAX_GRACZY - p.osoby.filter((x) => !x.widz).length;
const czysteImie = (s) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
function wolneImie(p, imie) {
  let kandydat = imie || 'Gracz';
  for (let i = 2; p.osoby.some((o) => o.name === kandydat); i++) kandydat = `${imie || 'Gracz'} ${i}`;
  return kandydat;
}

function widok(p, o) {
  const gra = p.gra;
  const w = {
    t: 'stan', kod: p.kod, ja: o.id, host: p.host, opcje: p.opcje, nr: p.nr,
    maxGraczy: MAX_GRACZY,
    osoby: p.osoby.map((x) => ({
      id: x.id, name: x.name, bot: !!x.bot, widz: x.widz, jest: !!(x.bot || x.ws), wygrane: p.wyniki[x.id] || 0,
    })),
    gra: null,
  };
  if (gra) {
    const koniec = gra.etap === 'koniec';
    w.gra = {
      etap: gra.etap, tura: gra.tura, zwyciezca: gra.zwyciezca, ostatni: gra.ostatni,
      flota: gra.flota, opcje: gra.opcje,
      gracze: gra.gracze.map((g) => ({
        id: g.id, gotowy: g.gotowy, strzaly: g.strzaly,
        // Cudze statki widać dopiero po zatopieniu albo po bitwie.
        statki: g.statki.filter((s) => s.zatopiony || koniec || g.id === o.id)
          .map(({ dl, r, c, pion, zatopiony }) => ({ dl, r, c, pion, zatopiony })),
      })),
    };
  }
  return w;
}

const wyslij = (ws, dane) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(dane)); };

function rozeslij(p, zdarzenia = []) {
  for (const o of p.osoby) if (o.ws) wyslij(o.ws, { ...widok(p, o), zdarzenia });
}

/** Po każdej zmianie: zapisz wynik, wyślij stan, zaplanuj ruchy automatyczne. */
function poRuchu(p) {
  const gra = p.gra;
  let zdarzenia = [];
  if (gra) {
    zdarzenia = gra.zdarzenia.splice(0);
    if (zdarzenia.some((z) => z.t === 'koniec')) {
      p.wyniki[gra.zwyciezca] = (p.wyniki[gra.zwyciezca] || 0) + 1;
      p.zaczyna = gra.rywal(gra.zwyciezca).id; // następną bitwę zaczyna przegrany
    }
  }
  p.nr++;
  rozeslij(p, zdarzenia);
  zaplanuj(p);
}

function zaplanuj(p) {
  p.zegary.forEach(clearTimeout);
  p.zegary = [];
  const gra = p.gra;
  if (!gra || gra.etap !== 'strzelanie') return;
  const g = gra.gracz(gra.tura);
  if (!g.bot) return;
  p.zegary.push(setTimeout(() => {
    if (p.gra !== gra || !pokoje.has(p.kod) || gra.tura !== g.id) return;
    gra.ruchBota(g.id);
    poRuchu(p);
  }, 1100 + Math.random() * 900));
}

function dolacz(ws, m) {
  let kod = String(m.pokoj || '');
  const zDiscorda = /^D:[\w-]{4,100}$/.test(kod);
  if (!zDiscorda) kod = kod.toUpperCase().replace(/[^A-Z]/g, '');
  let p = pokoje.get(kod);
  if (!p) {
    if (m.nowy) p = nowyPokoj(nowyKod());
    else if (zDiscorda) p = nowyPokoj(kod);
    else return wyslij(ws, { t: 'brakPokoju', kod });
  }
  const o = p.osoby.find((x) => x.token && x.token === m.token);
  if (o && o.ws && o.karta !== m.karta) {
    // Ten sam token w drugiej karcie. Jeśli stare połączenie żyje, to osobny gracz.
    const stare = o.ws;
    let zyje = false;
    stare.once('pong', () => { zyje = true; });
    stare.ping();
    setTimeout(() => {
      if (ws.readyState !== 1 || !pokoje.has(p.kod)) return;
      if (zyje) nowaOsoba(p, ws, m); else podlacz(p, o, ws, m);
    }, 1200);
    return;
  }
  if (o) podlacz(p, o, ws, m); else nowaOsoba(p, ws, m);
}

function nowaOsoba(p, ws, m) {
  if (p.osoby.length >= 24) return wyslij(ws, { t: 'blad', m: 'Ten pokój jest pełny.' });
  const o = { id: losowe(4), token: losowe(16), name: wolneImie(p, czysteImie(m.imie)), widz: false };
  if (miejsc(p) < 1) {
    // Człowiek ma pierwszeństwo przed botem, o ile bitwa jeszcze nie trwa.
    const bot = p.gra ? -1 : p.osoby.findIndex((x) => x.bot);
    if (bot >= 0) p.osoby.splice(bot, 1); else o.widz = true;
  }
  p.osoby.push(o);
  if (!p.host) p.host = o.id;
  podlacz(p, o, ws, m);
}

function podlacz(p, o, ws, m) {
  if (o.ws && o.ws !== ws) { o.ws.osoba = null; o.ws.close(4000, 'zastapione'); }
  o.ws = ws; o.karta = m.karta; o.brakOd = 0;
  ws.pokoj = p; ws.osoba = o;
  p.pustyOd = 0;
  wyslij(ws, { t: 'witaj', kod: p.kod, token: o.token });
  poRuchuBezZegarow(p);
}
// Dołączenie nie może resetować zegara bota.
function poRuchuBezZegarow(p) { p.nr++; rozeslij(p); }

function usunOsobe(p, id) {
  const i = p.osoby.findIndex((x) => x.id === id);
  if (i < 0) return;
  const [o] = p.osoby.splice(i, 1);
  if (o.ws) { o.ws.osoba = null; o.ws.pokoj = null; }
  if (p.gra && !p.gra.zwyciezca && p.gra.gracz(id)) {
    p.gra = null; // bez jednej osoby nie ma bitwy
  }
  if (p.host === id) nowyHost(p);
  if (!p.osoby.some((x) => !x.bot)) return zamknij(p);
  poRuchu(p);
}

function nowyHost(p) {
  const n = p.osoby.find((x) => x.ws) || p.osoby.find((x) => !x.bot);
  p.host = n ? n.id : null;
}
function zamknij(p) { p.zegary.forEach(clearTimeout); pokoje.delete(p.kod); }

function start(p) {
  p.osoby = p.osoby.filter((x) => x.bot || x.ws);
  const graja = p.osoby.filter((x) => !x.widz);
  if (graja.length < 2) throw new ZlyRuch('Potrzeba dwóch graczy. Możesz dodać bota.');
  p.gra = new Gra(graja, p.opcje, p.zaczyna);
  poRuchu(p);
}

const RUCHY = {
  ustaw: (g, id, m) => g.ustaw(id, m.statki),
  popraw: (g, id) => g.popraw(id),
  strzel: (g, id, m) => g.strzel(id, m.pole),
};

const HOST = {
  opcje(p, m) {
    const o = m.opcje || {};
    if (Object.hasOwn(FLOTY, String(o.flota))) p.opcje.flota = o.flota;
    for (const k of ['stykanie', 'seria']) if (typeof o[k] === 'boolean') p.opcje[k] = o[k];
    p.opcje = { ...p.opcje };
    poRuchuBezZegarow(p);
  },
  bot(p) {
    if (miejsc(p) < 1) throw new ZlyRuch('Grają już dwie osoby.');
    const imie = BOTY.find((b) => !p.osoby.some((x) => x.name === b)) || 'Bot';
    p.osoby.push({ id: losowe(4), name: wolneImie(p, imie), bot: true, widz: false });
    poRuchuBezZegarow(p);
  },
  wyrzuc(p, m) {
    const o = p.osoby.find((x) => x.id === m.id);
    if (!o || o.id === p.host) return;
    wyslij(o.ws, { t: 'wyrzucony' });
    usunOsobe(p, o.id);
  },
  start(p) { if (!p.gra || p.gra.zwyciezca) start(p); },
  poczekalnia(p) { p.gra = null; poRuchu(p); },
};

function obsluz(ws, m) {
  if (m.t === 'ping') return wyslij(ws, { t: 'pong' });
  if (m.t === 'dolacz') { if (!ws.osoba) dolacz(ws, m); return; }
  const p = ws.pokoj;
  const o = ws.osoba;
  if (!p || !o) return;
  if (m.t === 'wyjdz') return usunOsobe(p, o.id);
  if (m.t === 'emotka') {
    const teraz = Date.now();
    if (!EMOTKI.includes(m.e) || teraz - (o.emotka || 0) < 350) return;
    o.emotka = teraz;
    for (const x of p.osoby) wyslij(x.ws, { t: 'emotka', id: o.id, e: m.e });
    return;
  }
  if (m.t === 'widz') {
    if (!m.v && o.widz && miejsc(p) < 1) throw new ZlyRuch('Grają już dwie osoby.');
    o.widz = !!m.v;
    return poRuchuBezZegarow(p);
  }
  if (Object.hasOwn(HOST, m.t)) {
    if (p.host !== o.id) throw new ZlyRuch('To może zrobić tylko host.');
    return HOST[m.t](p, m);
  }
  if (Object.hasOwn(RUCHY, m.t)) {
    if (!p.gra) return;
    RUCHY[m.t](p.gra, o.id, m);
    return poRuchu(p);
  }
}

const wss = new WebSocketServer({ server: serwer, maxPayload: 4096 });
wss.on('error', () => {}); // błędy portu obsługuje serwer HTTP
wss.on('connection', (ws) => {
  ws.zyje = true;
  ws.on('pong', () => { ws.zyje = true; });
  ws.on('error', () => {});
  ws.on('message', (dane) => {
    ws.zyje = true;
    let m;
    try { m = JSON.parse(dane); } catch { return; }
    if (!m || typeof m !== 'object') return;
    try { obsluz(ws, m); } catch (e) {
      if (e instanceof ZlyRuch) {
        wyslij(ws, { t: 'blad', m: e.message });
        if (ws.osoba) wyslij(ws, { ...widok(ws.pokoj, ws.osoba), zdarzenia: [] });
      } else console.error(e);
    }
  });
  ws.on('close', () => {
    const p = ws.pokoj;
    const o = ws.osoba;
    if (!p || !o || o.ws !== ws) return;
    o.ws = null;
    o.brakOd = Date.now();
    if (!p.osoby.some((x) => x.ws)) p.pustyOd = Date.now();
    poRuchuBezZegarow(p);
  });
});

const sprzatanie = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.zyje) { ws.terminate(); continue; }
    ws.zyje = false;
    ws.ping();
  }
  const teraz = Date.now();
  for (const p of [...pokoje.values()]) {
    if (p.pustyOd) { if (teraz - p.pustyOd > PUSTY_POKOJ_MS) zamknij(p); continue; }
    const host = p.osoby.find((x) => x.id === p.host);
    if (host && !host.ws && teraz - host.brakOd > NIEOBECNY_MS) { nowyHost(p); poRuchuBezZegarow(p); }
    if (!p.gra) {
      for (const o of p.osoby.filter((x) => !x.bot && !x.ws && teraz - x.brakOd > NIEOBECNY_MS)) usunOsobe(p, o.id);
    }
  }
}, 15000);

function uruchom(port = PORT) {
  return new Promise((ok, blad) => {
    serwer.once('error', blad);
    serwer.listen(port, () => ok(serwer.address().port));
  });
}
function zatrzymaj() {
  clearInterval(sprzatanie);
  for (const p of [...pokoje.values()]) zamknij(p);
  for (const ws of wss.clients) ws.terminate();
  serwer.close();
}

export { uruchom, zatrzymaj, pokoje, PORT };
