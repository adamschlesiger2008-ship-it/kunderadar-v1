# Pilot: sikker oprettelse af kundeopgaver
Status: **forslag fra 28. december. Den 29. december blev disse installeret og testet i det separate KundeRadar Pilot-projekt, aldrig i produktion.** Se [pilot-live-status.md](pilot-live-status.md).

## Brugerrejse
1. Privatkunde logger ind på sin egen konto.
2. Vælger branche, skriver opgavens titel, beskrivelse og by/postnummer.
3. Forhåndsvisning: ingen præcis adresse, telefon eller e-mail i de offentlige tekstfelter.
4. Frivillig, særskilt accept før offentliggørelse: “Jeg ønsker at blive kontaktet
   om denne opgave. Godkendte virksomheder med aktiv adgang på KundeRadar kan se
   mit angivne telefonnummer og en eventuel e-mail, mens opgaven er offentliggjort.
   Jeg kan lukke opgaven igen.” Afvisning må ikke sende eller oprette opslag.
5. Opgave og kontakt gemmes atomisk via kr_publish_job_v1. Den samme request-id
   anvendes ved gentagelse af et identisk forsøg; ændringer eller et nyt opslag
   får ny id. Ingen kontaktfelter i log, URL eller localStorage.
6. Kunde kan lukke opgaven; tidligere offentliggjorte kontaktoplysninger kan ikke
   gøres ukendte for virksomheder, der allerede har læst dem.
7. Kun godkendte virksomheder med aktiv adgang skal kunne læse åbne opgaver og
   tilhørende kontaktdata. Anonym, anden privatkunde, ikke-godkendt og udløbet
   virksomhed er blokeret af eksisterende RLS. En præcis adresse vises aldrig.

## Teknik og release
- Forslagets SECURITY INVOKER-funktion bruger den eksisterende brugeridentitet,
  tabeller, adgangsregler og transaktion. Den giver ikke mere adgang end RLS.
- Eksisterende direkte API-kald kan stadig bruges. Forslaget alene erstatter
  derfor ikke al klientvalidering, misbrugsbeskyttelse, eller alle gamle skriveveje.
  Den redesignede formular er fortsat en lokal kladde, indtil vi er klar til at forbinde den.
- Før installation: gennemgå mod de aktuelle policies og grants, kør SQL-tests
  mod en separat database og derefter to/tre rigtige testkonti (kunde A,
  kunde B, udløbet/aktiv virksomhed). Ingen produktionsdata i tests.
- Testene bruger fiktive UUID'er, telefon/e-mail samt en disponibel PostgreSQL
  service i GitHub Actions. RLS-fixturen ligner eksisterende relevante regler,
  men er ikke et fuldt dump af Supabase og erstatter ikke en integrationstest.
- Kontaktoplysninger lagres separat. Opgavens fritekst kan stadig indeholde
  personoplysninger hvis brugeren indtaster dem; vis tydelig vejledning og beslut
  moderation/pris og datalivscyklus før offentlig pilot.
- Verificeret CVR, reelle bedømmelser, prøveadgang og Stripe kræver egne
  server-side testforløb. En manuel godkendelse er ikke et dokumenteret CVR-tjek.

## Pilotens færdigkriterier
- Login: adskilte kontoer og logout, ingen genbrug af privat cache.
- Katalog: ægte, aktiv godkendt profil, korrekt branche/by/pris og tydelig kildemærkning.
- Opgaver: atomisk oprettelse, lukning, ejerskab og samtykke; ingen videregivelse til inaktive.
- Virksomheder: én 14-dages introduktionsprøve per verificeret CVR, ingen kortoplysninger.
- Priser: 299 kr./md. ekskl. moms i pilot; checkout senere i Stripe test mode.
- TED: data fra godkendt, frisk pipeline; kun aktive virksomheders adgang.
- Før offentliggørelse: ejer godkender visuelt, sikkerhedstests, build og rollback.

## Virksomhedssøgning og introduktionsperiode
Den eksisterende database har allerede en server-side 14-dages prøveperiode,
som startes ved godkendelse af en virksomhedsprofil. Den har privat historik
pr. CVR, og en virksomhed kan ikke selv ændre sin godkendelse eller udløbsdato.
Identitetsændringer (CVR/navn) nulstiller eksisterende godkendelse; gennemgå
brugere i testmiljø, og integrér ikke betaling før omgodkendelse og
abonnementsfornyelse er testet. CVR-verifikation udføres i starten manuelt.

Det separate forslag 002 tilføjer valgfrit postnummer, vejledende timepris inkl.
moms, prisnote og et virksomhedsoplyst link til Trustpilot. Ingen score eller
anmeldelser kopieres. Den nye offentlige projektion med RLS udelader ejer-ID,
og anonym direkte læseadgang til ejer-ID/CVR fjernes, mens den gamle
katalogforespørgsel stadig kan bruges. Autentificerede ejerflows bevares;
en fuld opdeling af deres tabeladgang er et senere sikkerhedsarbejde.

Frontend er forberedt til projektionen, men ENRICHED_DIRECTORY_ENABLED er
fortsat false: aktivér først efter en rigtig testmigration. Ingen ny pris
eller geografi optræder på virkelige profiler, medmindre virksomheden oplyser
den. Et prisestimat er ikke et tilbud. Et Trustpilot-link er ikke en
verificeret bedømmelse. Der er endnu ingen beregnet afstand. Virksomhedernes
redigering af disse felter skal kobles til kontosiden efter bekræftet migration.

## Rigtigt virksomhedsoverblik (forberedt, endnu ikke tilsluttet)
Forslag 003 giver en eksisterende autentificeret virksomhed præcis sin egen
profilstatus, udløbsdato og antal åbne, samtykkede kundeopgaver i egen branche
på landsplan. Inaktive/ikke-godkendte virksomheder får 0 opgaver, privatpersoner
får ingen virksomhedsdata, og anonyme kan ikke kalde funktionen. Der returneres
ingen kunde-ID'er eller kontaktoplysninger via dashboard. Profilvisninger,
henvendelser og bedømmelser er stadig uindførte og forbliver ukendte i adapteren.
SDK-adapteren tager en autentificeret klient fra det eksisterende konto-flow;
den læser ikke selv tokens og er ikke aktiv i nuværende designpreview.
