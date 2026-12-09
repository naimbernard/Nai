const pp=require('puppeteer-core');(async()=>{const b=await pp.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});const errs=[];const o={};const w=t=>new Promise(r=>setTimeout(r,t));
const p=await b.newPage();p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/fonts.googleapis|ERR_|403/.test(m.text()))errs.push(m.text())});await p.setRequestInterception(true);p.on('request',r=>/fonts\.g/.test(r.url())?r.abort():r.continue());await p.setViewport({width:1300,height:900});
const cdp=await p.target().createCDPSession();await cdp.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:'/tmp/dl'});
const btn=async(re,scope='')=>p.evaluate((re,scope)=>{const x=[...document.querySelectorAll(scope+'ion-button')].find(x=>new RegExp(re,'i').test(x.innerText));if(x){x.click();return true}return false},re,scope);
const yes=async()=>{await w(500);await p.evaluate(()=>{const x=[...document.querySelectorAll('ion-alert button')].find(x=>/yes/i.test(x.innerText));x&&x.click()});await w(1200)};
try{
await p.goto('http://localhost:8800/');await w(800);await p.evaluate(()=>localStorage.clear());
await p.goto('http://localhost:8800/login');await w(1200);await p.type('#lUser','kadri');await p.type('#lPass','jfm2026');await p.focus('app-slide-verify .slider');await p.keyboard.press('End');await p.click('#lBtn');await w(1800);
await p.goto('http://localhost:8800/buildings/b0');await w(1500);
await p.evaluate(()=>document.querySelector('ion-segment-button[value=people]').click());await w(1000);
o.head=await p.evaluate(()=>document.querySelector('app-people .row-head').innerText.replace(/\n/g,' | '));
o.rows=await p.evaluate(()=>document.querySelectorAll('app-people tbody tr').length);
await p.screenshot({path:'/tmp/v14_people.png',fullPage:false});
await btn('Fire list','app-people ');await w(1500);o.fire=await p.evaluate(()=>[window.JFM_LAST_PDF.title,window.JFM_LAST_PDF.sections.map(s=>s.title+':'+s.body.length)]);
// open flat 42
await p.evaluate(()=>[...document.querySelectorAll('app-people tbody tr')].find(r=>/^Flat 42/.test(r.innerText)).click());await w(1200);
o.det=await p.evaluate(()=>document.querySelector('ion-modal ion-content').innerText.slice(0,600).replace(/\n/g,' | '));
await p.screenshot({path:'/tmp/v14_res.png'});
await btn('Edit details','ion-modal ');await w(600);
await p.evaluate(()=>{const ins=[...document.querySelectorAll('ion-modal ion-input input')];const i=ins[1];i.value='07700 900111';i.dispatchEvent(new Event('input',{bubbles:true}))});await w(200);
await btn('Save details','ion-modal ');await w(500);o.sure=await p.evaluate(()=>document.querySelector('ion-alert')?.innerText.replace(/\n/g,' | '));await yes();
o.saved=await p.evaluate(()=>document.querySelector('ion-modal ion-content').innerText.includes('07700 900111'));
await p.evaluate(()=>document.querySelector('ion-modal ion-segment-button[value=account]').click());await w(800);o.acc=await p.evaluate(()=>document.querySelector('ion-modal ion-content').innerText.slice(0,500).replace(/\n/g,' | '));
await btn('Close','ion-modal ');await w(700);
// mail merge
await btn('Write letters','app-people ');await w(700);
o.mm=await p.evaluate(()=>[document.querySelector('app-people .preview').innerText.slice(0,200).replace(/\n/g,' | '),[...document.querySelectorAll('app-people ion-button')].map(b=>b.innerText).find(t=>/Create/i.test(t))]);
await btn('^Create','app-people ');await w(500);o.mmSure=await p.evaluate(()=>document.querySelector('ion-alert')?.innerText.replace(/\n/g,' | '));await yes();await w(1500);
o.letters=await p.evaluate(()=>window.JFM_LAST_PDF&&[window.JFM_LAST_PDF.type,window.JFM_LAST_PDF.count,window.JFM_LAST_PDF.letters[0].subject]);
// tenants with money blocked
await btn('Write letters','app-people ');await w(600);
await p.evaluate(()=>{const s=[...document.querySelectorAll('app-people ion-select')][1];s.value='tenants';s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'tenants'}}))});await w(500);
o.block=await p.evaluate(()=>{const c=[...document.querySelectorAll('app-people ion-button')].find(b=>/Create/i.test(b.innerText));return [document.querySelector('app-people .warn')?.innerText,c?.disabled,c?.innerText]});
// flat 42 documents shows letter
await p.evaluate(()=>[...document.querySelectorAll('app-people tbody tr')].find(r=>/^Flat 42/.test(r.innerText)).click());await w(1200);
await p.evaluate(()=>document.querySelector('ion-modal ion-segment-button[value=documents]').click());await w(800);o.docs=await p.evaluate(()=>document.querySelector('ion-modal ion-content').innerText.slice(0,300).replace(/\n/g,' | '));
await btn('Close','ion-modal ');await w(600);
// leaseholder sees her letter
const r=await b.newPage();r.on('pageerror',e=>errs.push('res:'+e.message));await r.setViewport({width:400,height:860,isMobile:true});await r.goto('http://localhost:8800/login');await w(1200);await r.type('#lUser','flat42.patel');await r.type('#lPass','jfm2026');await r.click('#lBtn');await w(1800);
await r.goto('http://localhost:8800/buildings/b0');await w(1500);await r.evaluate(()=>document.querySelector('ion-segment-button[value=documents]').click());await w(900);o.resLetters=await r.evaluate(()=>document.querySelector('app-documents').innerText.slice(0,200).replace(/\n/g,' | '));
o.resNoPeople=await r.evaluate(()=>!document.querySelector('ion-segment-button[value=people]'));
}catch(e){o.FAIL=e.message.slice(0,200)}
console.log(JSON.stringify(o,null,1),errs);await b.close()})();
