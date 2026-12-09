const pp=require('puppeteer-core'),fs=require('fs');(async()=>{const b=await pp.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});const errs=[];const o={};const w=t=>new Promise(r=>setTimeout(r,t));
const P=async()=>{const p=await b.newPage();p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/fonts.googleapis|ERR_|403/.test(m.text()))Promise.all(m.args().map(a=>a.evaluate(x=>x&&x.message?x.message+' '+(x.stack||'').slice(0,300):String(x)))).then(v=>errs.push(v.join(' ')))});await p.setRequestInterception(true);p.on('request',r=>/fonts\.g/.test(r.url())?r.abort():r.continue());await p.setViewport({width:1300,height:900});const cdp=await p.target().createCDPSession();await cdp.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:'/tmp/dl'});return p};
let p=await P();
const btn=async(re,scope='')=>p.evaluate((re,scope)=>{const x=[...document.querySelectorAll(scope+'ion-button')].filter(x=>!x.disabled).find(x=>new RegExp(re,'i').test(x.innerText));if(x){x.click();return true}return false},re,scope);
const yes=async()=>{await w(500);await p.evaluate(()=>{const x=[...document.querySelectorAll('ion-alert button')].find(x=>/yes|confirm|reverse/i.test(x.innerText));x&&x.click()});await w(1300)};
const login=async u=>{await p.goto('http://localhost:8800/login');await w(1200);await p.type('#lUser',u);await p.type('#lPass','jfm2026');await p.focus('app-slide-verify .slider');await p.keyboard.press('End');await p.click('#lBtn');await w(1800)};
const db=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('jfm_app_demo_v1')));
const tab=async v=>{await p.evaluate(v=>document.querySelector(`ion-segment-button[value=${v}]`).click(),v);await w(1100)};
const C='app-client-account ';
try{
await p.goto('http://localhost:8800/');await w(800);await p.evaluate(()=>localStorage.clear());
await login('kadri');await p.goto('http://localhost:8800/buildings/b0');await w(1500);await tab('client');
o.acc=await p.evaluate(()=>document.querySelector('app-client-account .card-pad').innerText.slice(0,250).replace(/\n/g,' | '));
await btn('Edit details',C);await w(400);await btn('Save account details',C);await w(1000);
let s=await db();const bal0=Object.fromEntries(s.units.filter(u=>u.building_id==='b0').map(u=>[u.id,u.balance]));
await btn('Load sample',C);await w(2500);o.toast1=await p.evaluate(()=>document.querySelector('ion-toast')?.message);
s=await db();const tx=s.bank_tx;o.statuses=tx.reduce((m,t)=>(m[t.status]=(m[t.status]||0)+1,m),{});
o.balOk=tx.filter(t=>t.status==='Matched'&&t.unit_id).every(t=>Math.abs(s.units.find(u=>u.id===t.unit_id).balance-(bal0[t.unit_id]-t.amount))<0.01);
await btn('Load sample',C);await w(1500);o.dup=await p.evaluate(()=>document.querySelector('ion-toast')?.message);
// confirm suggested
const sugg=tx.find(t=>t.status==='Suggested');if(sugg){await btn('^Confirm Flat',C);await w(1300)}
// match needs review in to flat 7
await p.evaluate(()=>{const s=document.querySelector('app-client-account .tx.rv ion-select');s.value='b0-u7';s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'b0-u7'}}))});await yes();
await btn('^Bank charge$',C);await w(1200);
s=await db();o.after=s.bank_tx.reduce((m,t)=>(m[t.status]=(m[t.status]||0)+1,m),{});o.u7=[bal0['b0-u7'],s.units.find(u=>u.id==='b0-u7').balance];
o.steps=await p.evaluate(()=>[...document.querySelectorAll('app-client-account .steps li')].map(l=>l.className+':'+l.innerText));
// hand cheque
await btn('Add cheque or cash',C);await w(500);
await p.evaluate(()=>{const f=document.querySelectorAll('app-client-account ion-select');const s=[...f].find(x=>x.label==='Flat');s.value='b0-u42';s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'b0-u42'}}));
 const set=(l,v)=>{const i=[...document.querySelectorAll('app-client-account ion-input')].find(x=>x.label===l).querySelector('input');i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}))};set('Amount (£)','250');set('Cheque number','000777')});await w(300);
