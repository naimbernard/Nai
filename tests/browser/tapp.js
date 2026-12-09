const pp=require('puppeteer-core');(async()=>{const b=await pp.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});const errs=[];const o={};const w=t=>new Promise(r=>setTimeout(r,t));
const page=async(vp)=>{const p=await b.newPage();p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/fonts.googleapis|ERR_|403/.test(m.text()))errs.push(m.text())});await p.setRequestInterception(true);p.on('request',r=>/fonts\.g/.test(r.url())?r.abort():r.continue());await p.setViewport(vp);return p};
const login=async(p,u)=>{await p.goto('http://localhost:8800/login');await w(1200);await p.type('ion-input[name=user] input',u);await p.type('ion-input[name=pw] input','jfm2026');await p.focus('app-slide-verify .slider');await p.keyboard.press('End');await p.click('ion-button[type=submit]');await w(1800)};
const txt=p=>p.evaluate(()=>document.querySelector('ion-router-outlet#main .ion-page:not(.ion-page-hidden)')?.innerText||document.body.innerText);
let p=await page({width:1300,height:900});
await p.goto('http://localhost:8800/');await w(800);await p.evaluate(()=>localStorage.clear());
await login(p,'kadri');o.url=p.url();o.port=(await txt(p)).slice(0,500);await p.screenshot({path:'/tmp/app_port.png'});
// wrong password
// building
await p.goto('http://localhost:8800/buildings/b0');await w(1500);o.bov=(await txt(p)).slice(0,400);
await p.screenshot({path:'/tmp/app_bld.png'});
// works tab
await (await p.$('ion-segment-button[value=works]')).click();await w(800);
o.works=(await txt(p)).slice(0,300);
// add work
await (await p.$('ion-fab-button')).click();await w(1200);o.modal=await p.evaluate(()=>!!document.querySelector("ion-modal"));await p.screenshot({path:"/tmp/app_modal.png"});
await p.type('ion-modal ion-input input','Replace broken entrance light');await w(200);
o.vals=await p.evaluate(()=>[...document.querySelectorAll("ion-modal ion-input input")].map(i=>i.value));await p.evaluate(()=>[...document.querySelectorAll("ion-modal ion-button")].find(x=>/save/i.test(x.innerText)).click());await w(1500);o.after=await p.evaluate(()=>document.querySelector("ion-modal")?.innerText.slice(0,200));o.err=await p.evaluate(()=>document.querySelector('ion-modal ion-note')?.innerText);
o.added=await p.evaluate(()=>[...document.querySelectorAll('app-task-card h2')].map(x=>x.innerText).filter(t=>/entrance/.test(t)));
// open it

await p.evaluate(()=>[...document.querySelectorAll('app-task-card ion-item')].find(x=>/entrance/.test(x.innerText)).click());await w(1200);
for(const s of ['Get two quotes','Book electrician']){await p.type('ion-modal form.add ion-input input',s);await p.keyboard.press('Enter');await w(500)}
await p.evaluate(()=>document.querySelector('ion-modal ion-checkbox').click());await w(600);
const ni=await p.$$('ion-modal form.add ion-input input');await ni[1].type('Electrician booked for Tuesday');await p.keyboard.press('Enter');await w(600);
{const sb=await p.$$('ion-modal ion-segment-button');await sb[3].click();await w(900);}
o.alert=await p.evaluate(()=>document.querySelector('ion-alert')?.innerText);
await p.evaluate(()=>{const x=[...document.querySelectorAll('ion-alert button')].find(x=>/yes/i.test(x.innerText));x&&x.click()});await w(1000);
o.detail=await p.evaluate(()=>document.querySelector('ion-modal').innerText.slice(0,900));
await p.screenshot({path:'/tmp/app_detail.png'});
await p.evaluate(()=>[...document.querySelectorAll('ion-modal ion-button')].find(x=>/close/i.test(x.innerText)).click());await w(800);
await (await p.$('ion-segment-button[value=history]')).click();await w(800);o.hist=(await txt(p)).slice(0,500);
await (await p.$('ion-segment-button[value=accounts]')).click();await w(800);o.acc=(await txt(p)).slice(0,300);
// Kadri cannot open building b5
await p.goto('http://localhost:8800/buildings/b5');await w(1200);o.b5=(await txt(p)).slice(0,120);
// leaseholder on phone
const p2=await page({width:390,height:844,isMobile:true,hasTouch:true});await login(p2,'flat42.patel');o.lhUrl=p2.url();o.lh=(await txt(p2)).slice(0,400);
await p2.screenshot({path:'/tmp/app_lh.png'});
await (await p2.$('ion-segment-button[value=accounts]')).click();await w(800);o.lhAcc=(await txt(p2)).slice(0,300);
await p2.evaluate(()=>{sessionStorage.clear()});
const p3=await page({width:390,height:844,isMobile:true,hasTouch:true});await login(p3,'flat18.reed');o.tenant=(await txt(p3)).slice(0,300);o.tenantTabs=await p3.evaluate(()=>[...document.querySelectorAll('ion-segment-button')].map(x=>x.getAttribute('value')));
console.log(JSON.stringify(o,null,1),errs);await b.close()})();
