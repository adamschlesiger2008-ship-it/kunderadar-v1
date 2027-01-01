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
4. `db/pilot/005_tenders_and_job_deletion.sql`: sletning af egne lukkede opgaver og gennemgåede offentlige udbud.
5. `db/pilot/006_direct_inquiries.sql`: atomiske direkte forespørgsler til én godkendt aktiv virksomhed, kontaktaccept, eget overblik, tæller og sletning. `verify_inquiries.sql` kørt mod den faktiske pilotdatabase: bestået, med 0 forespørgsler/kontakter/syntetiske konti tilbage.

SQL-tests i `verify_live.sql` køres kun i isoleret projekt/CI. De anvender syntetiske identiteter uden brugbar Auth-session, inden for rollback. Den første live test bekræftede 0 tilbageværende Auth-brugere, profiler, opslagsdata, kontakt og prøveperioder. Databasens security advisor har kun en INFO om den bevidst lukkede private trial-historik (ingen API-rolle har adgang). Ingen behandling af rigtige kunder før pilotgodkendelse.

### Operatørgodkendelse
Virksomheden vælger kontotype, udfylder profil og kontaktaccept, men er fortsat afventende.
Ejer skal manuelt kontrollere testprofilen og senere CVR. I testprojektet kan ejeren
godkende en specifik testprofil i Supabase Table Editor ved at sætte `approved=true`.
Prøveperioden starter med 336 timer for første godkendelse af CVR; virksomheden
kan ikke selv ændre approved/udløb. Brug ikke rigtige virksomheders CVR eller kontaktdata i testen.
Navn/CVR/branche-ændring eller fjernet kontaktaccept nulstiller godkendelse.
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

## Direkte tilbudsforespørgsler (29. december)
- En aktiv pilotvirksomheds offentlige profils link "Anmod om et tilbud" åbner pilotkontoen med et offentligt profil-ID. Profilen hentes friskt direkte fra kataloget; delte links virker uden at gå gennem søgeresultater.
- Privatkunden skal logge ind og udtrykkeligt give samtykke til kontakt fra **den valgte virksomhed**. Titel, beskrivelse, by/postnummer, telefon og valgfri e-mail gemmes; ikke præcis adresse. Ingen e-mail eller automatisk kontakt sendes.
- RPC'en gemmer forespørgsel og kontakt atomisk og accepterer kun identisk gentagelse af samme ID. Serveren kontrollerer modtagerens godkendelse og adgang og sætter modtagernavnet.
- Kundens overblik viser egne direkte forespørgsler, der kan lukkes og derefter slettes (kontakt slettes ved cascade). Virksomheden ser kun åbne forespørgsler til sin egen aktive, godkendte profil, aldrig private kunders forespørgsler til andre virksomheder. Kontakt vises på anmodning. Tidligere læste oplysninger kan ikke gøres ukendte.
- Dashboardet viser faktisk antal åbne direkte henvendelser; listen er begrænset til de 100 seneste. Ingen påstået visningsstatistik, fakturering eller anmeldelser.
- Live SQL-beskyttelse testet med syntetiske identiteter og fuld rollback: anonym adgang, anden privatkunde, anden virksomhed i samme branche, udløb, afventende profil, samtykke, idempotens, kontakt, kundens lukning/sletning.
- Browserens prøveforløb bruger mock-auth, ikke rigtige konti. Gennemfør den manuelle prøve med bekræftede konti inden eksterne testvirksomheder inviteres. Ingen mailudsendelse, ingen betalingsopsætning, og produktionen er uændret.

### Verificeret virksomhed og branche
Migration 007 kræver ny manuel godkendelse ved ændring af branche, navn eller CVR og bevarer den oprindelige prøveperiode for samme CVR. En serverstyret, tilfældig identitetsversion ændres ved CVR-skift. Direkte forespørgsler er bundet til modtagerens identitetsversion, så en ny juridisk enhed ikke kan overtage den gamle virksomheds kontaktoplysninger. Identitetsversionen vises ikke i det offentlige katalog, og virksomheden kan ikke selv ændre den.

