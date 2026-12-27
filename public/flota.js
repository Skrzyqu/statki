// Wspólne dla serwera i przeglądarki: rozmiar planszy, floty i reguły ustawiania.
export const N = 10;
export const FLOTY = {
  polska: [4, 3, 3, 2, 2, 2, 1, 1, 1, 1],
  klasyczna: [5, 4, 3, 3, 2],
};

/** Statek to { dl, r, c, pion }: długość, pole początkowe i kierunek. */
export function pola({ dl, r, c, pion }) {
  return Array.from({ length: dl }, (_, i) => (pion ? (r + i) * N + c : r * N + c + i));
}

export function sasiedzi(pole) {
  const r = Math.floor(pole / N);
  const c = pole % N;
  const s = [];
  for (let y = Math.max(0, r - 1); y <= Math.min(N - 1, r + 1); y++) {
    for (let x = Math.max(0, c - 1); x <= Math.min(N - 1, c + 1); x++) {
      if (y !== r || x !== c) s.push(y * N + x);
    }
  }
  return s;
}

export const naPlanszy = ({ dl, r, c, pion }) =>
  r >= 0 && c >= 0 && r + (pion ? dl : 1) <= N && c + (pion ? 1 : dl) <= N;

export function moznaPostawic(statek, inne, stykanie) {
  if (!naPlanszy(statek)) return false;
  const zajete = new Set(inne.flatMap(pola));
  return pola(statek).every((p) => !zajete.has(p) && (stykanie || !sasiedzi(p).some((s) => zajete.has(s))));
}

export function losowyUklad(flota, stykanie, los = Math.random) {
  for (;;) {
    const uklad = [];
    for (const dl of flota) { // od najdłuższych, bo te najtrudniej zmieścić
      const miejsca = [];
      for (let p = 0; p < N * N; p++) {
        for (const pion of dl > 1 ? [false, true] : [false]) {
          const s = { dl, r: Math.floor(p / N), c: p % N, pion };
          if (moznaPostawic(s, uklad, stykanie)) miejsca.push(s);
        }
      }
      if (!miejsca.length) break; // ślepy zaułek, losujemy od nowa
      uklad.push(miejsca[Math.floor(los() * miejsca.length)]);
    }
    if (uklad.length === flota.length) return uklad;
  }
}

/** 0 → "A1", 99 → "J10" */
export const nazwaPola = (p) => 'ABCDEFGHIJ'[p % N] + (Math.floor(p / N) + 1);
