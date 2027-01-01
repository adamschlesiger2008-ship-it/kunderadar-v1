# Første manuelle pilottest — kun KundeRadar Pilot

**Formål:** Bevise login, privatkunde, virksomhed, prøveperiode, katalog, kontakt og lukning i den rigtige online testdatabase. Ingen rigtige kundedata, e-mails til eksterne firmaer eller betalinger.

## 1. Pilotkontoer (administrator)
Åbn Supabase **KundeRadar Pilot**, ikke det oprindelige KundeRadar-projekt:
https://supabase.com/dashboard/project/vnsjcvjmrjzgyxnwauxk/auth/users

Efter ejerens udtrykkelige accept: brug [invitationsvejledningen](pilot-invitations.md)
til at oprette én privatkundeinvitation og to virksomhedsinvitationer med ejerstyrede
testadresser, ikke eksterne firmaer. Lever koderne privat til de præcise adresser.
Hver testbruger vælger sin egen adgangskode. Den gamle manuelle private
testkontorute kræver desuden bekræftet e-mail og eksplicit, serverstyret
intern godkendelse (`raw_app_meta_data.kr_internal_private_test=true`).
Brug normalt invitationer i stedet.
Ingen ekstern mail eller invitation uden ejerens accept. Del ikke adgangskoder
i chat eller GitHub.

Selvregistrering er skjult i pilotens frontend. Onlinekontrollen viser dog,
at selve Supabase Auth stadig tillader konto-oprettelse. Inden eksterne
deltagere skal ejeren deaktivere nye selvregistreringer i pilotprojektets
Auth-indstillinger og kontrollere invitationer samt eksisterende login.
Migration 020 afviser allerede profiloprettelse for ubudne, ikke-godkendte
konti. Auth → URL Configuration skal pege på den eksakte beskyttede side:
https://kunderadar-redesign-v1.kunderadar-v1.pages.dev/redesign/pilot.html
(angiv som Site URL og eksakt Redirect URL, ikke bred wildcard).
Standardmail leveres kun til Supabase-teamets adresser. Før eksterne kunder
skal egen SMTP og mailbekræftelse testes. Ændr ikke produktionsprojektets Auth.

## 2. Privatkonto
Åbn den beskyttede pilot:
https://kunderadar-redesign-v1.kunderadar-v1.pages.dev/redesign/pilot.html

Cloudflare-koden er en særskilt beskyttelse. Log derefter ind på pilotkontoen.
1. Aktivér den ejerstyrede privatkundeinvitation og log ind. Kontrollér, at den automatisk åbner privatkundeportalen med navnet `Fiktiv kunde`, uden mulighed for at vælge virksomhed eller administration.
2. Opret en tømreropgave, by `Testby` eller `7500`, fiktiv titel og beskrivelse,
   telefon `11111111` og eventuelt `test@example.invalid`.
3. Sæt samtykke. Opgaven vises under Mine opgaver. Log ud.

## 3. Virksomhed
1. Aktivér den ejerstyrede testinvitation, log ind med virksomhedens egen testkonto, og kontrollér at invitationen har givet virksomhedsprofilen. Brug kun fiktive oplysninger.
2. Profil: virksomhedsnavn `Pilot Tømrer (Fiktiv)`, CVR `00000000`, branche
   Tømrer, speciale Terrasser, fiktiv by, Midtjylland, postnummer 7500,
   timepris 475, telefon 11111111, e-mail test@example.invalid.
3. Acceptér offentlig testkontakt og gem. Profilstatus skal være **Afventer godkendelse**.
   Virksomheden må endnu ikke se privatopgaven eller offentlige udbud.

## 4. Manuel godkendelse
**Anbefalet:** brug den nye [pilotadministration](pilot-operator-review.md)
med særskilt, autoriseret operatørkonto. Gennemgå den fiktive profil,
sæt de fire bekræftelser, og godkend. Test også ændringsønske og
tilbagetrækning med fiktiv profil. Ingen e-mail sendes.
Brug kun operatorportalen til det manuelle godkendelsesforløb, så
kontrolpunkterne og revisionsloggen afprøves. Ændr ikke direkte
`approved` eller `subscription_until` i databasen. I en rigtig pilot med
virksomheder skal CVR og kontaktdata kontrolleres af operatøren.

Opdatér i virksomhedsportal. Forvent:
- Aktiv prøveadgang med udløbsdato.
- 1 åben opgave i samme branche; ingen andre kundedata i dashboardet.
- Klik Vis kontakt: kun den fiktive kontakt til opgaven.
- Katalog: vælg Pilotvirksomheder, Hele Danmark eller 7500, Tømrer.
  Profilen skal vises med ejeroplyst pris. Ingen falske anmeldelsestal.

## 5. Direkte tilbudsforespørgsel
1. Efter godkendelse af virksomhedsprofilen: åbn pilotkataloget og klik Se profil på den fiktive virksomhed.
2. Genindlæs profilen, klik Anmod om et tilbud, og log ind som den fiktive privatkunde.
3. Formularen skal vise præcis navnet på den valgte virksomhed. Udfyld fiktive data, acceptér kontakt kun fra den, og klik Send direkte forespørgsel.
4. Bekræft, at forespørgslen står under Mine direkte forespørgsler; ingen mail er sendt.
5. Log ind som den fiktive virksomhed. Åbne direkte henvendelser skal vise 1; forespørgslen vises kun her. Klik Vis kontakt til forespørgsel; forvent fiktiv telefon og eventuel mail.
6. Log ind som kunden. Luk forespørgslen, log ind som virksomheden og kontrollér efter opdatering, at tælleren er 0 og kontakt ikke kan ses.
7. Log ind som kunden, slet den lukkede forespørgsel med bekræftelse. Eventuelle ekstra fiktive konti skal være ejerens egne testkonti; SQL-testen verificerer allerede isolation fra andre virksomheder.

## 6. Luk og fjern
Log ud, log ind som privatkunde, luk den fiktive opgave.
Log ind som virksomhed og opdatér. Opgave og kontakt må ikke længere vises.
Log ind som privatkunde igen; vælg Slet lukket opgave og bekræft, hvis
du ønsker at fjerne den og kontaktoplysningerne permanent.

## 7. Prisforslag og beskeder
- Brug to ejerstyrede, godkendte testvirksomheder, når ejeren har godkendt testen.
- Virksomheder sender forskellige, uforpligtende priser inkl. moms på samme
  fiktive opgave. Kunden sammenligner, markerer én som interessant og skriver
  en fiktiv besked på opgaven.
- Virksomheden ser egen pris og interesse samt ulæst besked; åbner samtalen,
  svarer, og opdaterer prisforslag (interessen skal nulstilles).
- Kunden ser svar og ulæst tæller. Luk opgaven: prisforslag og samtalen skjules
  hos begge, og kaskadeslettes ved permanent sletning.

## 8. Status og næste gate
TED-visningen er tom, indtil en autoriseret operatør frigiver gennemgåede,
ikke-udløbne udbud i pilotdatabasen. Ingen produktionens udbud er importeret.
Betaling er endnu ikke forbundet. Senere Stripe test-mode, mailopsætning,
gennemgående ægte bruger- og adgangstest samt ejerens visuelle godkendelse.

Den samlede [release-checkliste](pilot-release-checklist.md) skelner mellem automatiske tests og den manuelle sluttest.
