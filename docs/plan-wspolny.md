# Jeden plan i jedne wytyczne (od 3.12.2026)

Dwie sesje, jeden plan. Sesja główna 2 wykonuje, sesja główna sprawdza **tą samą listą**. Nikt nie ma własnych reguł ani własnego zakresu dni.

## Zakres (wspólny): 3–15.12.2026, wszystkie marki, pełna liczba postów
| Marka | Metricool | Sieci |
|---|---|---|
| PepSafe | 7506075 | Instagram, Facebook, TikTok, YouTube |
| Night | 7593858 | TikTok, Instagram, YouTube |
| NovoPix | 8044531 | Instagram, TikTok, LinkedIn |

Plan 16–22.12: wtorek 8.12, ta sama liczba postów co dziś.

## Lista kontrolna (każdy post, każdy dzień)
1. Marka: tekst, grafika i wideo nie pokazują innej marki.
2. Sieci zgodne z tabelą; filmy (rolki) PepSafe idą też na TikTok i YouTube Shorts, filmy Night też na YouTube Shorts; karty i story tylko IG/FB.
3. Linki: pełny `https://`, UTM (`utm_source`, `utm_medium`, `utm_campaign`) wszędzie, gdzie jest link do novopix.uk; IG „(link in bio)”, TikTok nie.
4. Pierwsza linijka NovoPix: haczyk z konkretną liczbą. PepSafe: fakt/ciekawostka. Night: urwane zdanie + pytanie A/B.
5. Tekst i grafika mówią o tym samym; obraz obejrzany (nic nie ucięte).
6. Nigdy cena hostingu; „free” tylko z „you pay only for hosting”.
7. PepSafe: opis kończy „More at pepsafe.info” i `#pepsafe`, pierwszy komentarz standardowy; Night: 5 hashtagów, bez firstCommentText na IG.
8. Brak ERROR, duplikatów, pustych okien, uciętych opisów.

## Automatyczna kontrola
`node tools/audit-posts.cjs <novopix|pepsafe|night> <plik.json>` sprawdza mechanicznie punkty 1–3, 4 (liczba w haku), 6, 7 (plik = odpowiedź `getScheduledPosts` zapisana do JSON). Kod 1 = są błędy. `--selftest` = same PASS. Uruchamiaj przed i po każdym planowaniu; zielony wynik nie zastępuje oglądania obrazu (pkt 5).

9. Lektor (`vo`) i napisy na filmie podlegają tym samym regułom co opis (np. brak „tell/ask your doctor”). Po zmianie tekstu: `node tiktok/make.js`, push mp4 do repo PepSafe, nowy URL w Metricool.

10. **Zmiana zasad PepSafe/Night (decyzja właściciela 11.12, od wtorkowej paczki 16.12):** karta PepSafe = DWA posty w jednym kroku (FB POST 11:30/17:30/22:30 i IG POST 14:30/20:30/21:30); rolki o lekach bez TikToka, TikTok tylko ciekawostki bez nazw leków (max 2/dzień); Night: 3 sloty dziennie (TikTok+YouTube i osobny IG REEL); paczka PepSafe jest skończona dopiero, gdy `python3 tools/plan-check.py` na cały nowy tydzień zwraca kod 0 (wpisz „plan-check: kod 0” w raporcie). Przed startem paczki: `git fetch origin main` i fast-forward we wszystkich repo.

## Podział
- **Sesja główna 2:** poprawia i uzupełnia posty według listy, wpisuje wynik do tabeli niżej.
- **Sesja główna:** czyta w `getScheduledPosts` te same dni tą samą listą i potwierdza lub zgłasza.
- **Każda nowa reguła:** dopisz ją tutaj i od razu sprawdź wszystkie dni 3–15.12.

## Wytyczne działania (decyzja właściciela 4.12: rozwiązania, nie liczby)
1. **Przed planowaniem:** `tools/audit-posts.cjs` na każdym dniu; obraz obejrzany; dopiero potem zapis w Metricool.
2. **Po każdej nowej regule:** natychmiast przejrzyj wszystkie zaplanowane dni 3–15.12 (nie wybrany zakres) i popraw.
3. **Wideo:** lektor i napisy na filmie podlegają tym samym regułom co opis.
4. **Odpowiedzi od firm:** codziennie rano `POST /api/outreach/ai-check`; każda rezygnacja ("no thanks", "not interested", "stop") od razu przez `POST /api/outreach/suppress`; reszta odpowiedzi do właściciela w jednym zdaniu z propozycją odpowiedzi.
5. **Oferty:** szablon z `docs/handover-sesja-glowna.md` sekcja 5, promocja w pierwszym mailu, cen nie podnosimy.
6. **Raport do właściciela:** maks. 5 linijek: co zmieniło się na lepsze, co naprawione, co musi zrobić właściciel (jeśli coś). Bez tabel liczb, chyba że właściciel o nie poprosi.
7. **Znaleziony błąd:** napraw i dopisz regułę tak, żeby się nie powtórzył (narzędzie, lista kontrolna albo CLAUDE.md), nie tylko poprawka jednego posta.

## Stan (aktualizuj po każdej zmianie)
| Dzień | NovoPix | PepSafe | Night |
|---|---|---|---|
| 3.12 | linki, UTM, haki poprawione (pkt 3, 4, 6) | rolki: TikTok+YouTube dodane, PENDING | YouTube dodany, PENDING |
| 4–5.12 | linki, UTM, haki poprawione | rolki: TikTok+YouTube dodane | YouTube dodany |
| 6–8.12 | linki, UTM poprawione (IG/TikTok); LinkedIn i „free” już poprawne | rolki: TikTok+YouTube dodane | YouTube dodany |
| 9–15.12 | haki z liczbą poprawione (IG/TikTok) | rolki: TikTok+YouTube dodane | YouTube dodany |
| 16–22.12 | 8.12: 49 postów (7/dzień: IG, TikTok, LinkedIn, rolki IG+TikTok) zaplanowane jako kopie 9–15.12 z nowymi UTM; PENDING | zlecone sesji potomnej 8.12 (10–11/dzień) | zlecone sesji potomnej 8.12 (6/dzień) |

Stan z 3.12 06:30 UTC. Wszystkie zmiany odczytane z odpowiedzi Metricool (PENDING). Pkt 5 (obejrzenie obrazów) i pkt 1 (obca marka) wykonuje sesja główna 2 w następnym przejściu; wynik wpisać tu.

3.12 06:30 UTC: PepSafe fraza „doctor/pharmacist” usunięta z opisów 12 postów i z lektora/napisów 3 filmów (4.12, 5.12, 10.12; nowe mp4 wgrane do Metricool, PENDING). Pozostałe filmy GLP-1 3–15.12 nie miały frazy w slajdach ani lektorze (sprawdzone po post.json).
