import { uruchom, PORT } from './serwer.js';

try {
  console.log(`Gra działa: http://localhost:${await uruchom()}`);
} catch (e) {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} jest zajęty. Zamknij drugie okno z grą.` : e);
  process.exit(1);
}
