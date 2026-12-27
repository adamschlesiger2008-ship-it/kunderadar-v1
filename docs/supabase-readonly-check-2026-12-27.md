# Supabase læsebaseret opfølgning – 27. december 2026

Alle kontroller i denne note er læsninger af metadata eller aggregerede data.
Ingen brugere, betalinger, tabeller, miljøvariabler, jobs eller udsendelser er
ændret. Stagingbaseline og importforslag opbevares lokalt, ikke i repositoryet.

## Verificeret i det aktuelle projekt

| Kontrol | Resultat |
| --- | --- |
| Offentlige applikationstabeller | 14 |
| Tabeller med RLS aktiveret | 14 af 14 |
| RLS-regler | 24 |
| `kr_ted_notices` | 979, alle pending |
| Seneste importerede `last_seen_at` | 15. december 2026 05.30 UTC |
| Klienters adgang til staging | Ingen direkte SELECT for anon/authenticated |
| `kr_user_settings` | Ejerregler for SELECT, INSERT og UPDATE |
| `kr_test_subscriptions` | Ejer-SELECT; direkte INSERT/UPDATE af kontrollerede felter afvist af privilegier |
| `kr_service_listings.approved/subscription_until` | Direkte INSERT/UPDATE ikke tilladt for authenticated; indsættelsesregel kræver falsk/NULL |
| Testabonnementer | 1 aktiv række; ikke en verificeret livebetaling |
| Alarmer | `sending_enabled=false`, 0 præferencer, 0 outbox-rækker |
| Supabase pg_cron | 0 registrerede jobs |

Supabase-advisor gennemførte security, performance og health. Ingen
kritiske fund ved den anvendte minimumssværhedsgrad warning; fire
advarselskategorier: deaktiveret kontrol mod lækkede adgangskoder, `pg_net`
i public, seks RLS-regler med potentielt unødig funktionsgenberegning og
to tilfælde af flere permissive SELECT-regler. Sidstnævnte er
performanceadvarsler, ikke bevis for datalæk.

- [Adgangskodesikkerhed](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection)
- [Extension in public](https://supabase.com/docs/guides/database/database-linter?lint=0014_extension_in_public)
- [RLS initplan](https://supabase.com/docs/guides/database/database-linter?lint=0003_auth_rls_initplan)
- [Multiple permissive policies](https://supabase.com/docs/guides/database/database-linter?lint=0006_multiple_permissive_policies)

## Afgrænsning

RLS-regler og privilegier er verificeret som metadata, ikke ved forsøg med
to rigtige kundesessioner. Klientens globale browsercache i `app.js` er
stadig et særskilt login-/kontoisoleringsproblem, selv om serverens
`kr_user_settings`-ejerregler er korrekte. Stripe-webhook, login og
alarmudsendelse er ikke end-to-end-verificeret. Den aktive
GitHub-import og det offentlige statiske feed er uændrede.

Før første betalende pilot: ret kontoisolering, verificér to isolerede
testkonti, gennemfør Stripe-testflow uden livebetaling, og test alarm
med eksplicit opt-in og afsendelse slået fra, indtil særskilt godkendelse.
