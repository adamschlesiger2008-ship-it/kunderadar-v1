# TED-importen med og uden XML

Sammenligningen er frosset ved **7. december 2026 kl. 19.31 dansk tid**. Alle 824 publikationer i det eksisterende 90-dages ACTIVE-søgsmål blev fundet i TEDs XML. De samme publikationsnumre og det samme ur blev brugt i alle tre optællinger. Forsøget læste kun fra offentlig TED og lokale filer.

| Datakilde og regel | Kontrolleret | Med mindst én fremtidig indsendelsesfrist |
| --- | ---: | ---: |
| Hidtidig import med TEDs felt `deadline` | 824 | 84 |
| TEDs felt `deadline-receipt-request` | 824 | 343 |
| XML med tilbud, prækvalifikation og interessetilkendegivelse, efter versionskontrol | 824 | 319 |

**235 flere netto med XML.** XML tilføjede 240 publikationsnumre og fjernede fem, som den gamle import talte med. Feltet `deadline` er for eForms knyttet til fristen for supplerende oplysninger. Det samlede modtagelsesfelt dækker modtagelsen af tilbud, ansøgninger om deltagelse og interessetilkendegivelser. 102 af de 319 havde en fremtidig deltagelses- eller interessefrist uden en fremtidig tilbudsfrist. 26 havde et åbent lot mærket som dynamisk indkøbssystem. [TEDs søgefelter](https://docs.ted.europa.eu/ODS/latest/reuse/field-list.html) · [Frister i eForms](https://docs.ted.europa.eu/eforms/latest/schema/procedure-lot-part-information.html)

Alle 24, som modtagelsesfeltet talte med og XML fjernede, var tidligere versioner med en identificeret rettelsesbekendtgørelse. I alt matchede 68 af de 824 til en erstattet kombination af bekendtgørelses-ID og version. Der var ingen dublerede publikationsnumre i søgningen, og ingen gentagen kombination af XML-ID og version. CPV-sættet var ens for alle 824 efter normalisering og deduplikering. Fristmængden varierede mellem modtagelsesfeltet og XML for 67, herunder de 24 med en afløst åben frist. Der var 318 bekendtgørelser med en fremtidig XML-frist på et lot med dansk udførelsessted. Én havde modstridende land og NUTS i samme lot og er uafklaret geografisk. [810013-2026](https://ted.europa.eu/en/notice/810013-2026/xml)

## Risiko for oversete danske muligheder

| Afgrænsning | Målt resultat |
| --- | --- |
| ACTIVE kontra ALL, samme 90 dage og dansk udførelsessted | ALL tilføjede 202 publikationer. Ingen af de 202 havde en fremtidig XML-indsendelsesfrist. Komplet XML-dækning på alle 1.026. |
| Dansk ordregiver uden dansk udførelsessted i indekset, samme 90 dage | 55 publikationer med komplet XML-dækning. 18 havde en fremtidig indsendelsesfrist. Af dem havde 14 et dansk ordregivermatch ved manglende struktureret udførelsessted, og fire kræver særskilt vurdering. |
| Dansk udførelsessted med publicering før 90-dagesgrænsen | 246 kandidatpublikationer i TED, hvoraf 245 havde en fremtidig frist i modtagelsesfeltet ved måletidspunktet. Mindst 121 var markeret som dynamiske indkøbssystemer i søgedata. Kontrollér dem særskilt fra almindelige udbudsfrister. |
| Danske opslag uden for TED | TED-dækningen omfatter ikke nationale opslag, der alene publiceres på udbud.dk. [Hjælp til udbud.dk](https://udbud.dk/hjaelp/hjaelpIndkoeb) |

90-dagesgrænsen udelukkede mindst ét konkret eForms-udbud med en fremtidig tilbudsfrist. **476509-2026** blev publiceret 10. juli, og XML bekræfter fristen 11. december kl. 13.00 dansk tid. **53819-2020** bruger det ældre TED-format, hvor den offentlige XML angiver en frist 31. december 2026 kl. 23.00. Den ældre kohorte er en separat dækningsundersøgelse. Der blev hentet XML for en stikprøve på 22 af de 246. Alle 19 eForms-filer i stikprøven havde fremtidige frister. De tre øvrige bruger det gamle TED-format, som eForms-parseren markerer som ikke understøttet. [476509-2026](https://ted.europa.eu/en/notice/476509-2026/xml) · [53819-2020](https://ted.europa.eu/en/notice/53819-2020/xml)

Ordregivers placering kan udvide kandidatsøgningen, men bør vises som ordregiverens sted. Blandt de uafklarede ligger et opslag med leveringsland Japan, et med Grønland, et globalt indkøbssystem og et opslag med flere europæiske ordregivere. Danmark-valget er derfor utilstrækkeligt som landefilter for alle danske leverandørers relevante muligheder. [810599-2026](https://ted.europa.eu/en/notice/810599-2026/xml) · [822052-2026](https://ted.europa.eu/en/notice/822052-2026/xml) · [793022-2026](https://ted.europa.eu/en/notice/793022-2026/xml) · [839451-2026](https://ted.europa.eu/en/notice/839451-2026/xml)

## Hastighed og omkostninger

- Den lokale HTTP-handler mod TED hentede 824 rækker på fire sider med HTTP 200 og brugte **21,5 sekunder** i alt. Produktionskandidaten bruger op til 250 rækker pr. side, 15 sekunders timeout pr. kald og et samlet søgebudget på 90 sekunder. TED dokumenterer 250 rækker og 10.000 felter pr. side ved paginering. [TED Search API](https://docs.ted.europa.eu/ODS/latest/reuse/search-api.html)
- Direkte download blev ramt af **syv HTTP 429** i den første indsamling trods pacing. TED angiver 600 bekendtgørelsesdownloads pr. seks minutter og højst tre samtidige bulkdownloads. Tre månedsarkiver og fem dagspakker gav cirka **1,30 GB** download. Der blev kun udtrukket relevante filer. Forsøg med den dokumenterede sti `/packages/notice/…` gav 404 for de prøvede pakker. TEDs eksempelsti `/packages/…` leverede pakkerne. [TED fair usage](https://ted.europa.eu/en/news/fair-usage-policy-on-ted) · [TEDs bulkeksempler](https://docs.ted.europa.eu/ODS/latest/reuse/download-direct.html)
- En lokal XML-kørsel over godt 1.080 dokumenter brugte cirka **2,9 sekunder** til læsning og sammenligning og cirka **256 MiB** i proces-RSS. Det er en lokal måling og skal ikke tolkes som en måling af Supabase CPU-forbrug. XML-batchen hører uden for en Edge Function med grænser på 256 MB, 2 sekunders CPU-tid og 150 sekunders ventetid for svar. [Supabase Edge-grænser](https://supabase.com/docs/guides/functions/limits)
- Ekstra abonnementsudgift forventes at være **0** for den afprøvede løsning. TED er offentligt tilgængelig, standard GitHub-hostede runners er gratis for offentlige repos, og den eksisterende daglige kørsel har samme antal Supabase-kald. Cirka 30 månedlige kald er under Free-kvoten på 500.000. Det samlede projekts øvrige forbrug er ikke målt her. [TED Search API](https://docs.ted.europa.eu/api/latest/search.html) · [GitHub Actions-priser](https://docs.github.com/en/actions/concepts/billing-and-usage) · [Supabase-kvoter](https://supabase.com/docs/guides/functions/pricing)

## Genkørsel

```sh
python3 tools/ted_xml/collect_snapshot.py ./ted-snapshot --search-only
python3 tools/ted_xml/collect_snapshot.py ./ted-snapshot --archives ./ted-pakker --cohort active --cohort all --cohort buyer
cd supabase/functions/ted-import
npm ci --ignore-scripts --no-audit --no-fund
npx --yes --package=deno@2.9.6 deno run --allow-read=../../../ted-snapshot audit.ts ../../../ted-snapshot/search.json ../../../ted-snapshot/xml
```

Audit-output viser de præcise ID-lister, XML-dækningen pr. søgning og fejl. Arkiverne og den lokale datasnapshot er ikke nødvendige for CI. [Udrulnings- og tilbageføringsplan](ted-production-release.md)