await btn('Save payment',C);await w(400);o.cheqSure=await p.evaluate(()=>document.querySelector('ion-alert')?.innerText.replace(/\n/g,' | '));await yes();
o.checkBtnForKadri=await p.evaluate(()=>[...document.querySelectorAll('app-client-account ion-button')].some(b=>/check it/i.test(b.innerText)));
o.pend=await p.evaluate(()=>document.querySelector('app-client-account .pend')?.innerText.slice(0,160).replace(/\n/g,' | '));
// reconciliation preview
await p.evaluate(()=>{const i=[...document.querySelectorAll('app-client-account ion-input')].find(x=>/Closing balance/.test(x.label)).querySelector('input');i.value='16000';i.dispatchEvent(new Event('input',{bubbles:true}))});await w(400);
o.prev=await p.evaluate(()=>document.querySelector('app-client-account .sum')?.innerText.replace(/\n/g,' | '));
s=await db();const plat=s.bank_accounts.find(a=>a.building_id==='b0').opening_balance+s.bank_tx.reduce((a,t)=>a+t.amount,0);
await p.evaluate(p=>{const i=[...document.querySelectorAll('app-client-account ion-input')].find(x=>/Closing balance/.test(x.label)).querySelector('input');i.value=String(p);i.dispatchEvent(new Event('input',{bubbles:true}))},Math.round(plat*100)/100);await w(400);
o.prev2=await p.evaluate(()=>document.querySelector('app-client-account .res')?.innerText);
await btn('Save reconciliation',C);await yes();o.recs=await p.evaluate(()=>[...document.querySelectorAll('app-client-account .rec')].map(r=>r.innerText.replace(/\n/g,' ')));
// cheque arrives on statement
fs.writeFileSync('/tmp/stmt2.csv',`Date,Description,Amount\n${new Date().toISOString().slice(0,10)},CHQ DEPOSIT 000777,250.00\n`);
const fi=await p.$('app-client-account .pick input');await fi.uploadFile('/tmp/stmt2.csv');await w(2000);
s=await db();const mp=s.manual_payments[0];o.cleared=[!!mp.bank_tx_id,s.units.find(u=>u.id==='b0-u42').balance,bal0['b0-u42']-250];
o.manualRow=await p.evaluate(()=>[...document.querySelectorAll('app-client-account ion-item')].map(i=>i.innerText).find(t=>/000777/.test(t)&&/Received/.test(t))?.replace(/\n/g,' | '));
await btn('Audit pack',C);await w(2500);o.audit=await p.evaluate(()=>window.JFM_LAST_XLSX&&window.JFM_LAST_XLSX.sheets.map(s=>s.name+':'+s.rows.length));
await p.screenshot({path:'/tmp/v14_client.png',fullPage:true});
// dana checks
p=await P();await login('dana');await p.goto('http://localhost:8800/buildings/b0');await w(1500);await tab('client');
await btn('Check it',C);await yes();o.checked=await p.evaluate(()=>[...document.querySelectorAll('app-client-account ion-item')].map(i=>i.innerText).find(t=>/000777/.test(t)&&/Received/.test(t))?.match(/Checked by [^|\n]*/)?.[0]);
// leaseholder how to pay
p=await P();await p.setViewport({width:400,height:860,isMobile:true});await login('flat42.patel');await p.goto('http://localhost:8800/buildings/b0');await w(1500);await tab('accounts');
o.howToPay=await p.evaluate(()=>[...document.querySelectorAll('.card-pad')].map(c=>c.innerText).find(t=>/How to pay/.test(t))?.replace(/\n/g,' | '));
o.noClientTab=await p.evaluate(()=>!document.querySelector('ion-segment-button[value=client]'));
}catch(e){o.FAIL=e.message.slice(0,300)}
console.log(JSON.stringify(o,null,1),errs);await b.close()})();
