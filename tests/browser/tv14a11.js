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
try{for(const f of fs.readdirSync('/tmp/dl'))fs.unlinkSync('/tmp/dl/'+f);
p=await P();await p.goto('http://localhost:8800/');await w(800);await p.evaluate(()=>localStorage.clear());await p.close();
await login('kadri');await p.goto('http://localhost:8800/buildings/b0');await w(1500);await tab('accounts');
o.tiles=await p.evaluate(()=>[...document.querySelectorAll('app-accounts .tile span')].map(x=>x.innerText).join('|'));
await p.evaluate(()=>document.querySelector('app-accounts tr.tap').click());await w(500);
o.hd=await p.evaluate(()=>document.querySelector('app-accounts .hd')?.innerText.replace(/\n+/g,' | ').slice(0,400));
await btn('This heading, Excel');await w(2000);o.hx=await p.evaluate(()=>[window.JFM_LAST_XLSX.file,window.JFM_LAST_XLSX.sheets.map(s=>s.name).join(',')]);
await btn('Download to edit');await w(3000);o.meta=await p.evaluate(()=>window.JFM_LAST_XLSX.meta);
const f=fs.readdirSync('/tmp/dl').find(x=>/^Accounts_/.test(x));o.file=f;
const wb=new ExcelJS.Workbook();await wb.xlsx.readFile('/tmp/dl/'+f);const ws=wb.getWorksheet('Budget');o.h5=ws.getCell(5,1).value;ws.getCell(5,2).value=99999;
const sm=wb.getWorksheet('Summary');sm.eachRow(r=>{if(r.getCell(1).value==='Reserve fund')r.getCell(2).value=55555});await wb.xlsx.writeFile('/tmp/up.xlsx');
const bad=new ExcelJS.Workbook();await bad.xlsx.readFile('/tmp/dl/'+f);bad.getWorksheet('Budget').getCell(6,1).value='Made up heading';bad.getWorksheet('Budget').getCell(7,3).value=-5;await bad.xlsx.writeFile('/tmp/bad.xlsx');
let inp=await p.$('app-accounts input[type=file]');await inp.uploadFile('/tmp/bad.xlsx');await w(2000);
o.badCheck=await p.evaluate(()=>[...document.querySelectorAll('app-accounts .bad.small')].map(x=>x.innerText));
o.noApply=await p.evaluate(()=>![...document.querySelectorAll('app-accounts ion-button')].some(x=>/^Apply/.test(x.innerText)));
await btn('^Close$','app-accounts ');await w(400);
inp=await p.$('app-accounts input[type=file]');await inp.uploadFile('/tmp/up.xlsx');await w(2000);
o.check=await p.evaluate(()=>[...document.querySelectorAll('app-accounts .facts li')].map(x=>x.innerText).slice(-3));
await btn('^Apply');await yes();await w(800);
let st=await S();o.versions=st.accounts_versions.map(v=>[v.n,v.changes.length,v.restored_from]);o.reserve=st.buildings[0].reserve;o.bud=st.budget.find(h=>h.building_id==='b0'&&h.heading===o.h5&&h.year_end>'2026-12').budget;
o.hist=await p.evaluate(()=>[...document.querySelectorAll('app-accounts h3')].filter(h=>/^Version/.test(h.innerText)).map(h=>h.innerText));
// stale warning: upload old file again
inp=await p.$('app-accounts input[type=file]');await inp.uploadFile('/tmp/up.xlsx');await w(2000);
o.stale=await p.evaluate(()=>[...document.querySelectorAll('app-accounts .warn.small')].map(x=>x.innerText).find(t=>/version/.test(t)));
o.nochange=await p.evaluate(()=>/No changes found/.test(document.querySelector('app-accounts').innerText));
await btn('^Close$','app-accounts ');await w(400);
await p.evaluate(()=>[...document.querySelectorAll('app-accounts ion-item')].find(x=>/^Version 1/.test(x.innerText)).querySelector('ion-button').click());await yes();await w(800);
st=await S();o.restored=st.accounts_versions.map(v=>[v.n,v.restored_from]);o.reserve2=st.buildings[0].reserve;
// PO emailed
await btn('Raise order');await w(500);await sel('app-accounts','Contractor','con0');await ionIn('app-accounts','Amount excluding VAT','800');
await p.evaluate(()=>{const t=[...document.querySelectorAll('app-accounts ion-textarea')].find(x=>/Scope/.test(x.label));t.value='Replace lift door sensor';t.dispatchEvent(new CustomEvent('ionInput'))});
await p.evaluate(()=>{const t=[...document.querySelectorAll('app-accounts ion-textarea')].find(x=>/Scope/.test(x.label));const e=t.querySelector('textarea');e.value='Replace lift door sensor';e.dispatchEvent(new Event('input',{bubbles:true}))});await w(300);
await btn('^Raise order$');await yes();await w(1200);
st=await S();const em=st.emails.find(e=>/Purchase order/.test(e.subject));o.poEmail=em&&[em.subject,em.to_text,em.building_id,/Replace lift door sensor/.test(em.body)];
// approve an invoice for the leaseholder view
await btn('Add invoice');await w(500);await sel('app-accounts','Supplier','con3');await w(200);await sel('app-accounts','Budget heading','Cleaning and grounds');await ionIn('app-accounts','Amount','321.50');
await p.evaluate(()=>{const t=[...document.querySelectorAll('app-accounts ion-textarea')].find(x=>/What it is for/.test(x.label));const e=t.querySelector('textarea');e.value='Deep clean of lobby';e.dispatchEvent(new Event('input',{bubbles:true}))});await w(300);
await btn('Save invoice');await w(1200);await p.evaluate(()=>[...document.querySelectorAll('app-accounts ion-item')].find(x=>/321\.50/.test(x.innerText)).querySelectorAll('ion-button')[0].click());await yes();
// mail merge also email
await tab('people');await btn('Write letters');await w(500);await sel('app-people','Send to','leaseholders');await w(300);
o.mmLabel=await p.evaluate(()=>[...document.querySelectorAll('app-people ion-checkbox')].map(c=>c.innerText).find(t=>/Also email/.test(t)));
await p.evaluate(()=>{const c=[...document.querySelectorAll('app-people ion-checkbox')].find(c=>/Also email/.test(c.innerText));c.checked=true;c.dispatchEvent(new CustomEvent('ionChange',{detail:{checked:true}}))});await w(300);
await btn('^Create');await yes();await w(3000);
st=await S();o.mm=[st.letters.filter(l=>l.emailed).length,st.emails.filter(e=>e.dir==='out'&&/flat\d+@example/.test(e.to_text)).length];
// portfolio
await p.goto('http://localhost:8800/portfolio');await w(1800);await btn('All buildings accounts');await w(4000);
o.port=await p.evaluate(()=>[window.JFM_LAST_XLSX.file,window.JFM_LAST_XLSX.sheets[0].rows.length,window.JFM_LAST_XLSX.sheets.map(s=>s.name).join(',')]);
await btn('All works, Excel');await w(3000);o.portWorks=await p.evaluate(()=>window.JFM_LAST_XLSX.file);
await p.close();
// leaseholder
await login('flat42.patel');await p.goto('http://localhost:8800/buildings/b0');await w(1500);await tab('accounts');
await btn('Yes, I would like Direct Debit');await w(1200);
o.dd=await p.evaluate(()=>document.querySelector('ion-content').innerText.match(/You asked for Direct Debit[^\n]*/)?.[0]);
await p.evaluate(()=>[...document.querySelectorAll('ion-item')].find(x=>/Cleaning and grounds/.test(x.innerText)).click());await w(500);
o.lhd=await p.evaluate(()=>document.querySelector('.lhd')?.innerText.replace(/\n+/g,' | '));
await p.close();
await login('kadri');await p.goto('http://localhost:8800/buildings/b0');await w(1500);await tab('accounts');
o.ddStaff=await p.evaluate(()=>[...document.querySelectorAll('app-accounts .tile')].find(x=>/Direct Debit/.test(x.innerText))?.innerText.replace(/\n/g,' '));
}catch(e){o.err=e.stack}
console.log(JSON.stringify(o,null,1));console.log('ERRS',errs);await b.close()})();
