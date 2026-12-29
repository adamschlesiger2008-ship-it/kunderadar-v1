import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const base=process.env.KR_PREVIEW_BASE||'http://127.0.0.1:8765/redesign/';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath(),headless:true,args:['--no-sandbox']});
await mkdir('kr-screens',{recursive:true});
try{
 for(const width of [1440,768,390,320]){
  const context=await browser.newContext({viewport:{width,height:900},deviceScaleFactor:1});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',err=>errors.push(String(err)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text()+' @ '+m.location().url)});
  page.on('response',r=>{if(r.status()>=400)errors.push('HTTP '+r.status()+' '+r.url())});
  const paths=[['forside','Din næste opgave starter her.'],['find-virksomhed','Find den rette virksomhed'],['virksomhed/vestjysk','Vestjysk Tømrerfirma'],['opret-opgave','Hvad skal du have lavet?'],['find-udbud','Find din næste opgave'],['priser','Din næste kunde er tættere på'],['dashboard','Velkommen tilbage!']];
  for(const [path,heading] of paths){
   await page.goto(base+'#'+path);
   await page.getByRole('heading',{name:heading,exact:true}).waitFor();
   await page.locator('main').evaluate(el=>Promise.all([...el.querySelectorAll('img')].map(i=>i.decode())));
   const overflow=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,elements:[...document.querySelectorAll('body *')].map(el=>({tag:el.tagName,cls:typeof el.className==='string'?el.className:'',right:el.getBoundingClientRect().right,left:el.getBoundingClientRect().left})).filter(x=>x.right>innerWidth+1||x.left < -1).slice(0,20)}));
   assert.ok(overflow.scrollWidth<=overflow.width,width+' overflow on '+path+': '+JSON.stringify(overflow));
   assert.ok(await page.locator('main h1').count()===1);
   if([1440,390].includes(width))await page.screenshot({path:'kr-screens/'+width+'-'+path.replace('/','-')+'.png',fullPage:true});
  }
  assert.deepEqual(errors,[],width+' JS/console errors');
  console.log('7 routes checked at',width+'px');
  await context.close();
 }
 // Test user paths and mocked REST response – no production writes, never real data.
 const context=await browser.newContext({viewport:{width:390,height:844}});
 const page=await context.newPage();let writes=0,mode='ok';
 page.on('request',req=>{if(!['GET','HEAD','OPTIONS'].includes(req.method()))writes++});
 await page.route('https://vnsjcvjmrjzgyxnwauxk.supabase.co/rest/v1/**',async route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({status:200,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'apikey,accept','access-control-allow-methods':'GET,OPTIONS'}});
  if(mode==='error')return route.fulfill({status:500,headers:{'access-control-allow-origin':'*'},body:'{}'});
  return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify([{id:'10000000-0000-4000-8000-000000000011',company_name:'<img src=x onerror=alert(1)> Testfirma',industry:'Tømrer',city:'Holstebro',region:'Midtjylland',work_type:'Montering',approved:true,subscription_until:'2099-12-01T00:00:00Z',description:'En testprofil',review_profile_url:'https://dk.trustpilot.com/review/example.invalid'}])});
 });
 await page.goto(base);await page.getByRole('button',{name:'Tømrer',exact:true}).click();
 await page.locator('.company-list .card').first().waitFor();
 assert.equal(await page.locator('.company-list .card').count(),3);
 await page.selectOption('#sort','Laveste pris');
 assert.match(await page.locator('.company-list .card').first().innerText(),/Holstebro Byg/);
 await page.selectOption('#budget','Under 500 kr.');
 assert.equal(await page.locator('.company-list .firm-top').count(),2);
 await page.getByRole('link',{name:'Se profil'}).first().click();
 await page.getByRole('button',{name:'Anmod om et tilbud'}).click();
 await page.fill('#job-description','Jeg vil gerne have bygget en terrasse.');
 await page.getByRole('button',{name:'Se forhåndsvisning'}).click();
 assert.match(await page.locator('#job-preview').innerText(),/ikke offentliggjort/);
 await page.getByRole('link',{name:'Find virksomhed',exact:true}).click();
 await page.getByRole('button',{name:'Pilotvirksomheder'}).click();
 await page.getByText('1 godkendte pilotvirksomheder matcher.',{exact:false}).waitFor();
 assert.equal(await page.locator('.company-list .firm-top').count(),1);
 assert.match(await page.locator('.company-list').innerText(),/Kontakt for pris/);
 assert.equal(await page.locator('.company-list img').count(),0);
 assert.equal(await page.locator('.company-list .stars').count(),0);
 assert.equal(await page.locator('#sort').inputValue(),'Navn A-Å');
 assert.equal(await page.locator('#sort option').count(),2);
 assert.equal(await page.getByRole('link',{name:'Se Trustpilot-anmeldelser'}).getAttribute('href'),'https://dk.trustpilot.com/review/example.invalid');
 mode='error';
 await page.getByRole('button',{name:'Pilotvirksomheder'}).click();
 await page.getByRole('button',{name:'Prøv igen'}).waitFor();
 assert.equal(await page.locator('.company-list .firm-top').count(),0);
 assert.equal(writes,0);
 console.log('Browser user flows: categories, filters, profile, draft preview, real read, safe content, error state; zero write requests');
 await context.close();
}finally{await browser.close()}
