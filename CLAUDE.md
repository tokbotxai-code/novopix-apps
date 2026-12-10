# NovoPix apps: zasady (krótka wersja od 1.12.2026)

Repo: skaner, panel (agency), FridgeBite, PantryPal. Kontakt wszędzie contact@novopix.uk. Interfejs EN i PL (aplikacje wg swoich języków). Zero odwołań do pepsafe.uk.

## Wdrożenie
- Skaner, panel, FridgeBite, PantryPal wdrażają się z tego repo na VPS (cron co 5 min: git reset --hard origin/main, docker compose up --build, restart caddy). Błąd w `deploy/vps/Caddyfile` lub `docker-compose.yml` kładzie wszystkie usługi: zmiany minimalne. Po pushu sprawdź w ciągu 8 min: https://novopix.uk/, https://scanner.novopix.uk/api/health, https://panel.novopix.uk/api/health, https://fridgebite.novopix.uk/api/health, https://pantrypal.novopix.uk/ i cofnij commit przy awarii. Przez kilka minut po wdrożeniu 502 jest normalne.
- Strona novopix.uk to osobne repo novopix-site: tam nigdy force-push ani przepisywanie historii.
- FridgeBite: w publicznym repo tylko zbudowana, zminifikowana paczka (źródło w prywatnym repo fridgechef).

## Skaner publiczny
- Wynik zaczyna się od decyzji (karty „W skrócie” i „Co z tym zrobić”, reguły i ceny w `src/utils/verdict.ts`, ceny netto tylko w `PRICES`); liczby Google są niżej. Karty kontroli (`server/domainHealth.ts`, `contactCheck.ts`, `accessibilityStatement.ts`): zawsze „znaleźliśmy / nie znaleźliśmy”, nigdy opinia prawna ani „nie masz”; przy braku DNS: „nie udało się sprawdzić”. Raport HTML: publiczny skrócony, pełny w panelu.
- Dostępność: „przegląd dostępności, nie certyfikat WCAG”. Nie dodawaj Chromium do obrazu Dockera bez sprawdzenia pamięci VPS.

## Oferty do firm (wysyłka z panelu)
- `POST https://panel.novopix.uk/api/outreach/send` (nagłówek `x-outreach-token`, JSON `{to, subject, text, replyTo}`), stan: `GET /api/outreach/status`. W repo tylko SHA-256 tokena (`server/outreach.ts`); token trzymamy w scratchpadzie sesji, nigdy w repo ani czacie.
- Limity (od 4.12): 150/dobę (UTC), 40/godzinę, min. 45 s odstępu, jedna wiadomość na adres, odbiorcy spoza novopix.uk. Nadawca contact@, Reply-To office@novopix.uk.
- **Rozszerzenie (decyzja właściciela 4.12):** poza UK także kraje anglojęzyczne (IE, US, CA, AU, NZ); firma w UK nadal sprawdzana w Companies House. Próg „qualifies” poluzowany: wystarczy dowolna PRAWDZIWA wada z liczbą z `findings` (np. brak alt, brak linku do telefonu, błędy w konsoli); nic nie wymyślamy. Firma ze stroną bez rolowego maila: wiadomość przez jej formularz kontaktowy. Limity panelu podniesione 4.12 do 150/dobę, 40/godz., 45 s (decyzja właściciela: na maxa). Dodatkowo w mailu jedno pytanie: „Is there anything you'd like to change on your site, or a problem you're running into?” (odpowiedź = rozmowa, nie sprzedaż na siłę). Adresy rolowe, bez zgadywania, bez osób prywatnych, „no thanks” na stałe.
- Odbiorcy (decyzja właściciela 2.12: tylko firmy w UK, filtr „tylko Ltd z Companies House” zdjęty): firmy z UK, które na swojej stronie występują jako spółka (Ltd, Limited), z publicznym adresem **rolowym** (info@, office@, hello@, contact@, enquiries@, admin@) na własnej stronie; adresów imiennych i osób prywatnych nie bierz. Poza UK i Polska: nie wysyłamy. Sprawdź w Companies House, że firma nie jest rozwiązana (Dissolved). „No thanks” respektujemy na stałe.
- Pomiar strony wyłącznie narzędziem `tools/site-measure.cjs` (`--selftest` = same PASS). Brak atrybutu alt to wada, pusty alt na grafice ozdobnej nie. Do maila wolno wpisać tylko uwagi zwrócone jako `findings` w danym uruchomieniu; firma musi mieć `qualifies: true`. Przed wysyłką zmierz stronę ponownie i sprawdź Companies House.

