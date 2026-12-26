# Supabase-preview for TED XML

Den 7. december 2026 blev `ted-import-xml-preview` installeret som en selvstændig Edge Function i KundeRadar. Version 1 er aktiv. Kandidaten stammer fra revision `e8605b33497ac9b67e7a2bf57a85fe9cbc09e27f` på `ted-xml-validation`. [GitHub Actions](https://github.com/adamschlesiger2008-ship-it/kunderadar-v1/actions/runs/47898104389)

Preview-indgangen bruger en kortlivet, særskilt testnøgle, som udløber automatisk. KundeRadar-nøgler og kundeadgang blev ikke ændret. `TED_ENABLE_STAGING_WRITES` og `TED_USE_RECEIPT_DEADLINES` er fastsat til `false` i preview-indgangen. Udgående HTTP fra handleren er begrænset til TEDs søge-endpoint. Der er ingen tidsplan for preview-funktionen. Et opslag i `cron.job` fandt nul preview-jobs.

| Live-test | HTTP | Resultat |
| --- | ---: | --- |
| Læsekald uden testnøgle | 403 | Afvist |
| Læsekald med forkert testnøgle | 403 | Afvist |
| Godkendt `dry_run=receipt` | 200 | 824 vurderet, 84 med det gamle felt og 343 med modtagelsesfeltet |
| Godkendt POST uden dry-run-parameter | 409 | Skrivebeskyttelsen afviste kaldet |
| Godkendt `dry_run=1` med fire XML-fixtures | 200 | 824 vurderet, fire dækket af XML. Tallet steg fra 84 til 88. |

De fire XML-fixtures gav fremtidige frister for `841504-2026`, `841648-2026`, `842268-2026` og `842586-2026`. Preview-testens tal på 88 er en ny måling med fire XML-filer. [Den fulde sammenligning](ted-full-comparison-2026-12-07.md) dokumenterer de 319 fra det komplette 824-dokumenters datasæt.

Før- og eftermålingen af `public.kr_ted_notices` viste samme 893 rækker, samme seneste `last_seen_at` (7. december 2026 kl. 05.06.26 UTC) og samme fingeraftryk af samtlige rækker. Den eksisterende `ted-import` var fortsat aktiv på version 5 med samme Supabase-pakkefingeraftryk, og dens daglige GitHub-workflow blev ikke ændret.

Installeret preview-pakkefingeraftryk i Supabase er `1cced22fbaa0309c0431232870e1468fb977ee16db867df1e0577ac9205a0a91`.