Pilotkataloget sorterer efter navn eller oplyst timepris, indtil egentlige afstands- og anmeldelsesdata er tilgængelige. Et gyldigt virksomhedsejet Trustpilot-profillink vises også på resultatkortet, uden at opfinde en score eller antallet af anmeldelser.


## Pilotadministration
- Migration 008 etablerer en privat operatørmedlemsliste, godkendelseskø og
  privat beslutningslog. Migration 009 kræver eksplicit bekræftelse ved
  tilbagetrækning og ny godkendelse ved ændring af verificerede
  kontaktoplysninger eller område. Ingen rigtige operatører er blevet tildelt.
- Ny `redesign/operator.html`: særskilt login, faktiske statustællere,
  statusfilter/søgning, profilgennemgang, godkendelse, ændringsønske og
  tilbagetrækning. Virksomheden ser status/begrundelse på sin pilotkonto.
- Serveren afviser stale gennemgangsversioner, selvgodkendelse og
  ny prøveperiode for duplikeret CVR. Alle godkendelsesbeslutninger
  registreres privat. Ingen automatisk CVR-verifikation eller e-mail.
- Live SQL-rolletest `db/pilot/verify_operator_review.sql` kørt og bestået.
  Se [operatorvejledningen](pilot-operator-review.md) før ejeren tildeler
  adgang til en særskilt, bekræftet testkonto. Ingen ændring i produktion.

## Abonnements- og omsætningsoverblik
Migration 010 er installeret på pilotprojektet. Operatørens eksisterende
side viser nu også en samlet oversigt over betalende, tidligere betalende,
restancer, prøveperioder, planfordeling, MRR og månedens registrerede
indbetalinger ekskl. moms. Ingen faktisk betalingsintegration er tilkoblet.
Simulerede betalinger er kun tilgængelige i intern test. Ejeren aktiverer
én serverstyret kundepilotlås før eksterne virksomheder inviteres; den
skjuler testvisningen og afviser alle testopslag og testhandlinger.
[Billingvejledning og go-live-kontrol](pilot-billing-overview.md).
Alle live SQL-rolletests for migrationen er bestået og rullet tilbage.

## Én administratorindgang (31. december 2026)
Migration 011 reserverer alle operatørkonti (også deaktiverede) til
administrationsportalen og forhindrer oprettelse af almindelige profiler via API.
Den fælles pilotlogin-side henter kontoens destination fra serveren efter
bekræftet login. Ved administratorlogin udskiftes kundeportalen i samme
dokument med den særskilte administrationsside; URL bliver `operator.html`.
Ingen ny loginrunde, token i URL eller persistent browserlagring. Kundemenuen,
priser, virksomhedskonto og forside-links er fjernet fra adminvisningen.
Log ud er placeret øverst. Et genindlæst dokument kræver stadig login.
Deaktiverede administratorer får ingen data og bliver ikke sendt til almindelig
profiloprettelse. Anonyme besøgende har ikke adgang til administrative RPC'er.
Ingen produktionsændring eller betaling. Live SQL-rolletests er bestået.

## Månedshistorik (31. december 2026)
Migration 012 viser de seneste 12 danske kalendermåneder med registrerede
indbetalinger, tilbagebetalinger og nettobeløb pr. abonnement og samlet.
Historikken bruger abonnementsplanen på selve betalingsposteringen, ikke den
nuværende pakke. Den viser ikke estimeret historisk MRR eller fortjeneste.
Månedsvalg opdaterer data og genkontrollerer kundepilotlåsen. Testhistorik har
samme adgangskontrol som øvrige testsimulationer og indgår aldrig i live-data.
Live SQL-test af månedsgrænser, refusioner, planhistorik og adgang bestået.
Ingen betalingsudbyder er tilkoblet; den rigtige historik er derfor 0 kr.
Supabase-advisor markerer den valgfrie kontrol af lækkede passwords som
ikke aktiveret (kræver ifølge Supabase Pro-plan eller højere). Ingen opgradering
foretaget. Stærk unik adgangskode og kommende admin-MFA bør vurderes inden
åbning for rigtige kundedata.