## Strategia sprzedaży (decyzja właściciela 9.12)
- Nie konkurujemy ceną z „tanim AI”. Sprzedajemy: (1) **darmową stronę** z promocji (płaci tylko hosting, nigdy cena hostingu) jako wejście, (2) **stałą opiekę od £29.99/mies.** (kopie, aktualizacje, monitoring, człowiek, do którego można napisać), (3) specjalizację w **branżach z poradników** (`novopix.uk/websites-for/`: elektrycy, hydraulicy, dekarze itd.).
- Mail do firmy: wada z `findings` z liczbą → „we fix it and look after the site so you don't have to” → darmowa strona albo opieka od £29.99/mies. → „reply YES”. Bez ścigania się ceną budowy. Najpierw firmy z branż, dla których mamy poradnik (link do poradnika tej branży z UTM).
- **Zrzut w mailu (od 10.12):** `SHOT_DIR=<dir> node tools/site-measure.cjs <url>` zwraca `shot` (telefon z ich stroną + wada na czerwonym pasku). Plik kopiujesz do `novopix-site/s/`, push, czekasz aż `https://novopix.uk/s/<id>.jpg` zwraca 200, dopiero wtedy wysyłasz mail z linijką „Here is your home page on a phone, with the issue marked: <link>”. Połowa maili z obrazkiem, połowa bez; po tygodniu porównaj odpowiedzi.
- Posty NovoPix: co najmniej 2 w tygodniu o opiece lub darmowej stronie, haczyk z liczbą.

## Ceny i słownictwo (decyzja właściciela 4.12)
- **Cen nie podnosimy** (zostają £349 / £599 / £1,099, opieka od £29.99). Propozycje podwyżek z dokumentu „plan rozwoju” nie obowiązują.
- Słowa „compliance”/„compliant”/„guarantee” tylko w zastrzeżeniach („not a certificate of compliance”), nigdy w tytułach, ofercie ani poradnikach. Zamiast tego: „readiness review”, „what the EAA means for your website”.
- Oferty do firm UK: promocja „30 websites for free, you pay only for hosting” może być w pierwszym mailu (nigdy cena hostingu); temat z konkretnym wynikiem pomiaru, jedna konkretna uwaga z liczbą z `findings`, UTM (`utm_source=email&utm_medium=outreach&utm_campaign=outreach-RRRRMMDD`), jedna prośba („reply YES”), do ok. 80 słów, linijka „reply no thanks”. Każdą odpowiedź od firmy wpisz przez `POST /api/outreach/suppress` (adres lub `@domena`), gdy to rezygnacja.

- **W ofercie od 4.12 (decyzja właściciela):** pierwszy mail może wskazać jedną z trzech rzeczy z novopix.uk: darmowy pierwszy raport strony mailem (novopix.uk/accessibility-check/), Speed Sprint £249 (audyt do 3 stron, poprawki wydajności, pomiary przed/po; novopix.uk/pricing/) albo stronę w 5 dni (novopix.uk/website-in-5-days/). Dobierz do wady z `findings` (np. wolne ładowanie = Speed Sprint). Linki z UTM, bez ceny hostingu. Portfolio do podlinkowania: https://claude.ai/artifact/U6qQb916mAa2dUf7Zjhjfy (po udostępnieniu przez właściciela).

## Social media NovoPix
- Metricool marka 8044531 (IG nov_opix, TikTok novopix.studio, LinkedIn; brak Facebooka). Instagram: obraz 12:30 UK + rolka 19:00 UK; TikTok: zdjęcie 12:31 + film 18:30. Linki w opisach z UTM: `?utm_source=<instagram|tiktok|linkedin>&utm_medium=<post|reel|bio>&utm_campaign=<temat-RRRRMMDD>`; zaproszenie „Want a demo of your idea? See novopix.uk”. Tylko prawdziwe dane i ceny z novopix.uk/pricing/. Promocja: do 30 stron za darmo, klient płaci tylko hosting; **nigdy nie podajemy ceny hostingu**.

- **Filmy (od 9.12):** każdy film z lektorem (Kokoro, głos bf_emma) i 30 kl./s; przed planowaniem `ffprobe` (r_frame_rate 30/1) i `volumedetect` (mean_volume powyżej -40 dB). Cisza (-91 dB) albo 15 kl./s = film nie idzie do planu.

## Test ścieżek
- Każda zmiana kończy się przejściem pełnej ścieżki jak nowy klient osobno w EN i PL (wejście, wybór języka, główna akcja, sprawdzenie WYNIKU: pobrany plik, mail, liczby). Pytaj: skąd użytkownik wie, że funkcja istnieje? Makiety i grafiki produktów to prawdziwe zrzuty ekranu.

## Reklamy i posty NovoPix: jakość przed planowaniem (od 1.12)
- **Tekst i grafika w poście muszą mówić o tym samym.** Kartę dobiera się do tekstu (albo odwrotnie); nie rotuj kart niezależnie od opisów. Przed planowaniem pobierz obraz i obejrzyj go (przyciski i adresy w jednej linii, nic nie ucięte).
- **Każdy link do novopix.uk na IG, TikToku i LinkedInie**: pełny `https://`, UTM (`utm_source`, `utm_medium`, `utm_campaign`). IG ma `(link in bio)`, TikTok nie. Bez ceny hostingu.
- **Pierwsza linijka to haczyk z konkretną liczbą** (np. „We are building 30 websites for free. You pay only for hosting.”). Nie obiecuj niczego, co nie jest prawdą (np. „free” bez „you pay only for hosting”).
- Po zaplanowaniu odczytaj każdy post z Metricool i porównaj z planem po treści.

