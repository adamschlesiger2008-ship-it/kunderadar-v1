# TED XML-validering i KundeRadar

Status pr. 7. december 2026. Python-regressionerne og Supabase-importens TypeScript-handler kører i GitHub Actions på `ted-xml-validation`. XML-valideringen er afprøvet lokalt og i CI med fast ur, lokale filer og simulerede HTTP-kald. Supabase version 5 kører fortsat i produktion. Undersøgelsen brugte læseforespørgsler på den eksisterende staging-tabel.

## Hvad dry run måler

Den eksisterende `ted-import` henter unikke publikationsnumre fra TED med `scope=ACTIVE`, dansk udførelsessted, `form-type=competition` og 90 dages publikationsvindue. `imported` tæller stagingrækker, mens `withFutureDeadline` tæller rækker med mindst én fremtidig frist.

Den nye handler kan i en isoleret instans modtage `POST ?dry_run=1` med den eksisterende autentifikation og et JSON-array med eForms XML. Den returnerer dækning, før- og eftertal, publikationsnumre tilføjet eller fjernet fra fristoptællingen og ændringer i frister og CPV. XML matches på publikationsnummer med eller uden indledende nuller. Frister tages fra delkontrakter og sammenlignes som tidspunkter. Uden eksplicit tidszone antages dansk tid. Uden klokkeslæt antages dagens slutning. Ved den gentagne time ved vintertid vælges det tidligste tidspunkt, og ugyldige danske klokkeslæt behandles som manglende frist. En rettelse kan kun undertrykke den angivne kombination af bekendtgørelses-ID og version, når den tidligere XML også findes i datasættet. En bekendtgørelse med flere delkontrakter tælles én gang.

De ni XML-fixtures i `tools/ted_xml/fixtures` er komprimerede, reducerede kopier af de offentlige TED-bekendtgørelser med samme publikationsnumre. De bevarer de testede felter og strukturer. Kildeeksempel [00839785-2026](https://ted.europa.eu/en/notice/00839785-2026/xml).

XML-dækningen er begrænset til de medsendte dokumenter. Bekendtgørelser uden XML matches efter søgedataenes frister. Matchscore, ordregiverfallback, beløb og notifikationer er uden for den eksisterende staging-import. Den normale importvej bruger fortsat søgedata og foretager ét samlet staging-upsert. Dry run returnerer, før handleren når databasekaldet.

## Undersøgelse af 88 og 97

| Tidspunkt (dansk tid) | Måling | I alt | Med fremtidig frist |
| --- | --- | ---: | ---: |
| 1. december kl. 18.06 og 18.16 | To [importkørsler](https://github.com/adamschlesiger2008-ship-it/kunderadar-v1/actions/runs/46699178351) med samme [resultat](https://github.com/adamschlesiger2008-ship-it/kunderadar-v1/actions/runs/46701124314) | 833 hver | 97 hver |
| 3. december omkring kl. 18.10 | [Diagnostik](https://github.com/adamschlesiger2008-ship-it/kunderadar-v1/actions/runs/47159180336), ACTIVE, dagens publikationer med | 832 | 99 |
| Samme diagnostik | ACTIVE, dagens publikationer udeladt | 818 | 96 |
| Samme diagnostik | ALL, dagens publikationer med | 1.028 | 99 |
| 7. december kl. 06.06 | [Import](https://github.com/adamschlesiger2008-ship-it/kunderadar-v1/actions/runs/47753831255), bekræftet ved læsning af seneste staging-kohorte | 824 | 87 |

Tallet 88 kunne ikke knyttes til en kørsel eller en ID-liste i den gennemgåede historik. De to 97-kørsler logger summer, og stagingtabellen opdateres med upsert pr. publikationsnummer. Derfor kan forskellen på ni ikke afstemmes pr. ID med de tilgængelige data.

Den arkiverede diagnostik fra 3. december indeholdt dog ID-lister. Sammenlignet med 7. decembers 87 har den 79 fælles, 20 kun i den ældre måling og 8 kun i den nyere. Dagens publikationer ændrede den samtidige optælling med 3 i diagnostikken. Skift fra ACTIVE til ALL ændrede den samlede søgemængde med 196, mens de 99 ID'er med fremtidig frist var de samme.

Seks af de ni XML-fixtures fandtes i 7. decembers seneste staging-kohorte. Genafspilning med importens eget tidspunkt gav **2 med fremtidig frist før XML og 6 efter XML** på de samme seks publikationer. Det er en målrettet stikprøve, så resultatet kan ikke overføres til samtlige 824 rækker.

| Publikation | Søgedata (UTC) | XML-frist (UTC) |
| --- | --- | --- |
| 839785-2026 | 15. dec. 2026 15.00 | 11. jan. 2027 08.00 |
| 840633-2026 | 29. jan. 2027 13.00 | 8. feb. 2027 13.00 |
| 841504-2026 | Tom | 21. jan. 2027 11.00 |
| 841648-2026 | Tom | 5. jan. 2027 11.00 |
| 842268-2026 | Tom | 27. jan. 2027 11.00 |
| 842586-2026 | Tom | 8. dec. 2026 11.00 |

## Gentag lokalt

```sh
python3 -m unittest discover -s tools/ted_xml -v
cd supabase/functions/ted-import
npm ci --ignore-scripts --no-audit --no-fund
npx --yes --package=deno@2.9.6 deno check index.ts
npx --yes --package=deno@2.9.6 deno test --allow-read=../../../tools/ted_xml/fixtures
```

Deno-testene tillader kun fillæsning fra fixture-mappen. De gennemfører den normale HTTP-import mod en simuleret database og kontrollerer, at dry run og ufuldstændig paginering ikke foretager databasekald. En eventuel senere aktivering af XML i den skrivende import bør baseres på et komplet, tidsstemplet TED-datasæt med dækningsgrad og før/efter-ID'er. Afstemning af 88 kræver kørselslink eller et arkiveret ID-udtræk.

Den efterfølgende [fulde sammenligning af 824 publikationer](ted-full-comparison-2026-12-07.md) dokumenterer resultaterne for de gamle søgedata, TEDs modtagelsesfelt og XML.
