// Ten synthetic API rows across four trades, with two deliberately unavailable
// rows. No real Auth, mail, payment, Trustpilot request, or production writes.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=process.env.KR_PREVIEW_BASE||'http://127.0.0.1:8765/redesign/';
const origin='https://vnsjcvjmrjzgyxnwauxk.supabase.co';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath(),headless:true,args:['--no-sandbox']});
await mkdir('kr-screens',{recursive:true});
const rows=[
 ['Tømrer','Holstebro','7500',475],['Tømrer','Herning','7400',425],['Tømrer','Aarhus','8000',650],
 ['VVS','Holstebro','7500',650],['VVS','Skive','7800',550],['Mekaniker','Holstebro','7500',490],
 ['Automekaniker','Viborg','8800',null],['Entreprenør','Herning','7400',700],
 ['Tømrer','Holstebro','7500',400],['Tømrer','Holstebro','7500',300]
].map(([industry,city,postal_code,hourly_price_dkk_incl_vat],i)=>({
 id:'c2310000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
 company_name:'Fiktiv Pilotvirksomhed '+(i+1),industry,city,postal_code,hourly_price_dkk_incl_vat,
 region:'Midtjylland',work_type:'Fiktiv kompetence',description:'En udelukkende syntetisk testprofil',
 approved:i!==8,subscription_until:i===9?'2000-01-01T00:00:00Z':'2099-12-01T00:00:00Z',
 review_profile_url:i===0?'https://dk.trustpilot.com/review/example.invalid':i===1?'https://trustpilot.com.attacker.invalid/review/example.invalid':null,
 price_note:'Fiktiv prisnote',phone:'11111111',contact_email:'test@example.invalid'
}));
try{
 const context=await browser.newContext({viewport:{width:390,height:900}});
 const page=await context.newPage(),errors=[];let requests=0,mode='ok';
 page.on('pageerror',err=>errors.push(String(err)));
 page.on('request',req=>{assert.ok(req.url().startsWith(new URL(base).origin)||req.url().startsWith(origin),'no outside network');assert.ok(['GET','HEAD','OPTIONS'].includes(req.method()),'directory is read-only')});
 await page.route(origin+'/**',async route=>{
  const req=route.request(),u=new URL(req.url());
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'apikey,accept','access-control-allow-methods':'GET,OPTIONS'};
  if(req.method()==='OPTIONS')return route.fulfill({status:200,headers});
  requests++;assert.equal(req.method(),'GET');assert.equal(u.pathname,'/rest/v1/kr_directory_v1');
  assert.equal(req.headers().authorization,undefined);assert.equal(req.headers().cookie,undefined);
  assert.equal(u.searchParams.get('approved'),'eq.true');assert.ok(u.searchParams.get('subscription_until').startsWith('gt.'));
  for(const key of ['user_id','cvr','identity_version'])assert.ok(!u.searchParams.get('select').split(',').includes(key));
  if(mode==='error')return route.fulfill({status:500,headers,body:'{}'});
  const target=u.searchParams.get('id');assert.equal(u.searchParams.get('limit'),target?'1':'500');
  const data=target?rows.filter(r=>'eq.'+r.id===target):rows;
  // Include invalid rows in this mock deliberately; the frontend must hide them
  // even if the server response is unexpectedly stale/incorrect.
  return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(data)});
 });
 const count=async n=>{await page.getByText(n+' godkendte pilotvirksomheder matcher.',{exact:false}).waitFor();assert.equal(await page.locator('.company-list .firm-top').count(),n)};
 const names=()=>page.locator('.company-list .firm-info h3').allTextContents();
 const noOverflow=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.goto(base+'#find-virksomhed');
 await page.getByRole('button',{name:'Pilotvirksomheder'}).click();await count(8);
 assert.equal(new URL(page.url()).searchParams.get('catalog'),'pilot');
 assert.equal(await page.locator('.company-list .stars').count(),0);
 assert.equal(await page.getByRole('link',{name:'Se Trustpilot-anmeldelser'}).count(),1);
 assert.ok(!(await names()).some(x=>x.endsWith(' 9')||x.endsWith(' 10')));
 // Reload keeps explicitly selected pilot mode; no demo substitution.
 await page.reload();await count(8);
 await page.selectOption('#branch','Tømrer');await count(3);
 await page.selectOption('#sort','Laveste pris');
 assert.deepEqual(await names(),['Fiktiv Pilotvirksomhed 2','Fiktiv Pilotvirksomhed 1','Fiktiv Pilotvirksomhed 3']);
 await page.selectOption('#budget','Under 500 kr.');await count(2);
 await page.fill('#area','7500');await count(1);assert.deepEqual(await names(),['Fiktiv Pilotvirksomhed 1']);
 await page.fill('#area','Herning');await count(1);assert.deepEqual(await names(),['Fiktiv Pilotvirksomhed 2']);
 await page.selectOption('#branch','Alle brancher');await page.selectOption('#budget','Alle priser');await page.fill('#area','7500');await count(3);
 await page.selectOption('#branch','Mekaniker');await page.fill('#area','Hele Danmark');await count(2);
 assert.deepEqual(await names(),['Fiktiv Pilotvirksomhed 6','Fiktiv Pilotvirksomhed 7']);
 assert.match(await page.locator('.company-list .card').last().innerText(),/Kontakt for pris/);
 await page.selectOption('#budget','Under 500 kr.');await count(1);
 await page.selectOption('#budget','500 kr. og derover');await count(0);
 await page.getByRole('button',{name:'Nulstil filtre'}).click();await count(8);
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});await noOverflow()}
 await page.setViewportSize({width:390,height:900});await page.screenshot({path:'kr-screens/390-pilot-ten-company-directory.png',fullPage:true});
 // Deep link without a query flag still selects the pilot directory, never
 // a same-name fictional entity. The exact company ID reaches the offer link.
 await page.goto(base+'#virksomhed/'+rows[1].id);
 await page.getByRole('heading',{name:rows[1].company_name,exact:true}).waitFor();
 assert.equal(new URL(page.url()).searchParams.get('catalog'),'pilot');
 const offer=await page.getByRole('link',{name:'Anmod om et tilbud'}).getAttribute('href');
 assert.equal(new URL(offer,page.url()).searchParams.get('firm'),rows[1].id);
 assert.equal(await page.getByRole('link',{name:'Se anmeldelser på Trustpilot (virksomhedens link)'}).count(),0);
 // A previously visible listing becomes unavailable while tab is in background.
 rows[1].approved=false;
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await page.getByRole('heading',{name:'Virksomhedsprofilen er ikke tilgængelig'}).waitFor();
 assert.equal(await page.getByRole('link',{name:'Anmod om et tilbud'}).count(),0);
 await page.getByRole('link',{name:'Tilbage til søgeresultater',exact:false}).click();await count(7);
 mode='error';await page.getByRole('button',{name:'Pilotvirksomheder'}).click();
 await page.getByRole('button',{name:'Prøv igen'}).waitFor();
 assert.equal(await page.locator('.company-list .firm-top').count(),0);
 assert.match(await page.locator('#search-status').innerText(),/Ingen eksempeldata/);
 mode='ok';await page.getByRole('button',{name:'Prøv igen'}).click();await count(7);
 // Explicitly choosing examples remains possible in the protected design, but
 // does not change the meaning of the pilot mode or create any records.
 await page.getByRole('button',{name:'Eksempelvirksomheder'}).click();
 assert.equal(new URL(page.url()).searchParams.has('catalog'),false);
 assert.match(await page.locator('#search-status').innerText(),/fiktive eksempelvirksomheder/);
 assert.ok(requests>=5);assert.deepEqual(errors,[]);
 console.log('PASS: ten-company directory, 4 trades, location/budget/order, unavailable rows, exact deep link, focus revocation, fail closed, responsive and zero writes');
 await context.close();
}finally{await browser.close()}
