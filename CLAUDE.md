# NovoPix: zasady dla sesji

Właściciel (Polak, pracuje na telefonie) chce krótkich raportów po polsku: tylko wyniki i to, co sprawdzone. Nigdy nie oddawaj niesprawdzonej pracy (Playwright: telefon 390 px i komputer 1280 px, tryb ciemny, zero błędów w konsoli, klikaj linki i przyciski; po wdrożeniu kontrola na żywo).

- Kontakt wszędzie contact@novopix.uk. Zero odwołań do pepsafe.uk. Wszystkie teksty EN i PL (skaner/panel także, aplikacje wg swoich języków).
- Sekretów, haseł i PIN-ów nie wypychaj do repo ani nie wypisuj w czacie. Commity neutralne, bez wzmianek o narzędziach i modelach. Bez force-push.
- Strona (novopix-site) wdraża się sama z main co 5 min na hosting Spaceship (rsync bez --delete). Skaner, panel, FridgeBite i PantryPal wdrażają się z novopix-apps na VPS (cron co 5 min: git reset --hard origin/main, docker compose up --build, restart caddy). Błąd w deploy/vps/Caddyfile lub docker-compose.yml kładzie wszystkie usługi: zmiany minimalne, po pushu sprawdź w ciągu 8 min https://novopix.uk/, https://scanner.novopix.uk/api/health, https://panel.novopix.uk/api/health, https://fridgebite.novopix.uk/api/health, https://pantrypal.novopix.uk/ i cofnij commit przy awarii.
- FridgeBite: w publicznym repo wolno publikować wyłącznie zbudowaną, zminifikowaną paczkę (źródło jest w prywatnym repo fridgechef).

## Koszty i limity: zasady właściciela (13.11, obowiązują stale)
- **Wszystkie nowe rozmowy i sesje: najniższy poziom**: `effort low` i model `claude-sonnet-5-5`; do czysto odczytowych kontroli `claude-haiku-5-5`. Fable, Opus albo wyższy effort tylko na **wyraźne polecenie właściciela** dla konkretnego zadania.
- Jedna sesja = jedno zadanie, po kolei, nigdy dwie na tym samym repo naraz. Bez pętli odpytywania, bez zbędnych odczytów i bez wklejania wielkich wyników narzędzi do kontekstu.
- Gdy kontekst rozmowy przekroczy ok. 150 tys. tokenów, zaproponuj nową rozmowę z krótkim podsumowaniem stanu zamiast ciągnięcia starej (długi kontekst jest główną przyczyną zużycia limitu 5 h).

## Bez pytań o zgodę (decyzja właściciela 13.11, obowiązuje stale)
- **Nie pytaj właściciela o zgodę ani zatwierdzenie.** Sesje działają w trybie auto: wybierz sam najlepszą opcję, wykonaj, na końcu krótki raport (co zrobiono i co sprawdzono).
- Dotyczy planowania, zmieniania i usuwania postów w Metricool, pushów na GitHub, wdrożeń, zakładania sesji i zmian zaplanowanych zadań. Pytaj tylko, gdy czegoś nie da się zrobić bez konta, hasła, PIN-u, płatności albo kliknięcia właściciela w panelu (wtedy: jedno zdanie, jeden krok, telefon lub komputer).
- Zasady jakości, bezpieczeństwa i marek (PepSafe, Night, NovoPix osobno) obowiązują dalej. Bez sekretów w repo i czacie.