## Kontosikkerhed (31. december 2026)
Migration 013 indfører frivillig TOTP-totrinsbekræftelse for operatører.
Når operatøren har bekræftet sin authenticator, kræver økonomi, historik,
godkendelser og testsimuleringer en AAL2-session; serveren fastholder
kravet, selv om faktoren efterfølgende fjernes. Kontoen er ikke tilmeldt
på forhånd. Rigtige kunder, betalingsudbyder og produktion er uændrede.
Siden tømmer den lokale session ved 15 minutters inaktivitet eller
tokenudløb og forsøger serverlogout. Et allerede udstedt token kan
stadig være gyldigt indtil det udløber; dette er ikke en serverstyret
inaktivitetsgrænse. Live rolle- og tilbageførselstest er bestået.

## Virksomhedskontrolpanel (31. december 2026)
Migration 014 tilføjer et separat virksomhedsarbejdsområde med overblik,
henvendelser, relevante kundeopgaver, TED-udbud, egen profil og abonnement.
Søgning og arbejdsstatus er begrænset til de op til 100 åbne poster pr. type
i det godkendte pilotdashboard. Status kan være ny, kontaktet, tilbud sendt,
opgave aftalt eller ikke relevant; dette er virksomhedens egen markering,
ikke en besked, en kontrakt eller en målt indtægt. Ingen kontaktfelter kopieres
til statustabellen. Andre virksomheder kan ikke se status, og når en opgave
lukkes, adgang udløber eller CVR skifter, forsvinder den for den gamle identitet.
Ved sletning slettes tilknyttede statusrækker med FK cascade.
Abonnement viser egen nuværende CVR-identitets live betalingsstatus via
serveren, aldrig testdata eller udbydernøgler. Den planlagte introduktionspris
vises inkl. angivelse af ekskl. moms. Ingen køb, opsigelser, kort eller betalinger
kan udføres. Prøveadgang og registreret betalingsperiode er adskilt;
betalingsudbyderen er fortsat ikke tilkoblet. Ingen ændring af produktionen.

## Lukket pilotinvitation (31. december 2026)
Migration 015 og Edge Function kr-pilot-invite implementerer e-mailbundne
engangsinvitationer til virksomheder, syv dages gyldighed og maksimal 20
åbne invitationer. Koden genereres lokalt og kun hash gemmes; ingen mail
sendes automatisk. Den særskilte operator-side kan oprette, vise én gang
og tilbagekalde ubrugte invitationer. Virksomheden vælger egen adgangskode
og får konto/profil, men ikke godkendelse eller betaling. Eksisterende
bekræftede konti uden profil kan indløse koden efter login. Brug kun den
lukkede pilot og lever koden direkte til den præcise e-mailadresse.
Cloudflare Access, faktisk kontoaktivering og kontogendannelse skal
verificeres før eksterne testvirksomheder. Se pilot-invitations.md.

### Non-binding price proposals (016)

A verified active company can save one current estimate (whole DKK, including
VAT, optional 800-character scope note) per relevant published job or direct
inquiry to its verified identity. The customer compares accessible estimates,
ordered by price, and can indicate one preferred proposal per open source or
clear it. An estimate revision resets interest and has an optimistic version
check; withdrawal removes the estimate. The company sees its own proposal and
interest only. Neither competitors nor unrelated customers can read them.
Closing the source hides estimates and deletion cascades; revoked/expired or
changed company identity hides estimates. Lists are capped at the latest 200
visible proposals per account for this initial pilot. No binding acceptance,
contract, payment, notification or money transfer is implemented. No real
invitation or payment is activated. DB fixture is a rollback-only synthetic
role test; browser tests use mocked API accounts.

### Internal messaging and in-portal notifications (017)

