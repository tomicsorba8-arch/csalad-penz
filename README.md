# Családi pénz – v1

Telefonra telepíthető web-app a család pénzmozgásaihoz: a készpénzes fiók, a kártyás költések (banki CSV) és a busz cég napi bevételei.

## Szerepek
- **Család** (3 saját telefon): mindent lát. Az **első regisztráló automatikusan Család** lesz (admin), a többieket ő hagyja jóvá a *Több* lapon.
- **Sofőr** (2 busztelefon): csak a saját napi bevételét írja be és látja; a **Költségek** mezőbe írja, mire költött (pl. tankolás, parkolás).
- **Nincs belépés**: friss regisztráció, amíg jóvá nem hagyják.

## Mit tud
- **Főoldal:** mennyinek kellene a fiókban lennie, *− Kivettem* / *+ Betettem* gomb (kivételnél kötelező, hogy mire; a kivett pénz mindig a családé, betételnél választható: iroda / család / busz cég), *Megszámoltam a fiókot* → kimutatja a hiányt vagy a többletet, és onnan számol tovább. Havi bejött/kiment, mire ment el a legtöbb.
- **Tételek:** minden mozgás havi bontásban, szűrők (forrás, kié: család / iroda / busz cég), szerkesztés, törlés.
- **Busz:** a sofőrök beírásai, sofőrönkénti összeg, *Átvettem* gomb → a pénz bekerül a fiókba a Busz cég nevére.
- **Bank:** Banca Transilvania és Revolut CSV import, az oszlopokat magától felismeri, a kategóriát tippeli (Kaufland → élelmiszer, OMV → üzemanyag…), a saját számlák közti átutalásokat kipipálatlanul hagyja, és duplán nem visz be semmit. **14 naponta figyelmeztet**, hogy ideje feltölteni.
- **Több:** felhasználók jóváhagyása, minden tétel letöltése CSV-ben (Excelhez).

## Technika
- Felület: `index.html`, `app.js`, `csv.js`, `stilus.css` – nincs build, sima statikus fájlok.
- Adat és belépés: Supabase, projekt `csalad-penz` (zucc szervezet, EU-Írország). Táblák és jogosultságok: `supabase/schema.sql` (minden táblán RLS).
- A `app.js`-ben lévő `sb_publishable_…` kulcs nyilvános kulcs, ez rendben van – az adatot a belépés + RLS védi.

## Tesztelés helyben
`.claude/launch.json` → `csalad-penz` szerver (port 5185).
- `http://localhost:5185/` – a valódi app (valódi adatbázissal).
- `http://localhost:5185/teszt/demo.html` – kamu adatokkal, belépés nélkül (`?szerep=sofor` a sofőrnézethez). A `teszt/` mappa csak ehhez kell, nem kell feltölteni.