## Praca i raportowanie (zasady właściciela, obowiązują stale)
- Właściciel (Polak, telefon): raporty po polsku, krótko, tylko wyniki. Nie pytaj o zgodę; planujesz, pushujesz i wdrażasz sam, potem krótki raport. Pytaj tylko gdy potrzebne konto, hasło, płatność lub kliknięcie właściciela (jedno zdanie, jeden krok).
- Nowe sesje: Sonnet 5.5, effort low. Jedno zadanie naraz, nigdy dwie sesje na tym samym repo. Bez pętli odpytywania. Przy limicie 5 h ustaw `send_later` i zapisz stan w repo; wszystko ma mieścić się w limicie 5 h.
- **Inicjatywa (decyzja właściciela 10.12, ma pierwszeństwo):** po skończeniu zadania NIE pytaj „co dalej?” ani „zacząć?”. Sam wybierz najbardziej przydatne następne działanie (najpierw to, co daje klientów lub naprawia błąd) i od razu je rób, w granicach limitu. Właścicielowi tylko krótki raport, co zrobione. Pytaj wyłącznie o konto, hasło, płatność lub kliknięcie właściciela. Nowości i ulepszenia (nowe funkcje, treści, poprawki wyglądu, pomysły na klientów) wymyślasz i wdrażasz sam, bez czekania na polecenie właściciela; codziennie co najmniej jedno ulepszenie z liczbą lub dowodem w raporcie.
- **Weryfikacja:** nie ufaj raportom innych sesji. Wynik, który ma trafić do ludzi lub do właściciela, sprawdzasz sam w systemie źródłowym (Metricool `getScheduledPosts`, strona na żywo, plik, przeglądarka 390 i 1280 px). Zanim napiszesz, że coś jest zepsute, podłączone lub działa, sprawdź to realnym wywołaniem; pusta odpowiedź API to nie dowód.
- **W raporcie tylko to, co zrobione i sprawdzone (decyzja właściciela 1.12, ma pierwszeństwo).** Nigdy nie pisz „nie sprawdziłem”, „nie zrobiłem”, „chcesz, sprawdzę” ani list braków: jeśli możesz coś sprawdzić albo zrobić, zrób to przed odpowiedzią i podaj wynik. Przy próbce napisz tylko, co dokładnie sprawdziłeś (np. „dni 9–11.12 w całości”), bez wymieniania reszty. Jedyny wyjątek: coś, co może zrobić wyłącznie właściciel (konto, jego telefon): jedno zdanie, czemu. Nowe narzędzie pomiarowe najpierw testuj na przypadkach o znanym wyniku.
- Zero „na później”: zauważony błąd naprawiasz od razu. Wada przed publikacją = naprawa przed publikacją.
- Repo publiczne: bez sekretów, bez force-push, w commitach NIE dodawaj `Co-Authored-By` z modelem ani `Claude-Session` ani wzmianek o narzędziach.
- Marki osobno: PepSafe, Night, NovoPix/FridgeBite nigdy się nie mieszają.
- **Sesje potomne tylko do długiej produkcji (decyzja właściciela 1.12):** odczyty, kontrole, poprawki postów i małe zmiany w kodzie robisz sam w tej sesji (zlecanie ich innej sesji kosztuje więcej limitu, bo i tak trzeba po niej czytać i poprawiać). Nowa sesja tylko do pracy, która trwa godzinami i wymaga mało czytania po niej: render filmów, 100+ przepisów, duże partie plików.
- **Test sesji potomnej (decyzja właściciela 9.12):** zlecenie budowy czegoś dla ludzi (aplikacja, strona, grafika, posty) zawiera obowiązkowy test pełnej ścieżki jak nowy użytkownik (kilka kroków po kolei: dodaj, kliknij, odłóż, zmień zakładkę, wróć), w 390 i 1280 px, jasny i ciemny, plus obejrzenie zrzutów oczami użytkownika (co rozprasza, zasłania, irytuje). Sam test techniczny (konsola, układ) nie wystarcza. Przed wdrożeniem wynik sesji potomnej sprawdzasz sam tą samą ścieżką.
- **Przed odczytem postów sprawdź, czy tekst, grafika i wideo nie pokazują innej marki** (PepSafe, Night). Marki się nie mieszają.
- **Liczenie wejść z kampanii (od 1.12):** `hit.js` wysyła etykietę `utm_source/utm_medium/utm_campaign` z adresu strony, panel liczy wejścia dziennie. Odczyt: `GET /api/outreach/visits?days=7` z tokenem (`x-outreach-token`). Używaj tego w raportach reklam zamiast zgadywania.