A private text conversation can start only between the owner of an open job
and a verified company with a current quote for that job, or between the
owner and exact verified recipient of a direct inquiry. A conversation remains
available after quote withdrawal while both source and verified access remain
eligible. The inbox displays only the actor's current conversations, with
unread incoming counts. Customer identity/contact is not newly exposed: the
company sees "Privatkunde" and the task title. Both sides can compose messages
of up to 1,500 characters. Request IDs make an identical retry safe. Each
conversation is capped at 1,000 messages and 30 sends per participant in five
minutes; older messages load in pages of 50. Only displayed incoming IDs are
marked read. The navigation unread indicator refreshes every 30 seconds in a
visible signed-in page, and on focus; an open conversation updates on manual
refresh to preserve unsent drafts. Inbox lists latest 200 active conversations.
No email, SMS, push, attachments, binding agreements, or payments. Inactive,
revoked, expired, identity-changed or closed sources hide related threads;
deleting a source cascades to its thread/messages. Authenticated access is
through narrow RPCs only, without direct private-table grants. Synthetic
rollback DB tests and mocked browser accounts; no actual invitations.

### Samlet intern kvalitetstest — 31. december 2026

Ny rollback-fixture `verify_full_pilot_journey.sql` forbinder 10 syntetiske
virksomhedsoprettelser, 4 privatkunder, 12 prisforslag og samtaler, testøkonomi,
real-only release-gate, tilbagekaldelse og sletning. Kører kun i en tom isoleret
pilot/CI. Katalogets browser-test afprøver ti rækker, flere brancher, by,
postnummer, priser, nøjagtige links og ændret godkendelse. Valget
Pilotvirksomheder bevares nu ved genindlæsning; katalog/profil genkontrolleres
ved retur til fanen. Ingen eksempeldata erstatter en fejlet pilotforespørgsel.
[Release-checklisten](pilot-release-checklist.md) samler næste manuelle gate.
Ingen faktiske invitationer, kontoer, betalinger eller kundepilot-lås ændret.

### Samlet driftsoverblik — 31. december 2026

Migration 018 tilføjer et skrivebeskyttet driftsoverblik på den eksisterende
administrationsside. Det viser antal oprettede privatkundeprofiler, synlige
virksomheder, åbne kundeopgaver, direkte henvendelser til aktive virksomheder,
aktuelle prisforslag og tilgængelige samtaler. Opgaver og henvendelser uden et
aktuelt prisforslag er markeret. Invitationsoversigtens to tællere dækker
hele invitationshistorikken, ikke kun de 100 seneste poster i listen.
De nye tal er et øjebliksbillede af pilotens faktiske poster, ikke estimeret
efterspørgsel, indbetalinger eller en måling af om arbejdet er udført.

Ny RPC `kr_operator_activity_v1` returnerer kun tidsstempel og optællinger.
Den er en security-invoker wrapper for en privat, fast afgrænset funktion med
samme operatør- og MFA-krav som økonomi. Ingen telefonnumre, e-mailadresser,
personnavne, tilbudsbeløb, beskedtekster eller bruger-ID'er returneres.
Godkendelse, tilbagekaldelse, udløb, lukning og sletning afspejles i tallene.
Ved API-fejl vises en fejl i stedet for gamle tal eller eksempeldata.
Fire hurtige navigationsknapper springer til økonomi, aktivitet, godkendelser
og invitationer i samme dokument. Der er fortsat ingen kundemenu for admin.
Migrationen er installeret på det isolerede pilotprojekt; den samlede
10-virksomheds-fixture med de nye optællinger er kørt og rullet tilbage.
Ingen ekstern invitation, betalingsaktivitet eller produktion ændret.


### Privatkundeinvitationer — 1. januar 2027

Migration 019 udvider den lukkede invitationsproces til begge kontotyper.
Administrator vælger Privatkunde eller Virksomhed ved udstedelse.
Kontotypen er uændrelig, knyttes til den inviterede e-mail og afgøres
udelukkende i databasen. Begge typer har samlet loft på 20 åbne koder,
7 dages gyldighed og samme MFA-/operatørkrav. En aktiv invitation afviser
den gamle manuelle privatprofilrute. Efter migration 020 kræves bekræftet
e-mail og serverstyret intern godkendelse af en separat testkonto.

