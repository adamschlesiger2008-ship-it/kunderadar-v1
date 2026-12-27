# TED XML-batch og frigivelse

Opgave [#2](https://github.com/adamschlesiger2008-ship-it/kunderadar-v1/issues/2) forbereder en selvstændig batch til TED. Den daglige `ted-import` version 5 og det offentlige feed via `data/opportunities.json` er fortsat de aktive veje.

## Kør og genoptag batchen

```sh
python3 tools/ted_xml/collect_snapshot.py ./ted-checkpoint --xml-cache ./ted-cache --max-downloads 260
cd supabase/functions/ted-import
npm ci --ignore-scripts --no-audit --no-fund
npx --yes --package=deno@2.9.6 deno run --allow-read=../../../ted-checkpoint,../../../ted-cache batch.ts ../../../ted-checkpoint/search.json ../../../ted-cache > ../../../ted-checkpoint/report.json
```

Gentag indsamlingen med samme mappe for at genoptage det frosne `search.json`. Brug en ny checkpointmappe til næste tidspunkt, med samme XML-cache. Færdige filer flyttes atomisk til cachen. Indsamlingen rapporterer genbrug, nye filer, udskudte downloads, fejl og HTTP 429. Ved bulk-opstart kan officielle dags- eller månedsarkiver leveres via `--archives`. Indsamleren henter kun de manglende ID'er bagefter. En korrumperet cachefil fremgår af auditrapporten og kan flyttes ud af cachen før næste forsøg.

Det manuelle GitHub-workflow `TED XML batch audit` gemmer den offentlige cache og afleverer snapshot, indsamlingsmålinger og audit som syvdages artefakt. Kolde kørsler begrænses til 260 nye dokumenter pr. gang, så delresultater og cache kan gemmes. Workflowet kræver ingen Supabase-nøgler. Den manuelle GitHub-start bliver tilgængelig, når workflowet findes på standardgrenen. Kommandoerne ovenfor kan bruges fra udviklingsgrenen med det samme. En køreplan til batchen afventer produktionsgodkendelse.

Collectorens fire arbejdere deler pacing og backoff. TED Search API hentes med 250 resultater pr. side og pagineringen valideres. Cachen genbruger XML for stabile publikationsnumre. Driftsestimatet forudsætter standard-runners i det offentlige repository og den eksisterende Supabase-plan, så der kræves ingen nye abonnementer. [TEDs fair usage](https://ted.europa.eu/en/news/fair-usage-policy-on-ted) · [TED Search API](https://docs.ted.europa.eu/ODS/latest/reuse/search-api.html) · [GitHub Actions-priser](https://docs.github.com/en/actions/concepts/billing-and-usage)

## Kontrol på det fulde TED-søgsmål

Ved et nyt frosset tidspunkt 7. december 2026 kl. 22.26 dansk tid gav kontrolkohorten de samme 319 publikationsnumre som den tidligere fulde XML-måling. Alle 824 kontrolpublikationer fandtes i cachen. Det gamle fristfelt talte 84, og TEDs modtagelsesfelt talte 343. Kandidatlisten er mere konservativ end fristoptællingen, fordi den kræver en fremtidig frist og dansk udførelsessted på samme lot.

De fem søgninger gav henholdsvis 824 ACTIVE, 1.026 ALL, 55 med dansk ordregiver uden dansk udførelsessted, 246 ældre danske udførelsesstedskandidater og 17 ældre ordregiverkandidater. Efter overlap var der 1.344 unikke publikationer. Søgekald tog cirka 50 sekunder samlet i denne kørsel. [Tidligere sammenligning](ted-full-comparison-2026-12-07.md)

| Kontrol | Resultat |
| --- | ---: |
| XML hentet og hashet | 1.280 af 1.344 |
| eForms XML valideret | 1.261 |
| Dansk udførelsessted og fremtidig frist på samme lot | 463 |
| Heraf fundet før 90-dagesgrænsen | 145 |
| Separate ordregiverkandidater | 29 |
| Kendte afløste publikationer på tværs af kohorter | 135 |
| Foreslåede operationer valideret med SELECT mod Supabase | 496 af 496 |
| Dublerede nøgler i skriveplanen | 0 |

De 496 operationer bestod af 144 forslag til indsættelse, 319 opdateringer og 33 fjernelser af frister på afløste stagingrækker. Alle eksisterende stagingrækker havde status `pending`, og den foreslåede synlighedsliste var tom. Alle 893 stagingrækker havde samme fingeraftryk før og efter kontrollen. Den lokale XML-læsning, hashing og sammenligning tog cirka 3 sekunder for 75 MB XML og brugte 300 MiB proces-RSS. Et tidligere indsamlingstrin havde mindst 20 HTTP 429. Den særskilte ældre ordregiverkørsel hentede 17 filer på 78 sekunder med to HTTP 429.

**Frigivelsesstatus er blokeret.** 19 hentede TEDXML-filer fra det gamle format har dokumenterede frister, men deres rettelser kunne ikke afstemmes automatisk. Yderligere 64 publikationer fra 2017–2022 mangler XML i den lokale cache efter gentagne begrænsninger fra TED. Hele den eksisterende kontrolkohorte og den ældre ordregiverkohorte er dækket; manglerne ligger i den udvidede ældre udførelsesstedskohorte. Fortsæt fra checkpoint ved en bredere legacy-frigivelse. En afgrænset frigivelse af eForms med legacy i manuel vurdering kræver en særskilt produktionsbeslutning.

De tre øvrige modstridende land/NUTS-par i auditten var `688507-2026`, `689107-2026` og `763538-2026`. Deres modstridende lot havde ingen fremtidig XML-frist på måletidspunktet.

GitHub Actions-kørslen på dokumentationsrevision `5ecd94c` sluttede med `startup_failure` og ingen jobs. Den næste koderevision gennemførte Python, Deno og bundletrin. [Tidligere startfejl](https://github.com/adamschlesiger2008-ship-it/kunderadar-v1/actions/runs/47899533440) · [Grøn batch-CI](https://github.com/adamschlesiger2008-ship-it/kunderadar-v1/actions/runs/47924142856)

## Kriterier for kandidatlisten

- En optælling uden fristfilter gav 4.378 ældre ACTIVE-resultater med dansk udførelsessted og 479 ældre ACTIVE-resultater med dansk ordregiver. Batchen prioriterer de henholdsvis 246 og 17 med indekseret fremtidig modtagelsesfrist. Det sparer tusindvis af hentninger pr. opstart, og et ældre opslag med mangelfuld fristindeksering kan stadig kræve bredere XML-indsamling.
- Den oprindelige 90-dageskohorte er kontrolgrundlaget. Ældre kandidater findes via `deadline-receipt-request >= måledato` uden nedre publikationsgrænse, både for dansk udførelsessted og for dansk ordregiver. Det udvidede vindue er stadig afhængigt af TEDs indeksering og ACTIVE-scope. Nationale opslag uden for TED kræver en anden kilde.
- Hver åbning kræver en fremtidig XML-frist på et konkret lot. Tilbud, deltagelse og interesse opbevares særskilt i rapporten. CPV og NUTS knyttes til det samme lot som fristen. Dansk ordregiver uden struktureret udførelsessted er en separat kandidatliste. Eksplicit udland eller modstridende land og dansk NUTS får ingen automatisk Danmark-placering.
- Afløste UUID/versioner undertrykkes. Publikationer, som kun findes i ALL-kohorten, kan bidrage med rettelsesbevis, men kan ikke blive åbne kandidater. Manglende, ugyldigt og uafklaret ældre XML ender i rapporten. F02/F05-frister fra ældre XML vises som revisionsbevis, fordi F14-ændringer kræver egen kontrol. Et eForms-link til en tidligere TEDXML-publikation er heller ikke i sig selv bevis for afløst version. [TED om tidligere publikationer](https://docs.ted.europa.eu/eforms/1.15/schema/all-in-one.html) Batchen fejler lukket ved manglende XML-dækning eller dubleret identitet.
- **810013-2026** har land FRA sammen med DKZZZ i en leveringsadresse. Den skal holdes ude af automatisk Danmark-match. Se de konkrete lot og land/NUTS-par i auditrapporten. [TED XML](https://ted.europa.eu/en/notice/810013-2026/xml)

## Klargøring og tilbagerulning

`batch.ts` accepterer et lokalt, adgangsbegrænset før-udtræk fra `kr_ted_notices` som valgfrit tredje argument. Formatet er `{count, rows}` med `publication_number`, `first_seen_at`, `last_seen_at`, `review_status`, `deadlines` og `cpv_codes`. Fravær af baseline giver ingen operationer. Ingen GitHub-artefakter skal indeholde en produktionsbaseline.

Skema og forventede før-værdier kan kontrolleres med en ren SELECT. Generér den med
`python3 tools/ted_xml/check_staging_plan.py ted-checkpoint/report.json`, og kør resultatet via et skrivebeskyttet databaseværktøj. Sammenhold `checked`, `valid` og `duplicate_keys` før en beslutning.

Planen bruger det eksisterende primærnøgleformat ved opdatering, også for indledende nuller. Nye rækker er `pending`. Opdateringer ændrer kun frister og CPV. En verificeret rettelse kan tømme fristerne for den afløste version og bevarer den tidligere revisionsstatus. Eksisterende `first_seen_at`, `last_seen_at`, `raw_notice` og revisionsstatus forbliver uændret. Databaseobservationen af 19 eksisterende rækker med `first_seen_at > last_seen_at` er forenelig med, at v5 bruger starttidspunktet som `last_seen_at` og databasen tidsstempler den senere indsættelse.

1. Før godkendelse skal den udvidede XML-dækning og uafklarede rettelser kontrolleres. Genberegn planen mod et friskt, konsistent før-udtræk og frosset TED-snapshot. En rød frigivelsesstatus blokerer alle operationer.
2. Ved særskilt godkendelse skal den kommende udfører holde en transaktion og kontrollere det forventede før-billede, inklusive tidsstempler, review-status, frister og CPV. Kontrollér også normaliserede primærnøgler mod samtidige indsættelser. Rul hele transaktionen tilbage ved mismatch. Gem et adgangsbegrænset før- og efter-billede samt idempotens-ID. Denne batch producerer planen, og der er ingen databaseudfører eller aktiveret produktionsplan i ændringen. Et skift til samme stagingtabel kræver et aftalt overdragelsesvindue. V5 kan ellers genindsætte de gamle frister og nulstille review-status ved næste import. Hold den godkendte XML-synlighed isoleret fra v5, indtil overdragelsen er gennemført.
3. En senere godkendt aktiv læsevej skal kræve medlemskab i den seneste godkendte snapshots synlighedsliste, fortsat `verified` og en fremtidig lotfrist ved selve opslaget. Efter `validUntil` (26 timer) må listen ikke bruges som aktivt feed. En historisk stagingrække bliver derved ikke aktiv alene på grund af en tidligere frist. Den nuværende webklient læser den statiske JSON-fil, så en overgang til listen kræver en særskilt klient-/feedændring.
4. Afbryd en senere publicering ved afvigelser, og skift feltvisningen til den sidste fortsat gyldige, godkendte XML-liste. Gendan kun rækker, der matcher den fejlede kørsels forventede efter-billede. Fjern kun indsættelser fra den konkrete kørsel, hvis de stadig er uændrede. Hvis der ikke findes en gyldig liste, skal XML-visningen være tom indtil ny validering. Et produktionsskift af v5 kræver separat køreplan. [Tidligere rollback-plan](ted-production-release.md)

## Afgrænset intern eForms-gennemgang (udviklingsgren)

Batchrapporten adskiller `coverage.legacyManualReview` (XML med valideret
legacy-identitet) fra `coverage.unresolvedXml` (manglende, ugyldig eller
uafklaret XML). Publikationsår eller en fejltekst er ikke bevis for legacy.
`eformsReview` er en intern gennemgangsliste; den indeholder kandidat-ID'er,
når søgekohorterne, de moderne XML-filer, identiteter og geografien er
tilstrækkeligt kontrolleret. Ingen kundepublicering følger af denne liste.
En manuelt ekskluderet stagingrække indgår ikke i listen, hvis en baseline er
tilgængelig. Uden baseline er listen kun en kandidatgennemgang.

Ukendte XML-filer blokerer fortsat denne gennemgang, og bekræftet legacy
blokerer fortsat den fulde skriveplan. `eformsReview.productionReady` er
altid falsk. `writePlan.visibility` er tom, når den fulde plan er blokeret,
selv hvis en eksisterende stagingrække er verificeret. En ny afgrænset
produktionsbeslutning kræver en frisk måling, vurdering af rettelser på tværs
af formater, en stagingbaseline og særskilt godkendelse af enhver skrivning.

## Officielle TED-arkiver, kontrol 27. december 2026

`tools/ted_xml/fetch_archives.py` planlægger pakkefiler ud fra det frosne
søgesnapshot, den eksisterende XML-cache og officielle OJS-kalendere.
Planlægning (standard) foretager ingen netværkskald. For afsluttede måneder
med mindst 100 manglende ID'er vælges en månedspakke; ellers vælges en dagspakke
ved mindst fem manglende ID'er på en kendt udgivelsesdato. Tærsklerne kan ændres.
En ukendt udgivelsesdato bliver ikke gættet. `--execute` henter og udtrækker
maksimalt det valgte antal pakker med to samtidige downloads, et loft på
650 MB pr. pakke som standard og stop for nye downloads ved HTTP 429.
Kun hele downloads med gzip-signatur flyttes til det endelige arkivnavn; den
efterfølgende XML-audit kontrollerer dokumenternes identitet, format og frister.
Et ødelagt eksisterende arkiv fjernes manuelt, før hentningen gentages.

Eksempel (kør fra repositoryroden, i en lokal mappe uden produktionsnøgler):

```sh
mkdir -p ted-archives
curl --fail --location --max-time 30 --max-filesize 1000000 \
  https://ted.europa.eu/en/release-calendar/-/download/file/CSV/2026 \
  -o ted-archives/release-2026.csv
python3 tools/ted_xml/fetch_archives.py ted-checkpoint/search.json \
  --xml-cache ted-cache --archives ted-archives \
  --calendar ted-archives/release-2026.csv
# Tilføj --execute efter gennemgang af planen.
# Tilføj flere --calendar argumenter for de nødvendige år.
# Hent resterende spredte ID'er i begrænsede batchkørsler med collect_snapshot.py.
```

[Officielle pakkelinks](https://docs.ted.europa.eu/ODS/latest/reuse/download-direct.html)
· [Udgivelseskalender](https://docs.ted.europa.eu/ODS/latest/reuse/calendar.html)
· [Fair usage](https://ted.europa.eu/en/news/fair-usage-policy-on-ted).

Friskt snapshot 27. december kl. 12.45 dansk tid (UTC 11:45:28),
SHA-256 `d9d016a71ea819946466cedfb73a6316dc32505cb2db925c84df236626720aa8`.
Ni enkeltfiler var cachet fra den første stikprøve. Oktober og november
gav 360 nye XML-filer hver; 23 dagspakker gav yderligere 372, og den sidste
dagspakke (24. december) gav én. Ingen pakkefejl i den gennemførte
23-pakkekørsel. Der blev ikke hentet produktionsbaseline eller skrevet til
Supabase. Arkiver og XML-cache er lokale arbejdsdata og er ikke committed.

| Kontrol | Resultat |
| --- | ---: |
| Unikke publikationer | 1.352 |
| XML valideret | 1.102 |
| Oprindelig ACTIVE-kohorte med XML | 834 af 834 |
| Aktiv kohorte, gammel API-frist | 117 |
| Aktiv kohorte, modtagelsesfelt | 368 |
| Aktiv kohorte, XML-valideret frist | 350 |
| Interne kandidater med dansk udførelsessted og fremtidig frist | 372 |
| Separate ordregiverkandidater | 17 |
| Afløste publikationer i det læste sæt | 110 |
| Uafklarede XML-filer | 250 |
| Skriveoperationer / foreslået kundesynlighed | 0 / 0 |

Frigivelse er fortsat blokeret: 235 af de manglende ID'er ligger i den
ældre udførelsesstedskohorte og 15 i den ældre ordregiverkohorte. De må
ikke klassificeres som legacy alene ud fra dato. Interne kandidatoptællinger
kan falde eller stige efter komplet rettelses- og XML-kontrol.

## Fuld dækning og stagingvalidering, 27. december 2026

Samme frosne snapshot blev genoptaget uden ny søgning. 14 ældre dagspakker
gav 58 filer, den tidsbegrænsede direkte kørsel gav 45 filer før timeout,
50 dagspakker gav 67 og 80 dagspakker gav de sidste 80. Alle de gennemførte
pakkekørsler rapporterede nul pakkefejl. Cachen indeholder præcis de 1.352
ønskede publikationsnøgler uden ekstra filer.

Ti hentede 2017/2018-XML-filer anvendte historiske navnerum, som den
hidtidige parser ikke kendte: `http://formex.publications.europa.eu/ted/schema/export/R2.0.9.S01.E01`
og `ted/R2.0.9.S02/publication`. De er nu snævert accepteret for
legacy-identitetskontrol efter match af det faktiske NO_DOC_OJS mod
publikationsnummeret. Ukendt eller efterlignet navnerum afvises fortsat.
De klassificeres ikke som eForms og indgår ikke som nye skriveoperationer.
[Officielt TED-schemaarkiv](https://docs.ted.europa.eu/ODS/latest/reuse/ftp.html).

| Slutkontrol | Resultat |
| --- | ---: |
| Hentede dokumenter | 1.352 / 1.352 |
| eForms XML valideret | 1.269 |
| Legacy-identitet valideret til manuel vurdering | 83 |
| Uafklaret XML | 0 |
| ACTIVE-kohorte, XML-dækning | 834 / 834 |
| Aktiv kohorte, gammel API-frist | 117 |
| Aktiv kohorte, XML-valideret frist | 350 |
| Interne eForms-kandidater | 506 |
| Separate ordregiverkandidater | 30 |
| Afløste publikationer | 131 |
| Stagingbaseline | 979, alle pending |
| Bekræftet legacy i stagingbaseline | 0 |
| Foreslåede indsættelser / opdateringer / fristsuppressioner | 274 / 230 / 38 |
| SELECT-validerede forslag | 542 / 542 |
| Dublerede normaliserede nøgler | 0 |
| Anvendte operationer / kundesynlighed | 0 / 0 |

Supabase-forbindelsen fungerede igen. Baseline blev hentet med kun de
nødvendige stagingkolonner, pagineret og gemt lokalt med begrænsede
filrettigheder. Før- og efterfingeraftryk af alle 979 komplette stagingrækker
var identiske. Den foreløbige plan på 443 forslag bestod SELECT-validering;
den endelige plan på 542 forslag bestod på samme måde. De ti nye
legacy-klassifikationer ændrede ikke én eneste operation i den allerede
SELECT-validerede plan. En global normaliseret dubletkontrol gav nul.

`eformsReview.readyForManualReview=true` med 506 interne ID'er og ingen
blokerende ukendte XML-filer. `eformsReview.productionReady=false`, og den
fulde `writePlan.releaseReady=false` bevares, fordi de 83 legacy-dokumenters
rettelseshistorik ikke er automatisk afstemt. Ingen legacy-ID'er findes i
stagingbaseline, og ingen kunder får nye data ved denne læsetest.
De 82 legacy-frister er udelukkende revisionsbeviser, ikke aktive matches.

**Næste trin, endnu ikke godkendt til udførelse:** afgrænset eForms-only
stagingplan med eksplicit legacy-undtagelse; gennemgå rettelser og
skrivebeskyttelse, forbered en transaktion der afviser ændret baseline og
bevarer review-status, og test tilbagerulning uden live-skrivning.
Den aktuelle frosne skriveplan udløber 28. december kl. 14.45 dansk tid;
før enhver eventuel skrivning skal en ny, aktuel baseline og ny
validering foreligge. Daglig import, offentlig feed, kundedata,
alarmer og betaling forbliver uændrede.

Se også [skrivebeskyttet Supabase-kontrol](supabase-readonly-check-2026-12-27.md).
