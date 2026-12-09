const pp=require('puppeteer-core');(async()=>{const b=await pp.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});const errs=[];const o={};const w=t=>new Promise(r=>setTimeout(r,t));
const P=async()=>{const p=await b.newPage();p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/fonts.googleapis|ERR_|403/.test(m.text()))errs.push(m.text())});await p.setRequestInterception(true);p.on('request',r=>/fonts\.g/.test(r.url())?r.abort():r.continue());await p.setViewport({width:1300,height:900});const cdp=await p.target().createCDPSession();await cdp.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:'/tmp/dl'});return p};
let p=await P();
const btn=async(re,scope='')=>p.evaluate((re,scope)=>{const x=[...document.querySelectorAll(scope+'ion-button')].filter(x=>!x.disabled).find(x=>new RegExp(re,'i').test(x.innerText));if(x){x.click();return true}return false},re,scope);
const yes=async()=>{await w(500);await p.evaluate(()=>{const x=[...document.querySelectorAll('ion-alert button')].find(x=>/yes|confirm|reject|mark paid|cancel order/i.test(x.innerText));x&&x.click()});await w(1200)};
const login=async u=>{await p.goto('http://localhost:8800/login');await w(1200);await p.type('#lUser',u);await p.type('#lPass','jfm2026');await p.focus('app-slide-verify .slider');await p.keyboard.press('End');await p.click('#lBtn');await w(1800)};
const sel=async(scope,idx,val)=>p.evaluate((scope,idx,val)=>{const s=document.querySelectorAll(scope+' ion-select')[idx];s.value=val;s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:val}}))},scope,idx,val);
const inp=async(scope,label,val)=>p.evaluate((scope,label,val)=>{const i=[...document.querySelectorAll(scope+' ion-input')].find(x=>x.label===label);const e=i.querySelector('input');e.value=val;e.dispatchEvent(new Event('input',{bubbles:true}))},scope,label,val);
const txa=async(scope,label,val)=>p.evaluate((scope,label,val)=>{const i=[...document.querySelectorAll(scope+' ion-textarea')].find(x=>x.label===label);const e=i.querySelector('textarea');e.value=val;e.dispatchEvent(new Event('input',{bubbles:true}))},scope,label,val);
try{
await p.goto('http://localhost:8800/');await w(800);await p.evaluate(()=>localStorage.clear());
await login('kadri');await p.goto('http://localhost:8800/buildings/b0');await w(1500);
await p.evaluate(()=>document.querySelector('ion-segment-button[value=accounts]').click());await w(1200);
o.tiles=await p.evaluate(()=>[...document.querySelectorAll('app-accounts > .tiles .tile')].map(t=>t.innerText.replace(/\n/g,': ')));
o.years=await p.evaluate(()=>[...document.querySelectorAll('app-accounts .chip')].map(c=>c.innerText));
await p.evaluate(()=>document.querySelectorAll('app-accounts .chip')[1].click());await w(400);
o.prev=await p.evaluate(()=>[...document.querySelectorAll('app-accounts .tiles.three .tile')].map(t=>t.innerText.replace(/\n/g,': ')));
await btn('Download accounts','app-accounts ');await w(2500);o.xlsx=await p.evaluate(()=>window.JFM_LAST_XLSX&&[window.JFM_LAST_XLSX.file,window.JFM_LAST_XLSX.sheets.map(s=>s.name+':'+s.rows.length)]);
await p.evaluate(()=>document.querySelectorAll('app-accounts .chip')[0].click());await w(300);
// expired contractor blocked
await btn('Raise order','app-accounts ');await w(500);
await sel('app-accounts .card-pad .card-pad',0,'con4');await w(300);o.warnExpired=await p.evaluate(()=>document.querySelector('app-accounts .warn')?.innerText);
// small order
await sel('app-accounts .card-pad .card-pad',0,'con2');await inp('app-accounts .card-pad .card-pad','Amount excluding VAT (£)','800');await txa('app-accounts .card-pad .card-pad','Scope of work','Clear blocked drains at the rear');await w(200);
await p.evaluate(()=>[...document.querySelectorAll('app-accounts .card-pad .card-pad ion-button')].find(b=>/raise order/i.test(b.innerText)).click());await yes();
// big order
await btn('Raise order','app-accounts ');await w(500);await sel('app-accounts .card-pad .card-pad',0,'con0');await inp('app-accounts .card-pad .card-pad','Amount excluding VAT (£)','42000');await txa('app-accounts .card-pad .card-pad','Scope of work','Lift modernisation');await w(200);
await p.evaluate(()=>[...document.querySelectorAll('app-accounts .card-pad .card-pad ion-button')].find(b=>/raise order/i.test(b.innerText)).click());await yes();
o.pos=await p.evaluate(()=>[...document.querySelectorAll('app-accounts ion-item')].map(i=>i.innerText).filter(t=>/^PO/.test(t)).map(t=>t.replace(/\n/g,' | ').slice(0,180)));
o.committed=await p.evaluate(()=>document.querySelectorAll('app-accounts > .tiles .tile')[2].innerText.replace(/\n/g,': '));
// invoice against PO
const before=await p.evaluate(()=>document.querySelectorAll('app-accounts > .tiles .tile')[1].innerText);
await btn('Add invoice','app-accounts ');await w(500);await sel('app-accounts .card-pad .card-pad',0,'con2');await w(200);
const poId=await p.evaluate(()=>JSON.parse(localStorage.getItem('jfm_app_demo_v1')).purchase_orders.find(x=>x.amount===800).id);
await sel('app-accounts .card-pad .card-pad',2,poId);await inp('app-accounts .card-pad .card-pad','Amount (£)','800');await w(200);
await p.evaluate(()=>[...document.querySelectorAll('app-accounts .card-pad .card-pad ion-button')].find(b=>/save invoice/i.test(b.innerText)).click());await w(1500);
await btn('^Approve$','app-accounts ');await yes();
o.spent=[before,await p.evaluate(()=>document.querySelectorAll('app-accounts > .tiles .tile')[1].innerText)];
await btn('Mark paid','app-accounts ');await w(600);await p.evaluate(()=>{const x=[...document.querySelectorAll('ion-alert button')].find(x=>/mark paid/i.test(x.innerText));x.click()});await w(1200);
o.inv=await p.evaluate(()=>[...document.querySelectorAll('app-accounts ion-item')].map(i=>i.innerText).filter(t=>/ClearFlow/.test(t)&&/£800\.00/.test(t)).map(t=>t.replace(/\n/g,' | ')));
// big invoice needs approver
await btn('Add invoice','app-accounts ');await w(500);await sel('app-accounts .card-pad .card-pad',0,'con0');await inp('app-accounts .card-pad .card-pad','Amount (£)','8400');await w(400);
await p.evaluate(()=>[...document.querySelectorAll('app-accounts .card-pad .card-pad ion-button')].find(b=>/save invoice/i.test(b.innerText)).click());await w(800);o.needApprover=await p.evaluate(()=>document.querySelector('ion-toast')?.message);
await sel('app-accounts .card-pad .card-pad',3,'u-dana');await w(200);await p.evaluate(()=>[...document.querySelectorAll('app-accounts .card-pad .card-pad ion-button')].find(b=>/save invoice/i.test(b.innerText)).click());await w(1500);
o.bigInv=await p.evaluate(()=>[...document.querySelectorAll('app-accounts ion-item')].map(i=>i.innerText).filter(t=>/8,400/.test(t)).map(t=>t.replace(/\n/g,' | ')));
await p.screenshot({path:'/tmp/v14_acc.png',fullPage:true});
// raise works order from inspection: create inspection issue quickly via Site inspection
await p.evaluate(()=>document.querySelector('ion-segment-button[value=inspection]').click());await w(900);await btn('Start site inspection');await w(1000);
const n=await p.evaluate(()=>document.querySelectorAll('app-inspection ion-segment').length);
for(let k=0;k<n;k++){await p.evaluate((k,v)=>{const s=document.querySelectorAll('app-inspection ion-segment')[k];s.value=v;s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:v}}))},k,k<1?'issue':'ok');await w(50)}
await w(500);await p.evaluate(()=>{const i=document.querySelector('app-inspection ion-item.issue ion-input');i.value='Door closer broken';i.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'Door closer broken'}}))});await w(400);
await btn('Finish inspection');await yes();await w(1500);
await btn('Raise works order','app-inspection ');await w(1200);o.fromInsp=await p.evaluate(()=>[document.querySelector('ion-segment').value,[...document.querySelectorAll('app-accounts .card-pad .card-pad ion-textarea textarea')].map(t=>t.value)[0]]);
// CEO approves
p=await P();await login('dana');await p.goto('http://localhost:8800/buildings/b0');await w(1500);await p.evaluate(()=>document.querySelector('ion-segment-button[value=accounts]').click());await w(1200);
o.danaButtons=await p.evaluate(()=>[...document.querySelectorAll('app-accounts ion-item')].filter(i=>/8,400|42,000/.test(i.innerText)).map(i=>i.innerText.replace(/\n/g,' | ').slice(0,200)));
await btn('^Approve$','app-accounts ');await yes();await btn('^Approve$','app-accounts ');await yes();
o.after=await p.evaluate(()=>[...document.querySelectorAll('app-accounts ion-item')].filter(i=>/8,400|42,000/.test(i.innerText)).map(i=>i.innerText.match(/Approved, not paid|Issued|Awaiting approval/g)?.join(',')));
await btn('Order PDF','app-accounts ');await w(1500);o.poPdf=await p.evaluate(()=>window.JFM_LAST_PDF&&[window.JFM_LAST_PDF.title,window.JFM_LAST_PDF.sections.map(s=>s.title)]);
}catch(e){o.FAIL=e.message.slice(0,300)}
console.log(JSON.stringify(o,null,1),errs);await b.close()})();
