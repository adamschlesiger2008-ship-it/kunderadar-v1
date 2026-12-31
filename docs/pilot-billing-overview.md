# Administratoroverblik: abonnementer og omsætning

Den beskyttede side `redesign/operator.html` samler
godkendelser, virksomhedsliste, abonnementer og økonomiske nøgletal. Den
kræver separat autoriseret operatørkonto (se [operatorvejledningen](pilot-operator-review.md)).
Migrationsfil 010 er installeret i **KundeRadar Pilot**, ikke i produktion.

## Planer og beregninger

| Plan | Månedlig pris ekskl. moms | Status |
| --- | ---: | --- |
| Introduktion | 299 kr. | Planlagt lancering |
| Basis | 199 kr. | Fremtidig |
| Pro | 399 kr. | Fremtidig |
| Business | 799 kr. | Fremtidig |

- "Betaler" kræver et aktivt abonnement, en positiv registreret indbetaling
  og en gyldig betalt periode.
- "Tidligere betalende" bevarer historiske indbetalinger uden at tælle
  opsagt/udløbet abonnement som løbende omsætning. Restancer og gratis
  prøveperioder vises særskilt.
- MRR er summen af de aktive, betalte abonnementers **aftalte** månedlige
  pris ekskl. moms. Det er omsætning, ikke fortjeneste.
- Månedens registrerede indbetalinger er betalingsposteringer ekskl. moms
  minus eventuelle krediteringer, i dansk kalendermåned. De er ikke
  nødvendigvis lig med MRR. Historiske priser bindes til pakken på
  betalingstidspunktet. Alle beløb gemmes som heltal i øre.
- Oversigten har serverfiltre for status, plan og virksomhedsnavn/CVR,
  og sidevisning på 100 rækker. Tællerne og pakkeoversigten er for alle
  registreringer, ikke kun den aktuelle side.
- Historisk abonnementsidentitet må ikke overføres til ny CVR. Historiske
  poster vises særskilt, men giver aldrig nye virksomheder adgang.

## Simulering under intern test

Efter operatørlogin er rigtige betalingsdata altid standardvisningen.
Vælg "Simulerede betalinger" for at afprøve abonnementer på egne fiktive
pilotvirksomheder. Start en testpakke, simulér fornyelse, betalingsproblem
eller opsigelse. Hver handling er markeret som test, logges privat og
er idempotent med et request-ID. Ingen virkelige penge opkræves, ingen
betalingskort indtastes, ingen adgangs- eller prøveperiodedata ændres.
En tom pilot viser 0, indtil testvirksomheder er oprettet.

Test og live adskilles i private tabeller og ved samtlige SQL-opslag.
Der findes ingen live betalingsskrivefunktion for klient eller operatør.
Rigtige betalingsposter skal senere komme fra autoriseret,
signaturverificeret betalingsintegration; ingen Stripe- eller anden
betalingsudbyder er tilkoblet nu.

## En fælles kundepilot-lås — ingen manuel oprydning

**Før** der åbnes for eksterne testvirksomheder skal ejeren aktivere
kundepilottilstanden i det separate pilotprojekt:

```sql
update kr_private.billing_config set customer_mode=true where singleton;
```

Dette er ét bevidst startskridt i pilotens release-checkliste. Fra næste
serverforespørgsel kan selv en operatør **ikke** læse testtællere,
testabonnementer eller registrere simulerede betalinger. Administrationssiden
skifter automatisk til rigtige data ved login/opdatering, og testknapperne
forsvinder. Simuleringer overføres aldrig til live-tabeller eller MRR.
Ingen testposter slettes eller omdannes til rigtige penge.

Aktivér IKKE betalingsintegration eller markér processor_connected før
en separat, verificeret integration er færdig, og ejeren har godkendt
betalingsvilkår og eventuelle gebyrer. Kundepilottilstand må gerne være
live-only med 0 kr registreret, mens virksomheder er i gratis prøve.

## Test

`db/pilot/verify_billing_overview.sql` køres kun i isoleret projekt/CI.
Den indsætter fiktive selskaber og test/future-provider poster i én transaktion
og ruller alt tilbage. Den kontrollerer anonym/almindelig bruger, start,
idempotens, afvisning af genbrug af ID med nye parametre, opsigelse,
restancer, fornyelse, pakkeaggregater, måneds- og refundberegning, fuld
test/live-adskillelse og kundepilotlåsen. Browserens login og betalinger
er mockdata; der er endnu ingen faktiske betalinger eller processor.

## Historiske betalinger
Migration 012 tilføjer et skrivebeskyttet RPC for 12 kalendermåneder, inkl.
indeværende måned, med indbetalt, tilbagebetalt og netto ekskl. moms pr. plan.
Månedsgrænser er København-tid. Refusioner tilhører den måned, hvor de
registreres, og planens kode gemmes på receipt-eventet (ikke på abonnementets
nuværende plan). Måneder uden registreringer viser 0, og en måned kan være
negativ. Historikken kan ikke bruges til at udlede historiske aktive kunder,
MRR, dækningsbidrag eller overskud. Månedsvalg genhenter oversigten og
genkontrollerer, om simulering stadig er tilladt.
