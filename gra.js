/* Silnik gry w statki, bez sieci. Zły ruch rzuca ZlyRuch z komunikatem dla gracza. */
import { N, FLOTY, pola, sasiedzi, moznaPostawic, losowyUklad } from './public/flota.js';

export class ZlyRuch extends Error {}

/** Co wiadomo o polu, do którego strzelano: */
export const PUSTE = 0;      // nic
export const PUDLO = 1;
export const TRAFIONY = 2;
export const ZATOPIONY = 3;
export const PEWNE = 4;      // przy zatopionym statku, na pewno woda

export class Gra {
  /** gracze: dokładnie dwóch [{id, bot}]; opcje: { flota, stykanie, seria } */
  constructor(gracze, opcje = {}, zaczyna = null, los = Math.random) {
    this.los = los;
    this.opcje = { flota: 'polska', stykanie: false, seria: true, ...opcje };
    this.flota = FLOTY[this.opcje.flota];
    this.gracze = gracze.map((g) => ({
      id: g.id, bot: !!g.bot, gotowy: false,
      statki: [],                          // [{ dl, r, c, pion, pola, zatopiony }]
      strzaly: new Array(N * N).fill(PUSTE), // strzały oddane w tego gracza
    }));
    this.etap = 'ustawianie';              // potem 'strzelanie' i 'koniec'
    this.zaczyna = this.gracz(zaczyna) ? zaczyna : this.gracze[Math.floor(los() * 2)].id;
    this.tura = null;
    this.zwyciezca = null;
    this.ostatni = null;                   // { cel, pole }
    this.zdarzenia = [];
    for (const g of this.gracze) if (g.bot) this.ustaw(g.id, losowyUklad(this.flota, this.opcje.stykanie, los));
  }

  gracz(id) { return this.gracze.find((g) => g.id === id); }
  rywal(id) { return this.gracze.find((g) => g.id !== id); }

  ustaw(id, statki) {
    const g = this.gracz(id);
    if (!g || this.etap !== 'ustawianie') throw new ZlyRuch('Teraz nie można ustawiać statków.');
    if (!Array.isArray(statki) || statki.length !== this.flota.length) throw new ZlyRuch('Ustaw wszystkie statki.');
    const uklad = [];
    for (const s of statki) {
      const { dl, r, c } = s || {};
      if (![dl, r, c].every(Number.isInteger)) throw new ZlyRuch('Niepoprawny układ statków.');
      const statek = { dl, r, c, pion: !!s.pion };
      if (!moznaPostawic(statek, uklad, this.opcje.stykanie)) throw new ZlyRuch('Statki nachodzą na siebie albo się stykają.');
      uklad.push(statek);
    }
    const dlugosci = uklad.map((s) => s.dl).sort((a, b) => b - a);
    if (dlugosci.some((d, i) => d !== this.flota[i])) throw new ZlyRuch('To nie jest cała flota.');
    g.statki = uklad.map((s) => ({ ...s, pola: pola(s), zatopiony: false }));
    g.gotowy = true;
    this.zdarzenia.push({ t: 'gotowy', id });
    if (this.gracze.every((x) => x.gotowy)) {
      this.etap = 'strzelanie';
      this.tura = this.zaczyna;
      this.zdarzenia.push({ t: 'start', id: this.tura });
    }
  }

  /** Powrót do ustawiania, dopóki druga osoba jeszcze nie skończyła. */
  popraw(id) {
    const g = this.gracz(id);
    if (!g || this.etap !== 'ustawianie') throw new ZlyRuch('Bitwa już trwa.');
    g.gotowy = false;
    g.statki = [];
  }

  strzel(id, pole) {
    if (this.etap !== 'strzelanie') throw new ZlyRuch('Teraz nie można strzelać.');
    if (this.tura !== id) throw new ZlyRuch('Teraz nie Twoja kolej.');
    if (!Number.isInteger(pole) || pole < 0 || pole >= N * N) throw new ZlyRuch('Nie ma takiego pola.');
    const cel = this.rywal(id);
    if (cel.strzaly[pole] === PEWNE) throw new ZlyRuch('Tam na pewno jest woda.');
    if (cel.strzaly[pole] !== PUSTE) throw new ZlyRuch('Tu już był strzał.');

    this.ostatni = { cel: cel.id, pole };
    const statek = cel.statki.find((s) => s.pola.includes(pole));
    let wynik = 'pudlo';
    if (!statek) cel.strzaly[pole] = PUDLO;
    else {
      cel.strzaly[pole] = TRAFIONY;
      wynik = 'trafiony';
      if (statek.pola.every((p) => cel.strzaly[p] === TRAFIONY)) {
        wynik = 'zatopiony';
        statek.zatopiony = true;
        for (const p of statek.pola) cel.strzaly[p] = ZATOPIONY;
        if (!this.opcje.stykanie) {
          for (const p of statek.pola.flatMap(sasiedzi)) if (cel.strzaly[p] === PUSTE) cel.strzaly[p] = PEWNE;
        }
      }
    }
    this.zdarzenia.push({ t: 'strzal', id, cel: cel.id, pole, wynik, dl: wynik === 'zatopiony' ? statek.dl : undefined });
    if (cel.statki.every((s) => s.zatopiony)) {
      this.etap = 'koniec';
      this.tura = null;
      this.zwyciezca = id;
      this.zdarzenia.push({ t: 'koniec', id });
    } else if (!statek || !this.opcje.seria) this.tura = cel.id;
  }

  /**
   * Bot zna tylko wyniki swoich strzałów. Liczy, na ile sposobów pływające jeszcze
   * statki mogą zająć każde pole, i strzela tam, gdzie jest ich najwięcej.
   */
  ruchBota(id) {
    const cel = this.rywal(id);
    const s = cel.strzaly;
    const zostaly = cel.statki.filter((x) => !x.zatopiony).map((x) => x.dl);
    const ranne = s.some((x) => x === TRAFIONY);
    const waga = new Array(N * N).fill(0);
    for (const dl of zostaly) {
      for (let p = 0; p < N * N; p++) {
        for (const pion of dl > 1 ? [false, true] : [false]) {
          const statek = { dl, r: Math.floor(p / N), c: p % N, pion };
          if (statek.r + (pion ? dl : 1) > N || statek.c + (pion ? 1 : dl) > N) continue;
          const zajmuje = pola(statek);
          if (zajmuje.some((x) => s[x] !== PUSTE && s[x] !== TRAFIONY)) continue;
          const trafien = zajmuje.filter((x) => s[x] === TRAFIONY).length;
          if (ranne && !trafien) continue;
          for (const x of zajmuje) if (s[x] === PUSTE) waga[x] += ranne ? 50 ** trafien : 1;
        }
      }
    }
    let wybor = waga.map((w, p) => ({ w, p })).filter((x) => x.w > 0).sort((a, b) => b.w - a.w);
    if (!wybor.length) wybor = s.map((x, p) => ({ w: 1, p })).filter((x) => s[x.p] === PUSTE);
    // Gdy nic nie jest ranne, wybiera z kilkunastu najlepszych pól, żeby nie był przewidywalny.
    const najlepsze = ranne ? wybor.filter((x) => x.w === wybor[0].w) : wybor.slice(0, 14);
    this.strzel(id, najlepsze[Math.floor(this.los() * najlepsze.length)].p);
  }
}
