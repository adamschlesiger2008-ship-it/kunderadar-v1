# Produktionsopdatering for TED-importen

Status 7. december 2026. Godkendelse af en produktionsændring afventes. Den eksisterende planlagte import og Supabase-funktion version 5 er aktive.

## Foretrukken første udrulning: isoleret testfunktion

Installér kandidaten som **en ny, selvstændig funktion** med navnet `ted-import-xml-preview` i samme Supabase-projekt og gatewayindstillingen `verify_jwt=false`. Behold `TED_ENABLE_STAGING_WRITES` fraværende eller `false`. Tilknyt **ingen cron** til testfunktionen, og ændr **ikke** den eksisterende `ted-import` (version 5), dens nøgler, cron eller database. Efter deploy testes kun 403 uden nøgle og en godkendt `POST ?dry_run=receipt` med eksisterende servernøgle. Kontrollér stagingtabel før og efter. Fjern preview-funktionen efter kontrollen eller behold den uden scheduler til senere fejlsøgning. En eventuel senere ændring af den aktive `ted-import` kræver særskilt godkendelse og plan.

Denne variant foretrækkes frem for at erstatte den aktive funktion under den første læsetest, fordi den nye fail-closed-beskyttelse giver HTTP 409 på normale kald og dermed ville afbryde den daglige cron, hvis den aktive funktion blev udskiftet og ikke tilbagerullet inden næste kørsel.

## Første godkendte trin

1. Kontrollér, at CI er grøn på den præcise revision i [PR #1](https://github.com/adamschlesiger2008-ship-it/kunderadar-v1/pull/1). Registrér den aktive versions nummer, konfiguration og pakkefingeraftryk, og bekræft at version 5 stadig er den aktive baseline.
2. Byg den selvstændige Deno-pakke i en tom lokal mappe fra den godkendte revision. Gem hash sammen med revisionsnummeret. Behold `TED_USE_RECEIPT_DEADLINES` fra som standard. **Kritisk særskilt skrivebeskyttelse:** `TED_ENABLE_STAGING_WRITES` skal være fraværende eller `false`. Kun den nøjagtige streng `true` tillader en normal staging-upsert. Brug samme funktionsnavn og eksisterende gatewayindstilling `verify_jwt=false`. Handleren kræver fortsat den eksisterende `ted_import`-nøgle. Bevar nøgler, cron og skema.
3. Efter godkendelse kan pakken installeres mellem planlagte kørsler. **Vigtigt:** Normale ikke-dry-run-kald svarer HTTP 409, mens skriveflaget er fra, så den eksisterende cron vil fejle, hvis kandidaten stadig er aktiv kl. 06.00. Rul derfor tilbage til v5 inden næste planlagte import, eller aftal en separat godkendt driftsplan. Kontrollér et normalt kald uden write-flag kun i et kontrolleret testvindue (forvent 409), og verificér at staging er uændret. Kontrollér først 403 uden nøgle og derefter `POST ?dry_run=receipt` med den eksisterende nøgle. Testkørslen må kun returnere optællinger og skal nå svar uden staging-upsert. Sammenhold sættet med en frisk lokal XML-kørsel ved samme tidspunkt. Bekræft, at stagingtabellens seneste `last_seen_at` er uændret efter testen.
4. Afvent en særskilt beslutning om skriveaktivering. TEDs modtagelsesfelt alene talte 24 allerede erstattede bekendtgørelser som åbne i den målte kohorte. Behold derfor skriveflaget fra, indtil afløste versioner håndteres i den skrivende vej, og samme TED-snapshot har komplet XML-dækning. Aktivér kun `TED_ENABLE_STAGING_WRITES=true` efter særskilt godkendelse. Brug den eksisterende staging-tabel til en kontrolleret første skrivning før en ændring i det offentlige visningsfilter.

Byg og kontrollér kildepakken lokalt med følgende kommandoer. De foretager ingen deploy.

```sh
cd supabase/functions/ted-import
npm ci --ignore-scripts --no-audit --no-fund
npx --yes --package=deno@2.9.6 deno check index.ts audit.ts
npx --yes --package=esbuild@0.27.3 esbuild index.ts --bundle --format=esm --platform=neutral --main-fields=main --legal-comments=inline --outfile=/tmp/kunderadar-ted-import.js
sha256sum /tmp/kunderadar-ted-import.js
```

[Supabase CLI-reference](https://supabase.com/docs/reference/cli/supabase-db-remote) · [Supabase-miljøvariabler](https://supabase.com/docs/guides/functions/secrets)

## Tilbagerulning

- Ved fejl i svartid, autorisation, paginering eller ændringer efter en læsekørsel stoppes udrulningen. Hvis skriveflaget senere er aktiveret, slås det fra først. Genudrul derefter den arkiverede [v5-kilde](../tools/ted_xml/rollback/ted-import-v5.ts) som `ted-import` med samme gatewayindstilling. Supabase opretter et nyt versionsnummer med den tidligere kode.
- SHA-256 for den arkiverede kildefil er `5ec56a9f5bfa7780e3d23d2ecc1c7082ed6742fd4dbe892e82d2f5b7fbf5a382`. Fingeraftrykket for den eksisterende Supabase-pakke er `428362902fb6ac357ae9f82556601529b8c476f341018fa47b29db0c3fa90ef7`.
- Koderulning ændrer ikke allerede skrevne data. Før en senere godkendt ændring af stagingrækkerne tages et begrænset, adgangsbeskyttet før-udtræk for de berørte publikationsnumre. Hvis data skal gendannes, afgrænses gendannelsen til den fejlede kørsels rækker og valideres mod ældre og nyere kørsler, så efterfølgende ændringer bevares. Kør den godkendte normalimport igen og kontrollér optælling og stikprøver.

[Resultater og datadækning](ted-full-comparison-2026-12-07.md)
