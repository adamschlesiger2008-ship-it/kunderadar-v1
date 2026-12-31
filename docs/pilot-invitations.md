# KundeRadar – lukket virksomhedspilot
## Administratorens forløb
1. Log ind med den særskilte administratorkonto, og åbn **Invitationer til testvirksomheder**.
2. Udfyld virksomhedens navn og dens præcise, bekræftede e-mailadresse. Kontrollér adressen med kontaktpersonen. Bekræft, at engangskoden kun vil blive leveret privat til netop denne e-mail.
3. Opret engangsinvitationen. Kopiér kode eller den færdige invitationstekst; send den selv til virksomhedens e-mail. Der sendes intet automatisk. Koden står ikke i et URL-link og kan ikke hentes igen efter skjul/logout/genindlæsning. Mistet kode: tilbagekald den gamle og opret ny.
4. Virksomheden åbner pilotportalen, vælger **Brug invitation**, indtaster e-mail og engangskode og vælger egen adgangskode, mindst 12 tegn og højst 72 bytes. Administratoren kender ikke adgangskoden. Koden udløber efter 7 dage, der kan være højst 20 åbne invitationer. Hvis kontoen allerede findes og er bekræftet, log ind og vælg virksomhedsinvitation i onboarding.
5. Når invitationen er aktiveret, logger virksomheden ind og udfylder virksomhedsprofilen. Den vises først i kataloget efter administratorens normale, manuelle CVR- og profilgodkendelse. Ingen automatisk betaling eller prøveperiode ved aktivering alene.
6. Invitationsoversigten viser Afventer, Oprettelse i gang, Aktiveret, Udløbet eller Tilbagekaldt. Tilbagekaldelse spærrer en ubrugt kode; en aktiveret konto skal håndteres via de eksisterende godkendelses-/kontoprocesser.

## Før de første 5–10 testvirksomheder
- Test én fiktiv invitation manuelt fra ende til anden i den beskyttede preview, derefter CVR-godkendelse og en fiktiv kundeopgave. Ingen rigtige kontaktoplysninger i jobbeskrivelser.
- Cloudflare Access er en særskilt beskyttelse af previewet. Testvirksomheder skal også kunne komme gennem den med den godkendte adgang, før de kan nå invitationen. Fjern ikke beskyttelsen af produktionen eller den interne administration.
- Den indbyggede Auth-mailtjeneste kan ikke sende uden for Supabase-teamet. Denne lukkede pilot bruger derfor manuel leverance til den korrekte e-mail som bekræftelse; koden må ikke deles i åbne kanaler. Automatisk mail, glemt-adgangskode-flow og offentlig selvregistrering skal færdiggøres før bred lancering. Mistet adgangskode håndteres manuelt og kun efter verificering af ejerskab.
- Ingen rigtige invitationer eller konti er oprettet ved implementering. Der er intet køb af ekstra service.

## Tekniske grænser
- Ingen admin-role, abonnement eller godkendelse kan opnås med en virksomhedsinvitation. Ny company-profil kan kun oprettes gennem det smalle invitation-flow; eksisterende profiler ændres ikke. En privat testkonto kan stadig oprettes via en eksisterende bekræftet Auth-konto.
- Rå kode genereres i browserens kryptografiske RNG (192 bit); kun SHA-256-hash gemmes på serveren. Operator-API følger eksisterende medlemskab/MFA. Engangskoden er knyttet til én e-mail. Reservation (3 min), Auth-oprettelse og profilafslutning er adskilt; SQL låser og gør selve profiloprettelsen og forbruget atomisk. Ved mistet API-svar kan brugeren logge ind og indløse den stadig gyldige kode fra den bekræftede konto.
- Edge-funktionen `kr-pilot-invite` er låst til pilotprojektet og den eksisterende preview-origin; en gyldig code/email-kombination er autentifikationskravet, fordi brugeren endnu ikke har en JWT. Servernøglen læses kun fra Edge runtime. Faste serverroutes, begrænset request-body, generiske fejl, ingen logging af kode/adgangskode, ingen automatisk mail. Origin-kontrollen er ikke en selvstændig sikkerhedsgrænse. En offentlig lancering kræver desuden passende misbrugs- og ratebegrænsning, SMTP og sikker selvbetjent kontogendannelse.
- Supabase-standardmail: https://supabase.com/docs/guides/auth/auth-smtp
- Kode og test findes i `db/pilot/015_company_invitations.sql`, `db/pilot/verify_company_invitations.sql`, `supabase/functions/kr-pilot-invite/` og `tests/redesign/`.