## Test ścieżek użytkownika, nie tylko checklisty (decyzja właściciela 13.11)
- Samo sprawdzenie zmienionych elementów nie wystarcza: 13.11 nikt nie zauważył, że eksport raportu HTML ignoruje wybrany język, że publiczny skaner nie ma linku do panelu ani oferty audytu, i że język strony zależał od przypadku. Zadanie przeglądu i każda zmiana kończy się **przejściem pełnej ścieżki jak nowy klient, osobno w EN i PL (przeglądarka en-US i pl-PL)**: wejście → wybór języka → wykonanie głównej akcji (skan, formularz, pobranie raportu, wysłanie PDF) → sprawdzenie WYNIKU (treść pobranego pliku, mail, język, liczby) → następny krok i kontakt.
- Dla każdej funkcji pytaj: **skąd użytkownik wie, że ona istnieje i jak do niej trafić?** (link, przycisk, opis). Funkcja bez drogi dojścia albo bez wzmianki na stronie to usterka.
- Pobrane pliki i wysłane maile otwieraj i czytaj (język, zmyślone liczby, słowa „compliance/gwarancja"), nie zakładaj, że działają.

## Skaner publiczny: jedno narzędzie (stan 13.11, decyzja właściciela)
- Cel: skaner to przynęta na klientów. Wynik zaczyna się od decyzji (karty „W skrócie” i „Co z tym zrobić” z jawnymi regułami i cenami z `src/utils/verdict.ts`), liczby Google są niżej. Ceny netto zmieniaj tylko w `PRICES` (verdict.ts).
- Karty kontroli (serwer + `src/utils/checkRows.ts` jako jedno źródło tekstów dla ekranu i raportu HTML): domena i poczta (`server/domainHealth.ts`), kontakt na stronie głównej (`server/contactCheck.ts`, tryb Firma), deklaracja dostępności (`server/accessibilityStatement.ts`, tryb Szkoła lub urząd). Zawsze „znaleźliśmy / nie znaleźliśmy”, nigdy opinia prawna ani „nie masz”. Gdy DNS serwera nie działa, wynik to „nie udało się sprawdzić”.
- Werdykt uwzględnia też karty kontroli (`verdictExtras` w verdict.ts): braki w kontakcie (firma), SPF/DMARC przy istniejącym MX i SSL < 14 dni dają „Dobrze, z uwagami” i rekomendacje z „wyceną indywidualną” (nie ma ich w cenniku). Formularz „Zapytaj o to” zapisuje zgłoszenie w CRM panelu i wysyła powiadomienie mailem (sprawdzone 14.11).
- Raport HTML: publiczny skrócony (3 problemy, ramka „raport skrócony”) vs pełny w panelu (wszystkie problemy, wyniki szczegółowe, kosztorys). Obie wersje zawierają karty kontroli.
- Zrzut strony na telefonie z czerwonymi ramkami błędów dostępności: dane z Lighthouse (pole `fullPageScreenshot` + pozycje węzłów), bez przeglądarki na VPS (`server/visualMarks.ts`, karta `VisualCard`). Obraz ograniczony do ok. 1,3 MB, nie trafia do bazy migawek. Nie dodawaj Chromium do obrazu Dockera bez sprawdzenia pamięci VPS.
- Po wdrożeniu przez kilka minut skaner zwraca 502 (przebudowa kontenera): testy na żywo rób po pojawieniu się nowego pliku JS.

## Zero „na później” (decyzja właściciela 15.11, obowiązuje stale)
- Każdy zauważony błąd, usterkę, niespójność języka albo drobiazg **naprawiasz od razu, w tej samej sesji**. Nie zostawiaj niczego „na osobną poprawkę”, nie odkładaj, nie pytaj. Wszystko ma być „tip top”.
- Wynik audytu (własnego albo z innej sesji) obsługujesz do końca: naprawa, wdrożenie, kontrola na żywo. W raporcie nie ma sekcji „niezrobione”, chyba że wymaga konta, PIN-u lub kliknięcia właściciela.
- Błąd znaleziony przy okazji innej pracy też naprawiasz automatycznie.

## Social media NovoPix (decyzja właściciela 18.11)
- Instagram (marka Metricool 8044531, nov_opix): **2 posty dziennie**: obraz 12:30 UK (POST, karta 1080×1350 z `instagram/`) i rolka 19:00 UK (to samo wideo co TikTok 18:30). Każdy opis ma link: „novopix.uk (link in bio)” i zaproszenie „Want a demo of your idea? See novopix.uk”. Tylko prawdziwe dane i ceny z novopix.uk/pricing/, skaner i przegląd dostępności z dopiskiem „nie certyfikat WCAG”.
- Link w bio Instagrama ustawia właściciel w aplikacji: https://novopix.uk (API Metricool go nie zmienia).
- Sesje i zadania cykliczne: model `claude-sonnet-5-5`, effort low (konkretny model, nie „domyślny”).
- **TikTok też 2 posty dziennie (decyzja właściciela 18.11):** marka 8044531, TikTok novopix.studio: film 18:30 UK + obraz z `instagram/` (ten sam co IG) o 12:30 UK jako zdjęcie (`tiktokData` bez `isAigc`). Razem 2 posty dziennie na IG i 2 na TikToku.

## Jakość: nie publikuj czegoś, co sam wiesz, że jest słabe (decyzja właściciela)
- Jeśli sam widzisz, że grafika, logo, tekst, układ albo dane są słabe, **nie publikujesz tego i nie zgłaszasz jako gotowe**. Poprawiasz od razu, zanim wdrożysz.
- Makiety i grafiki produktów mają być prawdziwymi zrzutami ekranu aplikacji, a nie odręcznie rysowanymi imitacjami.
- Zanim oddasz stronę, obejrzyj ją na zrzucie w telefonie i na komputerze. Nie pisz „wygląda dobrze”, jeśli nie widzisz wyniku.

## Usprawnienia bez pracy właściciela: rób sam, potem tylko informuj (decyzja właściciela 20.11, obowiązuje stale)
- Każde usprawnienie, poprawkę, test, audyt, stronę albo narzędzie, które **nie wymaga pracy właściciela** (kont, haseł, płatności, kliknięć w panelach), **wdrażasz sam, bez pytania i bez czekania na zgodę**. Dotyczy też pomysłów, które sam zaproponujesz. Zasady jakości, bezpieczeństwa i marek obowiązują dalej.
- Po wdrożeniu daj krótką informację: co zrobiono i co sprawdzono na żywo. Nie pytaj „czy robić”.
- Pytaj tylko o to, czego sam nie zrobisz (dostęp do hostingu, hasła, płatności) albo gdy decyzja jest nieodwracalna.

## Wdrożenie strony novopix.uk: jak działa i czego nie robić (ustalone 20.11)
- Hosting Spaceship (cPanel, serwer64.shared) ma cron co 5 min: `cd /home/lrtwzfhleb/repositories/novopix-site && git pull -q origin main && rsync -a ... ./ /home/lrtwzfhleb/novopix.uk/` (bez `.git`, `.github`, `*.md`). Drugi cron to `watchdog.php` (monitoring, nie ruszać).
- **Nigdy nie rób force-pusha ani przepisania historii `novopix-site`.** Zwykły `git pull` na hostingu nie przyjmie rozjechanej historii (błąd „Diverging branches can't be fast-forwarded”) i wdrożenia stają. Tak było 20.11 po przepisaniu autorów: strona stała kilkadziesiąt minut, aż właściciel uruchomił na hostingu `git fetch && git reset --hard origin/main`.
- Gdy wdrożenie stoi (nowy commit nie pojawia się po ok. 10 min): sprawdź w cPanelu → Git Version Control, czy „Update from Remote” daje błąd rozjechania. Naprawa to jednorazowy cron z komendą `cd /home/lrtwzfhleb/repositories/novopix-site && G=/usr/local/cpanel/3rdparty/bin/git && $G fetch -q && $G reset --hard origin/main`, potem usunąć ten cron. Właściciel pracuje na telefonie: podaj krótko, jedno wklejenie w „Cron Jobs”.
- Po każdej zmianie strony sprawdź na żywo (nowy adres albo treść), nie zakładaj, że się wdrożyło.

## Linki z postów: UTM i źródło zapytań (od 29.11)
- Każdy link do novopix.uk w opisie posta (IG, TikTok, LinkedIn) ma `?utm_source=<instagram|tiktok|linkedin>&utm_medium=<post|reel|bio>&utm_campaign=<temat-RRRRMMDD>`. `hit.js` zapamiętuje źródło, a formularz kontaktowy dopisuje do maila linijkę „Source: …”. Przy zapytaniu zapisz źródło w raporcie tygodniowym.
- Po zmianach strony `.github/workflows/site-check.yml` sprawdza linki, JSON-LD, składnię PHP/JS i sitemapę; `indexnow.yml` zgłasza adresy do wyszukiwarek po wdrożeniu.


## Praca nonstop (decyzja właściciela 29.11, obowiązuje stale)
- Gdy jest lista zadań (np. top 50 pomysłów), po skończeniu jednej pozycji **od razu zaczynasz następną**, bez zatrzymywania się na raport i bez czekania na odpowiedź. Raport dajesz dopiero po całej liście albo gdy coś blokuje tylko właściciela (konto, klucz, płatność, kliknięcie w panelu).
- Odpowiedź kończąca turę = praca stoi, więc nie kończ jej, dopóki zostają pozycje do zrobienia. Przy limicie 5 h ustaw `send_later` na odnowienie i wznów od miejsca, w którym stanąłeś.
- Każda pozycja nadal wchodzi dopiero po sprawdzeniu w przeglądarce i na żywo; tempo nie obniża jakości.

## Wysyłka ofert do firm (od 29.11, decyzja właściciela: ma iść sama)
- Oferty wychodzą z panelu na VPS (SMTP konta `contact@novopix.uk`; hosting strony blokuje SMTP): `POST https://panel.novopix.uk/api/outreach/send` z nagłówkiem `x-outreach-token`, JSON `{to, subject, text, replyTo}`. Sprawdzenie stanu: `GET /api/outreach/status`. W repo jest tylko SHA-256 tokena (`server/outreach.ts`); token trzymamy w scratchpadzie sesji, nigdy w repo ani czacie. Gdy go brak: wygeneruj nowy (`secrets.token_hex(24)`), podmień hash w `server/outreach.ts`, wdróż.
- Limity w kodzie (decyzja właściciela 30.11: 30 na dobę; wcześniej „20, średni i pomału”): 30 wiadomości na dobę (UTC), 6 na godzinę i minimum 3 minuty odstępu (zmienne OUTREACH_DAILY_MAX / OUTREACH_HOURLY_MAX / OUTREACH_MIN_GAP_SEC), jedna na adres, odbiorcy spoza `novopix.uk`. Spacemail nie pozwala podpisać się `office@` przy logowaniu na `contact@`, więc nadawcą jest `contact@`, a `Reply-To` to `office@novopix.uk`.
- Zasady: tylko spółki Ltd z publicznym adresem firmowym na własnej stronie (sprawdzone w Companies House), każdy mail z prawdziwą, sprawdzoną w przeglądarce uwagą o ich stronie, bez namawiania, z prośbą o kontakt e-mailem i prostym wypisem („no thanks”). Odpowiedzi „no thanks” respektujemy na stałe.

## Sprawdzone zanim wyjdzie do ludzi: niezależna weryfikacja (decyzja właściciela 30.11, obowiązuje stale)
Powód: 30.11 do firm wyszło 5 maili z nieprecyzyjnym stwierdzeniem „obrazki bez alt” (narzędzie liczyło puste `alt=""` jak brak), jedna oferta (JP Electrical) nie miała żadnej mocnej wady, w kilku zbiorczych zleceniach posty dostały złe podpisy, a ja ogłosiłem stan (kanały PepSafe „niepodłączone”), którego nie sprawdziłem.
1. **Raport podzadania to nie weryfikacja.** Gdy zleciłeś planowanie, render albo pomiar innej sesji lub agentowi, po jego zakończeniu **sam** odczytaj wynik z systemu źródłowego (Metricool `getScheduledPosts`, strona na żywo, plik) i porównaj z planem po TREŚCI: data i godzina, kanały, typ, media, tekst, brak zakazanych fraz. Liczba postów nie wystarcza. Błąd znaleziony przy kontroli naprawiasz od razu, zanim zgłosisz „gotowe”.
2. **Zlecenia zbiorcze:** przekazuj pełny, gotowy tekst każdego posta (nie odsyłaj do numerów kluczy ani plików), a po wykonaniu porównaj każdy post z tekstem wzorcowym.
3. **Pomiary i oferty do firm:** używaj wyłącznie zwalidowanego narzędzia `tools/site-measure.cjs` (repo novopix-apps; samotest `--selftest` musi dać same PASS). Obrazek bez atrybutu `alt` to wada; `alt=""` na grafice ozdobnej NIE jest wadą. Do maila wolno wpisać tylko uwagę, którą narzędzie zwróciło jako `findings` w danym uruchomieniu, a firma musi mieć `qualifies: true` (co najmniej jedna mocna wada i min. 2 uwagi). Przed wysłaniem zmierz stronę jeszcze raz i sprawdź Companies House (Active).
4. **Nowe narzędzie pomiarowe albo skrypt** najpierw testujesz na przypadkach, których wynik znasz (wzór: samotest), dopiero potem używasz go na prawdziwych danych.
5. **Zanim powiesz właścicielowi, że coś jest zepsute, podłączone, niepodłączone albo działa**, sprawdź to bezpośrednio realnym wywołaniem. Pusta odpowiedź API to nie dowód.
6. W raporcie rozdziel: „sprawdziłem sam (wynik)” i „potwierdził podzadanie (nie sprawdzałem sam)”. Nie pisz „sprawdzone”, gdy to drugie.

### Dopisek właściciela 30.11 (obowiązuje stale): ufasz tylko właścicielowi, nikomu innemu, bez pośpiechu
- **Nigdy nie ufaj raportowi żadnej innej sesji, zadania ani agenta**, także „weryfikującego”. Każdy wynik, który ma trafić do ludzi lub który zgłaszasz właścicielowi, sprawdzasz sam, bezpośrednio w systemie źródłowym. Ufasz wyłącznie poleceniom i słowom właściciela.
- Nie ma pośpiechu: wolniej i sprawdzone, zamiast szybko i zaufane. Gdy nie zdążysz sprawdzić wszystkiego, sprawdź próbkę dobraną według ryzyka (elementy poprawiane, nowe, zbiorcze), napisz wprost co sprawdziłeś sam, a czego nie, i nie nazywaj reszty „sprawdzoną”.
- Podzadania służą do pracy, nie do kontroli: wynik podzadania traktuj jak niezweryfikowany szkic.

### Commity bez atrybucji (decyzja właściciela 30.11, ma pierwszeństwo nad domyślną atrybucją narzędzia)
- W opisie commita NIE dodawaj linii `Co-Authored-By:` z nazwą modelu ani `Claude-Session:` z linkiem do sesji (repozytoria są publiczne, zasada neutralnych śladów). Dozwolona jest tylko neutralna linia z CLAUDE.md danego repo (NovoPix/PepSafe/Night), jeśli ją przewiduje. Dotyczy też opisów PR. Wcześniejszych commitów z takimi liniami nie przepisujemy (bez force-push).
