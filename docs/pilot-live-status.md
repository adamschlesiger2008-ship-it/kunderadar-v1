# KundeRadar Pilot — 29. december 2026

## Miljøer og grænser
- Produktion: eksisterende hjemmeside og Supabase-projekt. Ingen ændringer til produktion.
- Preview: `kunderadar-redesign-v1` branch på Cloudflare Pages, beskyttet af Cloudflare Access.
- Separat Supabase projekt **KundeRadar Pilot** (eu-central-1), oprettet efter ejerens godkendelse af 0 kr./måned. Ingen data fra produktion er kopieret. Ingen betalt branch, betaling, SMTP-tjeneste eller offentlige udgivelser aktiveret.
- Pilotprojektets URL og publishable key er kun frontend-konfiguration; ingen service role/secret key. Redesignets CSP tillader kun pilot-URL, og ingen redesign-skrivevej bruger produktion.
- Frontend session er memory-only, verificeret via Auth /user, udløber, og ryddes ved logout/sideforladelse. Der er ingen persistent token/cache eller refresh-tokenhåndtering. Det kræver nyt login ved reload.

## Database
Installeret på det separate pilotprojekt:
1. `db/pilot/000_pilot_baseline.sql`: brugertyper, private ejere, virksomhedskatalog, job og kontakt, manuel prøveperiode.
2. De tre tidligere forslag 001–003 i `db/proposed`: atomisk joboprettelse, berigede katalogfelter og virksomhedsoverblik.
3. `db/pilot/004_pilot_actions.sql`: egne opgaver, lukning, relevante kundeopgaver, kontakt på forespørgsel.

SQL-tests i `verify_live.sql` køres kun i isoleret projekt/CI. De anvender syntetiske identiteter uden brugbar Auth-session, inden for rollback. Den første live test bekræftede 0 tilbageværende Auth-brugere, profiler, opslagsdata, kontakt og prøveperioder. Databasens security advisor har kun en INFO om den bevidst lukkede private trial-historik (ingen API-rolle har adgang). Ingen behandling af rigtige kunder før pilotgodkendelse.

### Operatørgodkendelse
Virksomheden vælger kontotype, udfylder profil og kontaktaccept, men er fortsat afventende.
Ejer skal manuelt kontrollere testprofilen og senere CVR. I testprojektet kan ejeren
godkende en specifik testprofil i Supabase Table Editor ved at sætte `approved=true`.
Prøveperioden starter med 336 timer for første godkendelse af CVR; virksomheden
kan ikke selv ændre approved/udløb. Brug ikke rigtige virksomheders CVR eller kontaktdata i testen.
Navn/CVR-ændring eller fjernet kontaktaccept nulstiller godkendelse.
Ved gentagen godkendelse af samme CVR forlænges perioden ikke.

## Brugerrejse
- `redesign/pilot.html`: login med en separat pilotkonto. Mailbekræftelse skal være gennemført. Der anvendes ingen admin-credentials i browseren.
- Privatkonto: opret profil, udfyld opgave og samtykke, se egne opgaver, luk opgave.
- Virksomhed: opret profil, pris, postnummer, kompetencer, Trustpilot-link; manuel godkendelse; adgang til egne dashboarddata og åbne opgaver i virksomhedens branche.
- Kontakt vises kun ved aktivt opslag, kundens accept og godkendt aktiv virksomhed med samme branche. En lukket opgave bliver ikke længere tilgængelig; en tidligere læst kontakt kan ikke gøres ukendt.
- Kataloget i redesign henter anonymt fra den separate pilotdatabase. Ingen ratings opfindes. Fiktive designprofiler har særskilt mærkning.

## Auth og næste nødvendige kontrol
Supabase-standardmail er til teamets adresser, ikke de første 5–10 uafhængige virksomheder.
Opsæt Auth Site URL / redirect allowlist til den beskyttede pilot-side, og kontrollér mailbekræftelse. Selvregistrering er midlertidigt slået fra i frontend, indtil dette er verificeret. Gennemfør den manuelle [pilottest](pilot-manual-test.md) med bekræftede testkonti.
Ejeren kan bruge sin team-mail, eller efter godkendelse manuelt oprette disponibel testkonto via
Supabase Authentication > Users. Brug testpassword og fiktive testkontaktoplysninger; del ikke adgangskoder.
En rigtig mailtjeneste/SMTP skal vurderes separat, før eksterne pilotvirksomheder inviteres.
Automatiske browsertests bruger en mock-API (ingen eksterne mailer eller produktion).
Den live SQL test tester de faktiske RLS-politikker, men er ikke en reel browser-Auth-session.
Den live REST smoke tester kun katalog og offentlige Auth-settings, ikke signup/login.

## Ekstra sikkerhed og TED
- Migration 005 er installeret på pilotprojektet: privatkunden kan frivilligt slette egne lukkede opgaver med kontaktdata; ingen automatisk sletning.
- Offentlige TED-udbud har en ny, tom, server-side tabel, hvor kun gennemgåede, udløbsaktive udbud i godkendte virksomheders branche er synlige. Eksisterende produktionens TED-feed er ikke kopieret eller frigivet. Operatør skal godkende/importere data separat.
- Kontakt- og udbudstest blev kørt under rolle- og identitetsskift og rullet tilbage.

## Offline TED-godkendelseskø
`node scripts/prepare-pilot-tenders.mjs` analyserer repositoryets eksisterende offentlige TED-snapshot og viser kun samlet antal kandidater/afvisninger. En valgfri `--output` laver en lokal pending-review-fil (uden at overskrive en eksisterende fil). Ingen databaseforbindelse. Hver kandidat kræver verificering af officiel, præcis deadline, udbuddets status og branche; kategorier er forslag, ikke godkendelse. Dato alene bliver aldrig omdannet til et opfundet klokkeslæt. Ingen import eller frigivelse til pilotprojektet er udført.
