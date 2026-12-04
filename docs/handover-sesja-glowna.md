# Przekazanie sesji głównej (1.12.2026): jak działać oszczędnie i bez pomyłek

Ten plik jest dla sesji głównej. Nie zawiera sekretów. Reguły marek i zasady właściciela są w `CLAUDE.md` każdego repo; tu są sposoby pracy.

## 1. Uprawnienia i dostęp
- Masz pełne upoważnienie właściciela: planować, zmieniać i usuwać posty w Metricool, pushować na `main`, wdrażać, zakładać sesje (tylko do długiej produkcji). Nie pytaj o zgodę.
- Repozytoria (GitHub `tokbotxai-code`): `Pepsafe`, `Night`, `novopix-site`, `novopix-apps`, `fridgechef` (prywatne), `rentoroof`. Gdy brak któregoś w sesji: `add_repo` z `access: "push"`, potem klon i `register_repo_root`.
- Metricool (narzędzia MCP): marki PepSafe 7506075 (IG+FB), Night 7593858 (TikTok+IG), NovoPix 8044531 (IG, TikTok, LinkedIn). Strefa Europe/London, zimą +00:00.
- Token wysyłki ofert: nie ma go w repo. Wygeneruj własny: `python3 -c "import secrets;print(secrets.token_hex(24))"`, policz SHA-256, dopisz hash do `TOKEN_SHA256S` w `server/outreach.ts`, push na `main`, poczekaj ~8 min na wdrożenie panelu, sprawdź `GET https://panel.novopix.uk/api/outreach/status` z nagłówkiem `x-outreach-token`. Token trzymaj w scratchpadzie, nigdy w repo ani czacie.

## 2. Metricool: jak czytać i zmieniać tanio
- `getScheduledPosts` zwraca wszystko z okna czasowego (duże odpowiedzi). Czytaj wąskimi oknami: dzień albo ±15 min wokół slotu. Cały tydzień jednym wywołaniem tylko gdy musisz.
- `updateScheduledPost` zmienia `id` (uuid zostaje). Podajesz pełny `info`: `text`, `firstCommentText`, `providers` (tylko `{"network":...}`), `media`, `mediaAltText`, `publicationDate {dateTime, timezone}`, `instagramData`/`facebookData`/`tiktokData`/`linkedinData`. Kopiuj dokładnie z odczytu i zmieniaj tylko to, co trzeba.
- Przy zmianie obrazu podaj nowy URL (nowa nazwa pliku), inaczej Metricool może zostawić starą kopię. Po zmianie pobierz obraz z `static.metricool.com/...` z odpowiedzi i porównaj `md5sum` z plikiem źródłowym.
- `networksData` puste i zerowa analityka PepSafe to ograniczenie API, nie odłączenie. Dowodem połączenia jest `getScheduledPosts` (PENDING/PUBLISHED).

## 3. Kontrola postów (lista, którą stosuję)
- IG: typ POST/REEL, TikTok: tytuł, `isAigc` tylko przy wideo, Night: IG bez pierwszego komentarza, 5 hashtagów, godziny słownie bez a.m./p.m.
- NovoPix: link z `https://` i UTM, IG ma `(link in bio)`, TikTok nie, bez ceny hostingu, bez „guarantee/compliance”, tekst pasuje do grafiki, bez nazwy innej marki.
- PepSafe: kończy się „More at pepsafe.info” i `#pepsafe`, karty tylko FB, story bez tekstu, pierwszy komentarz standardowy.
- Obraz karty: pobierz i obejrzyj (stopka w dwóch liniach przy długich nazwach, nic ucięte). Generator kart PepSafe: `tools/karty.js` w repo Pepsafe; `--v2 slug1,slug2` renderuje `karta-v2.jpg`.

## 4. Oszczędzanie tokenów
- Nie wklejaj całych odpowiedzi API do rozmowy; czytaj to, co potrzebne. Nie czytaj `dane.html` ani całych plików generowanych (grep + `Read` z limitem).
- Pliki sprawdzaj komendą (`curl -s -o /dev/null -w "%{http_code}"`, `md5sum`, `ffprobe`) zamiast opisywać; filmy: 6–8 klatek `ffmpeg ... hstack` w jeden obraz.
- Nowa sesja tylko do godzinnej produkcji (render filmów Night, 100+ przepisów). Odczyty i poprawki robisz sam.
- Przed ciężkim zadaniem ustaw `send_later` na wznowienie i zapisz stan w scratchpadzie. Limit tygodniowy i 5 h są wspólne: nie uruchamiaj kilku sesji naraz.

## 5. Oferty do firm UK (skrót)
- Spółki Ltd (Companies House: Active), adres rolowy (info@, office@, hello@, contact@) widoczny na ich stronie, bez Polski i bez osób prywatnych. Pomiar WYŁĄCZNIE `tools/site-measure.cjs` (`--selftest` = PASS); mail tylko z `findings` z bieżącego uruchomienia, firma `qualifies: true`. Zmierz ponownie tuż przed wysyłką.
- Wysyłka: `POST https://panel.novopix.uk/api/outreach/send` z nagłówkiem `x-outreach-token`, JSON `{to, subject, text, replyTo:"office@novopix.uk"}`. Limity: 30/dobę UTC, 6/godz., min. 3 min odstępu; po HTTP 429 poczekaj i ponów. Treść (od 4.12): po angielsku, do ok. 80 słów. Temat z konkretnym wynikiem pomiaru („firma.co.uk: 5 images with no alt text”). Pierwsza linijka: jedna konkretna uwaga z liczbą z `findings`, bez tonu krytyki („worth a look”, nie „you should fix”). Link z UTM (`utm_source=email&utm_medium=outreach&utm_campaign=outreach-RRRRMMDD`). Jedna krótka oferta: „We are building 30 websites for free, you pay only for hosting” (nigdy cena hostingu). Jedna prośba: „reply YES and I'll send the short list”. „No thanks? Just reply and I won't write again.” Podpis „The NovoPix team, novopix.uk | office@novopix.uk”. Odpowiedź od firmy z rezygnacją: od razu `POST /api/outreach/suppress` z `{"email":"adres"}` lub `{"email":"@domena"}`.
- Skrzynka i odpowiedzi automatyczne działają w panelu; podgląd: `POST /api/outreach/ai-check` (token) zwraca ostatnie wiadomości z zamaskowanymi adresami.
- Liczenie wejść z kampanii UTM: `GET /api/outreach/visits?days=7` (token).

## 6. Strona pepsafe.info
- Zmiany tylko w `dane.html` przez skrypty; po zmianie: `PEP_OUT=. PEP_BASE=/ node tools/v4.js`, `node tools/es.js` (`--missing` = 0), `node tools/szukaj.js`, `node tools/kontrola.js` (kod 0), push, potem `node tools/test-strony.js` na żywo (ok. 5–8 min, uruchom jako zadanie w tle; chwilowe 503 po wdrożeniu sprawdź ponownie). Tłumaczenia ES dopisuj do `tools/es-tm.json` bez zmiany formatowania pliku (dopisz wpisy, nie przepisuj całości).

## 7. Czego unikać (błędy z 1.12)
- Tekst postu niezgodny z grafiką (karty rotowały niezależnie od opisów).
- Nazwy innej marki w poście (np. PepSafe w NovoPix).
- Zlecanie sesji odczytów i małych poprawek, po których i tak czytasz wszystko.
- Pisanie „nie sprawdziłem”: sprawdź i podaj wynik.
