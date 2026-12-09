const pp=require('puppeteer-core');const ExcelJS=require('/home/claude/jfm-app/node_modules/exceljs');const fs=require('fs');
(async()=>{const b=await pp.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});const errs=[];const o={};const w=t=>new Promise(r=>setTimeout(r,t));
const P=async()=>{const p=await b.newPage();p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/fonts.googleapis|ERR_|403/.test(m.text()))errs.push(m.text())});await p.setRequestInterception(true);p.on('request',r=>/fonts\.g/.test(r.url())?r.abort():r.continue());await p.setViewport({width:1300,height:900});const cdp=await p.target().createCDPSession();await cdp.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:'/tmp/dl'});return p};
let p;
const btn=async(re,scope='')=>p.evaluate((re,scope)=>{const x=[...document.querySelectorAll(scope+'ion-button')].filter(x=>!x.disabled&&x.offsetParent!==null).find(x=>new RegExp(re,'i').test(x.innerText));if(x){x.click();return true}return false},re,scope);
const yes=async()=>{await w(600);await p.evaluate(()=>{const x=[...document.querySelectorAll('ion-alert button')].find(x=>/yes/i.test(x.innerText));x&&x.click()});await w(1300)};
const login=async u=>{p=await P();await p.goto('http://localhost:8800/login');await w(1200);await p.type('#lUser',u);await p.type('#lPass','jfm2026');await p.focus('app-slide-verify .slider');await p.keyboard.press('End');await p.click('#lBtn');await w(1800)};
const tab=async v=>{await p.evaluate(v=>document.querySelector(`ion-segment-button[value=${v}]`).click(),v);await w(1100)};
const S=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('jfm_app_demo_v1')));
const ionIn=async(scope,label,val)=>p.evaluate((scope,label,val)=>{const i=[...document.querySelectorAll(scope+' ion-input')].find(x=>(x.label||'').startsWith(label));const e=i.querySelector('input');e.value=val;e.dispatchEvent(new Event('input',{bubbles:true}))},scope,label,val);
const sel=async(scope,label,val)=>p.evaluate((scope,label,val)=>{const s=[...document.querySelectorAll(scope+' ion-select')].find(x=>(x.label||'').startsWith(label));s.value=val;s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:val}}))},scope,label,val);
try{
p=await P();await p.goto('http://localhost:8800/');await w(800);await p.evaluate(()=>localStorage.clear());await p.close();
await login('dana');await w(500);
o.badge=await p.evaluate(()=>[...document.querySelectorAll('ion-menu ion-item')].find(x=>/My clients/.test(x.innerText))?.innerText.replace(/\n/g,' '));
o.portKeys=await p.evaluate(()=>[...document.querySelectorAll('h2')].map(h=>h.innerText).join('|'));
o.key60=await p.evaluate(()=>{const h=[...document.querySelectorAll('h2')].find(h=>/next 60/.test(h.innerText));return h.nextElementSibling.querySelectorAll('ion-item').length});
o.attn=await p.evaluate(()=>{const h=[...document.querySelectorAll('h2')].find(h=>/Needs attention/.test(h.innerText));return [...h.nextElementSibling.querySelectorAll('ion-item')].map(x=>x.innerText.replace(/\n/g,' ')).slice(0,12)});
await btn('Compliance, all buildings PDF');await w(2500);o.compPdf=await p.evaluate(()=>window.JFM_LAST_PDF&&[window.JFM_LAST_PDF.file||window.JFM_LAST_PDF.name,JSON.stringify(window.JFM_LAST_PDF).length]);
await p.goto('http://localhost:8800/buildings/b0');await w(1800);
o.kd=await p.evaluate(()=>[...document.querySelectorAll('app-keydates .kd')].map(x=>x.innerText.replace(/\n/g,' ')).slice(0,8));
o.short=await p.evaluate(()=>[...document.querySelectorAll('app-keydates h2')].map(x=>x.innerText));
await p.evaluate(()=>[...document.querySelectorAll('app-keydates .kd')][0].querySelectorAll('ion-button')[1].click());await yes();
let st=await S();o.roll=st.key_dates.filter(k=>k.building_id==='b0'&&/insurance/.test(k.what)).map(k=>k.date);
await p.evaluate(()=>[...document.querySelectorAll('app-keydates .kd')][0].querySelectorAll('ion-button')[0].click());await yes();
st=await S();o.kdTask=st.tasks.filter(t=>t.source==='Created from key dates').map(t=>[t.title,t.due]);
await btn('Add a date','app-keydates ');await w(400);await ionIn('app-keydates','What','Rent review');await ionIn('app-keydates','Date','2027-01-05');await btn('Save date');await w(1000);
st=await S();o.added=st.key_dates.some(k=>k.what==='Rent review');
// notice email
await btn('Post a notice');await w(400);await ionIn('app-notices','Title','Lift service Monday');
await p.evaluate(()=>{const e=document.querySelector('app-notices ion-textarea textarea');e.value='The lift is off from 9 to 12.';e.dispatchEvent(new Event('input',{bubbles:true}))});
await p.evaluate(()=>{const c=[...document.querySelectorAll('app-notices ion-checkbox')].find(c=>/Also email/.test(c.innerText));c.checked=true;c.dispatchEvent(new CustomEvent('ionChange',{detail:{checked:true}}))});await w(300);
o.nLabel=await p.evaluate(()=>[...document.querySelectorAll('app-notices ion-checkbox')].map(c=>c.innerText).find(t=>/Also/.test(t)));
await btn('Post notice');await yes();await w(800);
st=await S();const ne=st.emails.find(e=>e.subject==='Lift service Monday');o.nEmail=ne&&[ne.rcpts.length,st.notices.find(n=>n.title==='Lift service Monday').emailed];
// people Excel, documents PDF
await tab('people');await btn('People, Excel');await w(2500);o.pX=await p.evaluate(()=>[window.JFM_LAST_XLSX.file,window.JFM_LAST_XLSX.sheets.map(s=>s.name+':'+s.rows.length).join(',')]);
await tab('documents');await btn('Documents list, PDF');await w(2000);o.dPdf=await p.evaluate(()=>window.JFM_LAST_PDF&&(window.JFM_LAST_PDF.file||window.JFM_LAST_PDF.name));
// team undo
await p.goto('http://localhost:8800/team');await w(2000);
st=await S();const before=st.staff.length;
o.chip=await p.evaluate(()=>{const x=document.querySelector('ion-chip ion-icon, .chip .x, ion-chip button');return x?x.outerHTML.slice(0,80):null});
await p.evaluate(()=>{document.querySelector('.chip button').click()});await w(1200);
st=await S();o.afterOff=[before,st.staff.length];
await w(2500);o.toasts=await p.evaluate(()=>[...document.querySelectorAll('ion-toast')].map(t=>t.message));await p.evaluate(()=>{const t=[...document.querySelectorAll('ion-toast')].find(t=>t.buttons&&t.buttons.length);const b=t.shadowRoot.querySelector('button.toast-button');b.click()});await w(1500);
st=await S();o.afterUndo=st.staff.length;
await p.close();
await login('flat42.patel');await p.goto('http://localhost:8800/buildings/b0');await w(1500);await tab('documents');await btn('Documents list, PDF');await w(2000);
o.lhPdf=await p.evaluate(()=>window.JFM_LAST_PDF&&JSON.stringify(window.JFM_LAST_PDF).slice(0,300));
}catch(e){o.err=e.stack}
console.log(JSON.stringify(o,null,1));console.log('ERRS',errs);await b.close()})();
