const pp=require('puppeteer-core');(async()=>{const b=await pp.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});const errs=[];const o={};const w=t=>new Promise(r=>setTimeout(r,t));
const P=async(dl)=>{const p=await b.newPage();p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/fonts.googleapis|ERR_|403/.test(m.text()))Promise.all(m.args().map(a=>a.evaluate(x=>x&&x.message?x.message:String(x)))).then(v=>errs.push(v.join(' ')))});await p.setRequestInterception(true);p.on('request',r=>/fonts\.g/.test(r.url())?r.abort():r.continue());await p.setViewport({width:1300,height:900});const cdp=await p.target().createCDPSession();await cdp.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:dl});return p};
let p;
const btn=async(re,scope='')=>p.evaluate((re,scope)=>{const x=[...document.querySelectorAll(scope+'ion-button')].filter(x=>!x.disabled&&x.offsetParent!==null).find(x=>new RegExp(re,'i').test(x.innerText));if(x){x.click();return true}return false},re,scope);
const yes=async()=>{await w(500);await p.evaluate(()=>{const x=[...document.querySelectorAll('ion-alert button')].find(x=>/yes/i.test(x.innerText));x&&x.click()});await w(1300)};
const login=async(u,dl)=>{p=await P(dl);await p.goto('http://localhost:8800/login');await w(1200);await p.type('#lUser',u);await p.type('#lPass','jfm2026');await p.focus('app-slide-verify .slider');await p.keyboard.press('End');await p.click('#lBtn');await w(1800)};
const tab=async v=>{await p.evaluate(v=>document.querySelector(`ion-segment-button[value=${v}]`).click(),v);await w(1200)};
try{
p=await P('/tmp/dl');await p.goto('http://localhost:8800/');await w(800);await p.evaluate(()=>localStorage.clear());await p.close();
await login('kadri','/tmp/dlk');await p.goto('http://localhost:8800/buildings/b0');await w(1500);
await tab('client');await btn('Load sample','app-client-account ');await w(3000);
// cheque for flat 42
await btn('Add cheque or cash','app-client-account ');await w(500);
await p.evaluate(()=>{const s=[...document.querySelectorAll('app-client-account ion-select')].find(x=>x.label==='Flat');s.value='b0-u42';s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'b0-u42'}}));const set=(l,v)=>{const i=[...document.querySelectorAll('app-client-account ion-input')].find(x=>x.label===l).querySelector('input');i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}))};set('Amount (£)','100');set('Cheque number','000555')});await w(300);
await btn('Save payment','app-client-account ');await yes();
await tab('people');
await p.evaluate(()=>[...document.querySelectorAll('app-people tbody tr')].find(r=>/^Flat 42/.test(r.innerText)).click());await w(1500);
await p.evaluate(()=>document.querySelector('ion-modal ion-segment-button[value=account]').click());await w(1200);
o.acc=await p.evaluate(()=>document.querySelector('ion-modal ion-content').innerText.slice(0,700).replace(/\n/g,' | '));
const st=await p.evaluate(()=>{const s=JSON.parse(localStorage.getItem('jfm_app_demo_v1'));return s.units.find(u=>u.id==='b0-u42').balance});o.dbBalance=st;
await btn('Download statement, PDF','ion-modal ');await w(2500);o.pdf=await p.evaluate(()=>window.JFM_LAST_PDF);
await btn('^Excel$','ion-modal ');await w(2500);o.xlsx=await p.evaluate(()=>window.JFM_LAST_XLSX.sheets[0].rows.length);
await btn('Close','ion-modal ');await w(700);
await btn('Statements of account','app-people ');await w(700);
o.choice=await p.evaluate(()=>[...document.querySelectorAll('ion-alert button')].map(b=>b.innerText));
await p.evaluate(()=>[...document.querySelectorAll('ion-alert button')].find(b=>/arrears/i.test(b.innerText)).click());await w(4000);
o.bulk=await p.evaluate(()=>[window.JFM_LAST_PDF.count,window.JFM_LAST_PDF.statements.every(s=>s.closing>0)]);
await p.close();
await login('flat42.patel','/tmp/dlp');await p.goto('http://localhost:8800/buildings/b0');await w(1500);await tab('accounts');
await btn('Download my statement');await w(3000);o.lh=await p.evaluate(()=>window.JFM_LAST_PDF&&window.JFM_LAST_PDF.statements[0]);
}catch(e){o.FAIL=e.message.slice(0,300)}
console.log(JSON.stringify(o,null,1),errs);await b.close()})();
