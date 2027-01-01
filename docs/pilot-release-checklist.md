# KundeRadar — klar til intern kvalitetskontrol
**Opdateret 1. januar 2027. Kun beskyttet pilot.** Ingen rigtige kunder,
virksomhedsinvitationer, betalinger eller produktionsændringer i denne runde.

## Det automatiske sikkerhedsnet

`db/pilot/verify_full_pilot_journey.sql` køres kun i en tom, isoleret
pilotsammenhæng (eller den disponible CI-database). Den afbryder, hvis der
findes virkelige virksomhedsposter/opgaver/invitationer eller hvis betaling er
tilkoblet. Den bruger transaktion/rollback, syntetiske identiteter uden brugbar
Auth-login, og ingen eksterne tjenestekald. Den omfatter:

- 10 virksomheds- og 4 privatkundeinvitationer gennem rolleafgrænsede API'er.
- 9 godkendelser, 1 ændringsønske og 1 simuleret udløb; præcis 8 aktive
  katalogprofiler. Fire fag: tømrer, VVS, mekaniker og entreprenør.
- 4 privatkunders opgaver og direkte forespørgsler; korrekt branche, samtykke
  og præcis modtager, ingen adgang til konkurrerende virksomheds kontaktdata.
- 12 prisforslag og 12 private samtaler; sammenligning af flere tilbud,
  interesse, ulæste beskeder, respons, afvisning af overdreven afsendelse.
- 4 simulerede pakker; 6 startede simulerede abonnementer, opsigelse, restance og
  fornyelse. Test-MRR: **1.696 kr.**; testindbetalinger: **2.593 kr.** ekskl.
  moms. **Rigtige indbetalinger og rigtig MRR: 0 kr.** I fixturets sidste trin
  afprøves kundepilot-låsen, så testposterne bliver utilgængelige og kun den
  rigtige økonomi vises. Låsen rulles tilbage.
- Tilbagekaldelse af adgang, skjulte samtaler/prisforslag, sletning af lukket
  opgave, kaskadesletning og fastholdt isolation mellem andre kunder.

Browsertests bruger en lokal statisk preview og en mock-API: de 10
katalogrækker testes med landsdækkende søgning, by, postnummer, budget,
timeprissortering, branchealias, nøjagtig profillink, fjernet godkendelse,
forbindelsesfejl og mobil/desktop. Derudover sammenligner den autentificerede
mock-kunderejse to konkurrerende prisforslag. Der sendes ingen rigtige beskeder.
Det samlede driftsoverblik testes også med tomme og udfyldte data,
rolle-/MFA-afvisning, tilbagekaldelse, sletning og fejl i API-svaret.
CI bygger hele schemaet fra bunden og kører alle regressionstest; den
undersøger særskilt det faktiske pilots REST-endpoints med anonym nøgle.

## Næste gate, når ejeren er klar — stadig kun egne testkonti

- [ ] Bekræft Cloudflare-preview og den separate pilotdatabase; ejerens
  administratorkonto skal lande på **kun** administrationssiden.
- [ ] Afprøv administratorens login og 2FA, samt at en almindelig konto ikke
  kan åbne administrationen. Supabase har fortsat en kendt advarsel om
  [beskyttelse mod lækkede adgangskoder](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).
- [ ] Efter ejers udtrykkelige accept: opret kun egne, disponible testkonti,
  én fiktiv privatkunde og to fiktive virksomheder; test begge invitationstyper fra
  administration til faktisk pilotlogin med ejerstyrede testadresser.
  Ingen udsendelse til eksterne virksomheder endnu. Følg
  [invitationsvejledningen](pilot-invitations.md).
- [ ] Godkend virksomhedernes fiktive profiler i operatorportalen.
  Kontroller kataloget på en telefon og computer, opret en fiktiv opgave
  og direkte forespørgsel, sammenlign to prisforslag, svar via beskeder og
  kontroller ulæste beskeder hos begge parter.
- [ ] Afvis og tilbagekald en profil, luk og slet opgaven, kontroller
  adgang på begge konti; ryd de disposable testkonti og data op.
- [ ] Kontrollér driftsoverblikkets antal kunder, synlige virksomheder, åbne
  opgaver og henvendelser, manglende prisforslag og aktive samtaler. Tallene
  skal falde, når virksomhedens adgang fjernes eller opgaven lukkes.
- [ ] Afprøv **Feedback** som privatkunde og virksomhed, også før virksomheds-
  godkendelsen: testbrugeren må kun se egne indsendelser. Skift status fra
  den eksisterende administrationsside; opdatér på brugerens konto og
  verificér status. Brug kun fiktive fejlbeskrivelser.
- [ ] Test adminens simulerede betalingsoversigt. Kontrollér at rigtige
  nøgletal stadig er nul. Når eksterne testvirksomheder er udtrykkeligt
  godkendt, aktiver den fælles kundepilot-lås fra
  [betalingsvejledningen](pilot-billing-overview.md), og verificer real-only
  standardvisning. Aktiver den **ikke** under den interne test.

## Før far kontakter de første 5–10 rigtige virksomheder

- [ ] Ejer skal godkende den manuelle end-to-end test, aftale hvilke
  virksomheder der kontaktes, og afklare pilotens betingelser.
- [ ] Kontrollér at Cloudflare Access tillader de udvalgte pilotdeltageres
  e-mailadresser, uden at åbne intern administration eller produktion.
- [ ] **Blokerende Auth-indstilling:** Frontend skjuler selvregistrering, men
  pilotens faktiske Auth-endpoint rapporterer stadig `disable_signup=false`.
  Deaktiver nye selvregistreringer i KundeRadar Pilot (ikke produktion),
  bevar eksisterende login og verificér begge invitationstyper. Kør den
  strenge onlinekontrol `KR_REQUIRE_AUTH_SIGNUP_DISABLED=true node tests/redesign/pilot-smoke.mjs`.
  Migration 020 afviser ubudne, ikke-godkendte kontis profil og opgaver,
  men forhindrer ikke selve Auth-kontooprettelsen. Kun egne testadresser
  bruges indtil ejerens accept.
  Sikker mailbekræftelse og kontogendannelse skal være afprøvet før bred
  lancering. Udvid ikke adgang automatisk.
- [ ] Manuel CVR/profilkontrol og pilotens support-/tilbagetrækningsproces.
  Afklar privacy-/databehandling, vilkår og håndtering af misbrug.
- [ ] Ingen faktiske betalinger før en godkendt betalingsintegration med
  test-mode, signaturverificerede hændelser og abonnement/adgangskontrol
  er gennemgået. De planlagte pakker er ikke tilbud om køb i piloten.
- [ ] Kendte afgrænsninger: Trustpilot er kun virksomhedens anmeldelseslink,
  ingen verificeret score; område er by/postnummer/region, ikke radius.
  Der er endnu ingen eksterne beskednotifikationer, filvedhæftninger eller
  realtidschat. TED-udbud kræver særskilt gennemgået datakilde. Kataloget
  viser højst de første 500 aktive poster.

**Vigtigt:** Automatiske tests er ikke det samme som en rigtig
end-to-end Auth-session gennem Cloudflare og Supabase. Den sidste manuelle
test kræver ejerens adgang; ingen rigtige invitationer, eksterne e-mails,
betalinger eller release-gates aktiveres af denne kvalitetsrunde.