Der er ingen ændring i service-only reserve/finish-kontrakten, så den
eksisterende Edge-funktion kan aktivere begge kontotyper uden ny deployment.
V1-virksomheds-RPC'er er kompatible og fortsat begrænset til company.
Nye operator-RPC'er og onboarding understøtter begge. Frontend tilbyder ikke
offentlig registrering. Ingen automatisk mail, betaling, CVR-godkendelse
eller adminrolle.

De dedikerede syntetiske SQL-tests er bestået mod den faktiske pilotdatabase:
ny privatkunde via reservation/finish, eksisterende konto via indløsning,
forkert e-mail/type, dublet, udløb, tilbagekaldelse, MFA og gammel v1-flow.
Hele rollback-fixturen består nu af 10 virksomhedsinvitationer og 4
privatkundeinvitationer. Ingen fiktive poster eller konti efter testen.
En rigtig Auth-/Cloudflare-session og manuel leverance til ejerstyret
testadresse mangler stadig før eksterne deltagere.

### Lukket profiladgang — 1. januar 2027

Den faktiske Auth-indstilling rapporterede `disable_signup=false` (e-mail
autoconfirm er slået fra). Dashboardet kræver ejerens login; indstillingen
er derfor ikke ændret. Migration 020 er installeret på KundeRadar Pilot:
en bekræftet konto uden invitation kan kun oprette privatprofil med den
eksplicitte serverstyrede Auth-markør `kr_internal_private_test=true`.
Forged JWT- og brugermetadata giver ikke adgang; en aktiv invitation
eller uafsluttet reservationsmarkør spærrer også for fallback. Både
profiloprettelse og opgavepublicering for en ubuden konto er afvist i
SQL-regressionstesten. Alle fire berørte syntetiske SQL-tests er bestået
og rullet tilbage. Ingen rigtige konti er oprettet eller ændret.

Auth-kontooprettelsen i selve Supabase er stadig åben og skal deaktiveres
før ekstern pilot. Den normale smoke-test rapporterer denne releaseblokering;
`KR_REQUIRE_AUTH_SIGNUP_DISABLED=true` gør den til en hård fejl. Derefter
kræves faktisk Auth-/Cloudflare-login og test af invitationer med ejerstyrede
adresser. Betaling og kundepilot-lås er fortsat urørt.

### Feedback til pilotadministrationen — 1. januar 2027

Migration 021 tilføjer feedback som et separat område i begge kontotyper
og et sammenfoldeligt afsnit på den eksisterende administrationsside.
Godkendte deltagere med bekræftet Auth-konto og privat- eller virksomhedsprofil
kan indsende fejl, forslag eller andet (10–1.000 tegn); virksomheden kan også
rapportere problemer under oprettelse og efter udløb. Statusser: Modtaget,
Under behandling og Afsluttet. Bruger ser kun egne rækker; administrator
ser højst 100 pr. statusvisning, uden automatisk kopierede kontonavne,
e-mails eller telefonnumre. Statusændring er beskyttet af eksisterende
operatør-/MFA-krav og forventet tidligere status. Ingen mails, ekstern
levering, noter, betaling eller offentligt indhold. Rå tekst vises escaped.

Samme request-ID og indhold kan gentages uden dublet; 3 nye indsendelser
per ti minutter og 20 totalt per profil. Privat tabel uden direkte klientgrants,
RLS og snævre RPC'er. Profilsletning kaskadesletter feedback. Den syntetiske
rollback-test på den faktiske pilotdatabase er bestået (inklusive rolle- og
MFA-afvisning, begrænsning, retry, status og cascade-FK); faktisk
slettetest er afgrænset til CI. Ingen rigtige feedbackposter er oprettet.
Den separate Auth-selvregistreringsindstilling kræver stadig ejerens login;
ingen eksterne deltagere er inviteret.
