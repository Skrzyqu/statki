# Statki

Gra w statki online dla dwóch osób, plansza 10×10 (A–J, 1–10). Host tworzy pokój, druga osoba wchodzi z linku. Kolejne osoby oglądają. Host może grać albo tylko patrzeć.

## Na własnym komputerze

Uruchom `graj.bat` (potrzebny Node.js 20.11 lub nowszy). Otworzy się `http://localhost:3001`.
Ten adres działa tylko u Ciebie. Do prób wystarczy: otwórz go w dwóch kartach albo dodaj bota.

## Przez internet, na stałe (Render, darmowy plan)

1. Wrzuć ten folder do repozytorium na GitHubie.
2. Na https://render.com wybierz **New → Blueprint** i wskaż repozytorium. Ustawienia są w `render.yaml`.
3. Po wdrożeniu dostaniesz adres `https://….onrender.com`. Otwórz go, stwórz pokój i wyślij link.

Darmowy serwer zasypia po 15 minutach bez ruchu i budzi się około minuty. W trakcie gry nie zaśnie.
Pokoje i wyniki są w pamięci, więc po uśpieniu albo nowym wdrożeniu znikają.

Vercel się tu nie nada: gra potrzebuje jednego stale działającego procesu, który trzyma pokoje w pamięci.

## Przez internet, doraźnie (tunel)

Przy włączonym `graj.bat` wpisz w drugim oknie terminala:

    npx cloudflared tunnel --url http://localhost:3001

Dostaniesz tymczasowy adres `https://….trycloudflare.com`. **Otwórz grę pod tym adresem także u siebie** i dopiero wtedy skopiuj link do pokoju.
Dopóki tunel działa, każdy, kto zna adres, łączy się z serwerem gry na Twoim komputerze. Zamknij okno, gdy skończycie.

## Jako aktywność na Discordzie

Gra musi już mieć publiczny adres https.

1. Na https://discord.com/developers/applications utwórz aplikację i włącz w niej **Activities**.
2. W **OAuth2 → Redirects** wpisz `https://127.0.0.1` (Discord wymaga jakiegokolwiek wpisu).
3. W **Installation** zaznacz „User Install” i „Guild Install”.
4. W **URL Mappings** ustaw `/` na adres gry, bez `https://`.
5. Skopiuj **Application ID** i ustaw go na serwerze jako zmienną środowiskową `DISCORD_CLIENT_ID` (w Render: Environment).
6. Dodaj drugą osobę jako testera aplikacji (App Testers) albo do zespołu deweloperskiego. Niezweryfikowana aktywność jest widoczna tylko dla Was i działa na serwerach do 25 osób.
7. W Discordzie włącz tryb dewelopera (Ustawienia → Zaawansowane) i uruchom aktywność z listy aplikacji.

Wszyscy, którzy otworzą tę samą aktywność, trafiają do jednego pokoju bez kodu. Pierwsza osoba jest hostem, trzecia i kolejne oglądają.
To musi być osobna aplikacja niż przy innych Twoich aktywnościach, bo każda ma jeden adres.

## Pliki

| Plik | Co robi |
| --- | --- |
| `gra.js` | Zasady gry i bot, bez sieci |
| `public/flota.js` | Floty i reguły ustawiania, wspólne dla serwera i strony |
| `serwer.js`, `start.js` | Pokoje, WebSocket, uruchamianie |
| `public/gra-klient.js` | Interfejs |
| `public/rysunki.js` | Rysunki statków, krzyżyków i kropek |
| `public/discord-sdk.js` | Spakowane `@discord/embedded-app-sdk`, ładowane tylko w Discordzie |
| `test/zasady.test.js` | Testy zasad: `npm test` |
