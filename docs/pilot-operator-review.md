# Pilotadministration — KundeRadar Pilot

**Kun det separate gratis pilotprojekt.** Siden er ikke en offentlig
administrationsrolle og ikke koblet til produktion. Ingen administratorrettigheder
blev tildelt til en rigtig konto ved installationen.

## Før første manuelle prøve (ejerens beslutning)
1. Opret først en bekræftet, separat og disponibel administrator-testkonto i
   **KundeRadar Pilot** (Supabase Authentication > Users, Create user, ikke invitation).
   Brug ikke privatkunde- eller virksomhedstestkontoen til administration.
2. Kontrollér den eksakte Auth-brugers UID i netop pilotprojektet. Giv kun
   adgang til den konto, som ejeren udtrykkeligt har godkendt. I pilotens
   SQL Editor kan ejeren, efter kontrol af UID, anvende følgende eksempel.
   Erstat placeholderen med den verificerede UID; kør aldrig i produktion.

   ```sql
   insert into kr_private.pilot_operators(user_id,enabled)
   values ('<VERIFICERET-PILOT-AUTH-UID>'::uuid,true)
   on conflict(user_id) do update set enabled=true;
   ```

3. Åbn https://kunderadar-redesign-v1.kunderadar-v1.pages.dev/redesign/operator.html.
   Cloudflare-login og pilotadministrator-login er separate. Log ind med
   den autoriserede konto. En ikke-autoriseret konto skal afvises.
4. Adgang kan fjernes, uden at ændre virksomheders kontotyper eller
   Auth-metadata, via den samme pilot-SQL Editor:

   ```sql
   update kr_private.pilot_operators set enabled=false
   where user_id='<VERIFICERET-PILOT-AUTH-UID>'::uuid;
   ```

   Den næste serverforespørgsel afvises straks. Brug ikke almindelige
   brugeroplysninger eller user_metadata til at tildele administratorroller.

## Gennemgå en pilotprofil
- Virksomheden opretter sin profil i Min pilotkonto. Godkendelseskøen viser
  præcis de oplyste felter, der er nødvendige for vurderingen: navn, CVR,
  branche, kontakt, område, kompetencer og profiltekst. Den viser ikke
  privatkunders opgaver, telefonnumre eller e-mail.
- Test med fiktive data. Ved en rigtig pilot: kontrollér virksomhedens
  CVR/navn, branche, kontaktaccept og oplyste kontaktoplysninger i passende
  autoritative kilder. Systemet verificerer **ikke automatisk** CVR-registret.
- Ved tilfredsstillende kontrol: sæt de fire godkendelsesbekræftelser og
  vælg Godkend virksomhed. Profilen bliver synlig i kataloget, og den
  eksisterende trial-trigger starter 336 timers prøveperiode én gang pr.
  CVR. En anden profil med samme CVR kan ikke få ny prøveadgang.
- Ved mangler: vælg en struktureret begrundelse, og registrér ændringsønske.
  Virksomheden ser begrundelsen, opdaterer sine felter og gemmer til ny
  gennemgang. Der sendes ingen mail.
- Ved fejl i tidligere godkendelse: træk godkendelsen tilbage med
  begrundelse og eksplicit bekræftelse. Profilen skjules, og adgang til
  opgaver og direkte henvendelser stoppes. En afsluttet eller allerede
  brugt prøveperiode forlænges ikke ved gen-godkendelse.
- Det serverstyrede review-ID ændres, når gennemgangsoplysninger ændres.
  Et åbent browserkort med en gammel version kan derfor ikke godkende den
  nye profil. CVR, navn, branche, kontaktoplysninger og område udløser også
  ny godkendelse efter ændringer på en allerede verificeret profil.
- Køen viser højst 100 profiler, sorteret med afventende først. De faktiske
  tællere beregnes på serveren over alle profiler uden operatørens egen.

## Verifikation
Migrationsfiler 008 og 009 blev installeret i det isolerede pilotprojekt.
Alle live SQL-rolletests bruger transaktion og syntetiske identiteter,
som rulles tilbage. Verificeret: anonym/almindelig bruger afvises,
selvgodkendelse afvises, gammel version afvises, ændringsønske,
godkendelse, dobbelt CVR, re-review efter kontaktændring, audit,
tilbagetrækning, uændret trial og deaktiveret administrator.
Browsertest bruger mock-API, ikke reelle Supabase-login eller mails.
Endelig manuel test med autoriseret konto kræves før brug af rigtige data.

Privilegier er afgrænset til smalle serverfunktioner. Medlemskab og
beslutningshistorik er private tabeller, ingen almindelig API-rolle har
direkte adgang. Ingen hardkodet operatør, hemmelig nøgle eller betalingsdata.

## Fælles login
Med migration 011 kan administratoren også logge ind på `redesign/pilot.html`.
Et serverkald bestemmer kontodestinationen ud fra den private operatørmedlemsliste
(ikke e-mail eller brugerredigerbare metadata). En aktiv administrator kommer
straks til den dedikerede `operator.html`-visning uden kundemenu, uden at logge
ind igen og uden at få en kundeprofil. Ved logout eller genindlæsning ryddes den
lokale session. Deaktivering spærrer fortsat for administrative data og for
oprettelse af en almindelig profil fra den reserverede administratorkonto.
Brug separat ordinær konto til egentlige kunde- eller virksomhedstest.

## Frivillig totrinsbekræftelse
Log ind og vælg Opsæt totrinsbekræftelse under Kontosikkerhed. Tilføj
den private opsætningsnøgle manuelt som en tidsbaseret konto i en
authenticator-app. Bekræft den viste sekscifrede kode i KundeRadar.
Der vises ikke en QR-kode. Del aldrig nøglen eller koden i chat.
Efter bekræftelse kræver serveren en ekstra kode ved hvert nyt login,
og data vises først efter bekræftelsen. Fjern ikke den sidste faktor.
Hvis telefonen mistes, kræves sikker identitetskontrol og manuel
gendannelse hos projektets ejer; ingen automatisk omgåelse.
Før aktivering skal administratoren selv teste og sikre adgang til
sin authenticator. Ingen opsætning på den faktiske konto er foretaget.
Automatisk lokal logout efter 15 minutters inaktivitet, serverlogout
forsøges; genindlæsning eller udløbet session kræver nyt login.
