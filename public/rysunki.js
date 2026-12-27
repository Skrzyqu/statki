// Wszystko, co jest „narysowane” na kartce. Jedna kratka ma w SVG bok 10.
import { N } from './flota.js';

const TUSZ = '#1f3c9e';
const CZERWONY = '#cc2439';

/** Stałe drżenie ręki: ten sam argument zawsze daje to samo wychylenie. */
const drzy = (n, ile = 0.7) => (Math.abs(Math.sin(n * 127.1) * 43758.5453) % 1 - 0.5) * 2 * ile;
const linia = (d, kolor, grubosc) => `<path class="linia" pathLength="1" d="${d}" stroke="${kolor}" stroke-width="${grubosc}"/>`;

/** Kadłub widziany z góry, dziób w prawo albo w dół. */
export function statek({ dl, r = 0, c = 0, pion = false }, { zatopiony = false, zly = false, duch = false } = {}) {
  const kolor = zatopiony || zly ? CZERWONY : TUSZ;
  const L = dl * 10;
  const z = r * 13 + c * 7 + dl;
  const dziob = dl === 1 ? 3 : 5;
  const kadlub = `M1.6 ${2 + drzy(z, 0.3)} L${L - dziob} 1.7 Q${L - 1.6} 2.4 ${L - 1.1} 5 Q${L - 1.6} 7.7 ${L - dziob} ${8.2 + drzy(z + 1, 0.3)} L1.6 8 Q0.9 5 1.6 2Z`;
  const wieze = Array.from({ length: dl }, (_, i) =>
    `<circle cx="${i * 10 + 4.8}" cy="5" r="1.5" fill="none" stroke="${kolor}" stroke-width=".7"/>`).join('');
  const obrot = pion ? `translate(${c * 10 + 10} ${r * 10}) rotate(90)` : `translate(${c * 10} ${r * 10})`;
  return `<g transform="${obrot}" opacity="${duch ? 0.6 : 1}"><path d="${kadlub}" fill="${kolor}" fill-opacity=".15" stroke="${kolor}" stroke-width=".95" stroke-linejoin="round"/>${zatopiony ? '' : wieze}</g>`;
}

export const samStatek = (dl, opcje) => `<svg viewBox="0 0 ${dl * 10} 10" aria-hidden="true">${statek({ dl }, opcje)}</svg>`;

export function krzyzyk(p, nowy) {
  const x = (p % N) * 10;
  const y = Math.floor(p / N) * 10;
  const d = (n) => drzy(p * 9 + n);
  return `<g class="${nowy ? 'nowy' : ''}">${linia(`M${x + 2 + d(1)} ${y + 2 + d(2)} Q${x + 5 + d(3)} ${y + 5 + d(4)} ${x + 8 + d(5)} ${y + 8 + d(6)}`, CZERWONY, 1.5)}${linia(`M${x + 8 + d(7)} ${y + 2 + d(8)} Q${x + 5 + d(9)} ${y + 5} ${x + 2 + d(10)} ${y + 8 + d(11)}`, CZERWONY, 1.5)}</g>`;
}
export const kropka = (p) => `<circle cx="${(p % N) * 10 + 5 + drzy(p, 0.4)}" cy="${Math.floor(p / N) * 10 + 5 + drzy(p + 50, 0.4)}" r="1.4" fill="${TUSZ}"/>`;
export const woda = (p) => `<circle cx="${(p % N) * 10 + 5}" cy="${Math.floor(p / N) * 10 + 5}" r=".75" fill="#8c99b8"/>`;

/** Ramka planszy, pociągnięta długopisem */
export const ramka = `<path d="M-.4 .3 L100.6 -.3 L100.2 100.5 L.2 100 L0 -.8" fill="none" stroke="${TUSZ}" stroke-width=".8" stroke-linejoin="round" stroke-linecap="round"/>`;

/** Odręczne kółko wokół ostatniego strzału */
export function kolko(p) {
  const x = (p % N) * 10 + 5;
  const y = Math.floor(p / N) * 10 + 5;
  return `<g class="nowy pozniej">${linia(`M${x + 2} ${y - 5.6} C${x - 5} ${y - 7.5} ${x - 7.4} ${y + 1} ${x - 4.6} ${y + 4.6} C${x - 1} ${y + 8} ${x + 7} ${y + 5.5} ${x + 6} ${y - 1} C${x + 5.4} ${y - 4.6} ${x + 1} ${y - 6.6} ${x - 2.6} ${y - 5}`, CZERWONY, 0.8)}</g>`;
}
