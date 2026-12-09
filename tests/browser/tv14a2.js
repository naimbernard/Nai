const pp=require('puppeteer-core');(async()=>{const b=await pp.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});const errs=[];const o={};const w=t=>new Promise(r=>setTimeout(r,t));
const p=await b.newPage();p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/fonts.googleapis|ERR_|403/.test(m.text()))errs.push(m.text())});await p.setRequestInterception(true);p.on('request',r=>/fonts\.g/.test(r.url())?r.abort():r.continue());await p.setViewport({width:1300,height:900});
const cdp=await p.target().createCDPSession();await cdp.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:'/tmp/dl'});
try{
await p.goto('http://localhost:8800/');await w(800);await p.evaluate(()=>localStorage.clear());
await p.goto('http://localhost:8800/login');await w(1200);await p.type('#lUser','kadri');await p.type('#lPass','jfm2026');await p.focus('app-slide-verify .slider');await p.keyboard.press('End');await p.click('#lBtn');await w(1800);
const pg=()=>'ion-router-outlet .ion-page:not(.ion-page-hidden) ';
const txt=s=>p.evaluate(s=>(document.querySelector(s)||{}).innerText||'',s);
const tab=async v=>{await p.evaluate(v=>document.querySelector(`ion-segment-button[value=${v}]`).click(),v);await w(900)};
const btn=async(re,scope='')=>p.evaluate((re,scope)=>{const x=[...document.querySelectorAll(scope+'ion-button')].find(x=>new RegExp(re,'i').test(x.innerText));if(x){x.click();return true}return false},re,scope);
const yes=async()=>{await w(500);await p.evaluate(()=>{const x=[...document.querySelectorAll('ion-alert button')].find(x=>/yes/i.test(x.innerText));x&&x.click()});await w(900)};
await p.goto('http://localhost:8800/buildings/b0');await w(1500);
o.tabs=await p.evaluate(()=>[...document.querySelectorAll('ion-segment-button')].map(x=>x.innerText.trim()).filter(Boolean).slice(0,12));
o.facts=(await txt('app-facts')).replace(/\n/g,' | ');
await btn('Edit dates','app-facts ');await w(400);await p.evaluate(()=>{const i=document.querySelector('app-facts ion-input');i.value='2026-09-30';i.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'2026-09-30'}}))});await w(800);
o.facts2=(await txt('app-facts')).split('\n').slice(0,4).join(' ');
// site
await tab('site');o.site=(await txt('app-site')).slice(0,300).replace(/\n/g,' | ');await p.screenshot({path:'/tmp/v14_site.png',fullPage:true});
await btn('^Edit$','app-site ');await w(400);await p.evaluate(()=>{const t=[...document.querySelectorAll('app-site ion-textarea')][1];const ta=t.querySelector('textarea');ta.value='Key safe 4471 by bin store';ta.dispatchEvent(new Event('input',{bubbles:true}))});await w(200);await btn('Save site','app-site ');await w(900);
o.siteSaved=(await txt('app-site')).includes('Key safe 4471');
await btn('Add asset','app-site ');await w(500);
await p.evaluate(()=>{const ins=[...document.querySelectorAll('app-site .card-pad .card-pad ion-input input')];const set=(i,v)=>{ins[i].value=v;ins[i].dispatchEvent(new Event('input',{bubbles:true}))};set(0,'Roof safety system');set(4,'2025-11-01');set(5,'12')});await w(200);await btn('Save asset','app-site ');await w(900);
o.asset=await p.evaluate(()=>[...document.querySelectorAll('app-site ion-item')].map(x=>x.innerText).find(t=>/Roof safety/.test(t))?.replace(/\n/g,' | '));
await p.evaluate(()=>{const it=[...document.querySelectorAll('app-site ion-item')].find(x=>/Roof safety/.test(x.innerText));[...it.querySelectorAll('ion-button')].find(b=>/serviced/i.test(b.innerText)).click()});await yes();
o.asset2=await p.evaluate(()=>[...document.querySelectorAll('app-site ion-item')].map(x=>x.innerText).find(t=>/Roof safety/.test(t))?.replace(/\n/g,' | '));
await btn('Download PDF','app-site ');await w(1500);o.assetPdf=await p.evaluate(()=>window.JFM_LAST_PDF&&[window.JFM_LAST_PDF.title,window.JFM_LAST_PDF.sections[0].body.length]);
// calendar
await tab('calendar');o.cal=await p.evaluate(()=>[document.querySelector('app-calendar .mt').innerText,document.querySelectorAll('app-calendar .ev').length,document.querySelectorAll('app-calendar ion-item').length]);await p.screenshot({path:'/tmp/v14_cal.png',fullPage:true});
await btn('›','app-calendar ');await w(300);o.cal2=await txt('app-calendar .mt');
// compliance
await tab('compliance');o.comp=(await txt('app-compliance')).slice(0,200).replace(/\n/g,' | ');
await p.evaluate(()=>[...document.querySelectorAll('app-compliance ion-button')].find(b=>/record renewal/i.test(b.innerText)).click());await yes();o.comp2=(await txt('app-compliance')).match(/last done[^\n|]*/)?.[0];
// inspection
await tab('inspection');await btn('Start site inspection');await w(1200);
const n=await p.evaluate(()=>document.querySelectorAll('app-inspection ion-segment').length);o.inspN=n;
for(let k=0;k<n;k++){await p.evaluate((k,v)=>{const s=document.querySelectorAll('app-inspection ion-segment')[k];s.value=v;s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:v}}))},k,k<2?'issue':'ok');await w(60)}
await w(600);
for(let k=0;k<2;k++){await p.evaluate((k)=>{const i=document.querySelectorAll('app-inspection ion-item.issue ion-input')[k];i.value='Broken item '+k;i.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'Broken item '+k}}))},k);await w(300)}
o.prog=await txt('app-inspection .pill');
await btn('Finish inspection');await yes();await w(1500);
o.rec=(await txt('app-inspection')).slice(0,700).replace(/\n/g,' | ');await p.screenshot({path:'/tmp/v14_insp.png',fullPage:true});
await btn('^Download PDF$','app-inspection ');await w(1500);o.inspPdf=await p.evaluate(()=>[window.JFM_LAST_PDF.title,window.JFM_LAST_PDF.sections.map(s=>(s.title||'')+':'+s.body.length)]);
// assign an issue
await p.evaluate(()=>{const s=document.querySelector('app-inspection .iss ion-select');s.value='u-alex';s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'u-alex'}}))});await w(1000);o.assigned=await p.evaluate(()=>document.querySelector('app-inspection .iss').innerText.replace(/\n/g,' | '));
// documents survey
await tab('documents');await p.evaluate(()=>{const t=document.querySelector('app-documents ion-textarea textarea');t.value='1. Fire door to flat 12 is damaged and does not close. Replace. Priority: High\n2. The roof is in good condition.\n3. Cracked render to the rear elevation requires repair.';t.dispatchEvent(new Event('input',{bubbles:true}))});await w(200);
await btn('Find issues');await w(1200);o.draft=await p.evaluate(()=>[document.querySelector('ion-modal ion-title')?.innerText,[...document.querySelectorAll('ion-modal ion-input input')].map(i=>i.value)]);
await p.screenshot({path:'/tmp/v14_draft.png'});
await btn('Confirm and create','ion-modal ');await w(1500);o.docs=(await txt('app-documents')).match(/Fire risk assessment \(pasted\)[^\n]*/)?.[0];
await tab('works');o.works=await p.evaluate(()=>[...document.querySelectorAll('app-task-card h2')].map(x=>x.innerText).slice(0,8));
// task detail: step owner + note attachment
await p.evaluate(()=>[...document.querySelectorAll('app-task-card ion-item')].find(x=>/Fire door to flat 12/.test(x.innerText)).click());await w(1300);
o.source=await p.evaluate(()=>document.querySelector('ion-modal').innerText.match(/Raised from[^\n]*/)?.[0]);
await p.type('ion-modal form.add ion-input input','Get two quotes');
await p.evaluate(()=>{const s=document.querySelectorAll('ion-modal .add ion-select')[0];s.value='u-alex';s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'u-alex'}}));const d=document.querySelector('ion-modal .add ion-input[type=date] input');d.value='2026-12-20';d.dispatchEvent(new Event('input',{bubbles:true}))});await w(200);
await p.evaluate(()=>document.querySelector('ion-modal form.add #lBtn').click());await w(1000);
o.step=await p.evaluate(()=>[...document.querySelectorAll('ion-modal ion-item')].map(x=>x.innerText).find(t=>/two quotes/.test(t))?.replace(/\n/g,' | '));
require('fs').writeFileSync('/tmp/quote.txt','Quote from Northway: £1,200');const fi=await p.$('ion-modal .att input');await fi.uploadFile('/tmp/quote.txt');await w(300);
const forms=await p.$$('ion-modal form.add');const ni=await forms[1].$('ion-input input');await ni.type('Quote attached');await p.evaluate(()=>document.querySelectorAll('ion-modal form.add')[1].querySelector('#lBtn').click());await w(1200);
o.note=await p.evaluate(()=>[...document.querySelectorAll('ion-modal .nt')].map(x=>x.innerText.replace(/\n/g,' | ')));
await p.screenshot({path:'/tmp/v14_detail.png',fullPage:true});
await btn('Close','ion-modal ');await w(600);
await tab('history');o.hist=(await txt('ion-content .page')).slice(0,600).replace(/\n/g,' | ');
// resident
const r=await b.newPage();r.on('pageerror',e=>errs.push('res:'+e.message));await r.setViewport({width:400,height:860,isMobile:true});await r.goto('http://localhost:8800/login');await w(1200);await r.type('#lUser','flat42.patel');await r.type('#lPass','jfm2026');await r.click('#lBtn');await w(1800);
await r.goto('http://localhost:8800/buildings/b0');await w(1500);o.resTabs=await r.evaluate(()=>[...document.querySelectorAll('ion-segment-button')].map(x=>x.innerText.trim()));
await r.evaluate(()=>document.querySelector('ion-segment-button[value=documents]').click());await w(900);o.resDocs=await r.evaluate(()=>document.querySelector('app-documents')?.innerText.replace(/\n/g,' | '));
}catch(e){o.FAIL=e.message.slice(0,200)}
console.log(JSON.stringify(o,null,1),errs);await b.close()})();
