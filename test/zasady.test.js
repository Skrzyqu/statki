import test from 'node:test';
import assert from 'node:assert/strict';
import { Gra, ZlyRuch, PUDLO, TRAFIONY, ZATOPIONY, PEWNE } from '../gra.js';
import { FLOTY, losowyUklad, moznaPostawic, nazwaPola, pola, sasiedzi } from '../public/flota.js';

// Statki w co drugim wierszu: 4+3, 3+2+2, 2+1+1, 1+1
const UKLAD = [
  { dl: 4, r: 0, c: 0 }, { dl: 3, r: 0, c: 5 }, { dl: 3, r: 2, c: 0 }, { dl: 2, r: 2, c: 4 }, { dl: 2, r: 2, c: 7 },
  { dl: 2, r: 4, c: 0 }, { dl: 1, r: 4, c: 3 }, { dl: 1, r: 4, c: 5 }, { dl: 1, r: 6, c: 0 }, { dl: 1, r: 6, c: 2 },
];
const bitwa = (opcje) => {
  const g = new Gra([{ id: 'A' }, { id: 'B' }], opcje, 'A');
  g.ustaw('A', UKLAD); g.ustaw('B', UKLAD);
  return g;
};

test('nazwy pól: litera to kolumna, liczba to wiersz', () => {
  assert.equal(nazwaPola(0), 'A1'); assert.equal(nazwaPola(9), 'J1');
  assert.equal(nazwaPola(62), 'C7'); assert.equal(nazwaPola(99), 'J10');
});
test('statki nie mogą się stykać, także rogami', () => {
  const s = { dl: 1, r: 5, c: 5 };
  assert.equal(moznaPostawic({ dl: 1, r: 6, c: 6 }, [s], false), false);
  assert.equal(moznaPostawic({ dl: 1, r: 6, c: 6 }, [s], true), true);
  assert.equal(moznaPostawic({ dl: 1, r: 5, c: 5 }, [s], true), false);
  assert.equal(moznaPostawic({ dl: 4, r: 0, c: 7 }, [], false), false);
  assert.equal(moznaPostawic({ dl: 4, r: 7, c: 0, pion: true }, [], false), false);
});
test('serwer odrzuca oszukane floty', () => {
  const g = new Gra([{ id: 'A' }, { id: 'B' }]);
  const zmien = (i, co) => UKLAD.map((s, j) => (i === j ? { ...s, ...co } : s));
  for (const zly of [null, [], UKLAD.slice(1), zmien(0, { dl: 1 }), zmien(8, { c: 1 }), zmien(0, { r: -1 }), zmien(0, { r: 0.5 }), zmien(0, { dl: 1e9 }), [...UKLAD.slice(1), null]]) {
    assert.throws(() => g.ustaw('A', zly), ZlyRuch);
  }
  g.ustaw('A', UKLAD);
  assert.equal(g.etap, 'ustawianie');
  g.popraw('A');
  assert.equal(g.gracz('A').gotowy, false);
});
test('trafienie daje kolejny strzał, pudło oddaje turę', () => {
  const g = bitwa();
  g.strzel('A', 0); assert.equal(g.tura, 'A');
  assert.equal(g.gracz('B').strzaly[0], TRAFIONY);
  g.strzel('A', 99); assert.equal(g.tura, 'B');
  assert.equal(g.gracz('B').strzaly[99], PUDLO);
  assert.throws(() => g.strzel('A', 50), ZlyRuch);
});
test('bez serii tura przechodzi po każdym strzale', () => {
  const g = bitwa({ seria: false });
  g.strzel('A', 0); assert.equal(g.tura, 'B');
});
test('zatopienie zaznacza wodę dookoła i tam nie da się strzelać', () => {
  const g = bitwa();
  for (const p of [0, 1, 2, 3]) g.strzel('A', p);
  const s = g.gracz('B').strzaly;
  assert.deepEqual(s.slice(0, 5), [ZATOPIONY, ZATOPIONY, ZATOPIONY, ZATOPIONY, PEWNE]);
  assert.deepEqual(s.slice(10, 16), [PEWNE, PEWNE, PEWNE, PEWNE, PEWNE, 0]);
  assert.throws(() => g.strzel('A', 4), ZlyRuch);
  assert.throws(() => g.strzel('A', 0), ZlyRuch);
  assert.throws(() => g.strzel('A', 100), ZlyRuch);
  assert.throws(() => g.strzel('A', '5'), ZlyRuch);
});
test('przy dozwolonym stykaniu woda dookoła nie jest zdradzana', () => {
  const g = bitwa({ stykanie: true });
  for (const p of [0, 1, 2, 3]) g.strzel('A', p);
  assert.equal(g.gracz('B').strzaly.includes(PEWNE), false);
});
test('zatopienie wszystkich kończy bitwę', () => {
  const g = bitwa();
  for (const p of UKLAD.flatMap(pola)) g.strzel('A', p);
  assert.equal(g.zwyciezca, 'A'); assert.equal(g.etap, 'koniec');
});
test('losowe układy są poprawne', () => {
  for (const f of Object.values(FLOTY)) for (const st of [true, false]) for (let i = 0; i < 300; i++) {
    const u = losowyUklad(f, st);
    const z = u.flatMap(pola);
    assert.equal(new Set(z).size, f.reduce((a, b) => a + b));
    if (!st) u.forEach((s, j) => u.forEach((t, k) => j !== k && assert.ok(!pola(s).flatMap(sasiedzi).some((x) => pola(t).includes(x)))));
  }
});
test('200 bitew botów kończy się, a bot gra rozsądnie', () => {
  let strzalow = 0;
  for (let i = 0; i < 200; i++) {
    const g = new Gra([{ id: 'A', bot: true }, { id: 'B', bot: true }], { flota: i % 2 ? 'polska' : 'klasyczna', stykanie: i % 4 > 1, seria: i % 8 > 3 });
    let n = 0;
    while (!g.zwyciezca) { g.ruchBota(g.tura); assert.ok(++n <= 200); }
    strzalow += g.rywal(g.zwyciezca).strzaly.filter((x) => x && x !== PEWNE).length;
  }
  assert.ok(strzalow / 200 < 60, `średnio ${strzalow / 200}`);
});
