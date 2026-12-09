const pp=require('puppeteer-core');(async()=>{const b=await pp.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});const errs=[];const o={};const w=t=>new Promise(r=>setTimeout(r,t));
const P=async()=>{const p=await b.newPage();p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/fonts.googleapis|ERR_|403/.test(m.text()))Promise.all(m.args().map(a=>a.evaluate(x=>x&&x.message?x.message:String(x)))).then(v=>errs.push(v.join(' ')))});await p.setRequestInterception(true);p.on('request',r=>/fonts\.g/.test(r.url())?r.abort():r.continue());await p.setViewport({width:1300,height:900});const cdp=await p.target().createCDPSession();await cdp.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:'/tmp/dl'});return p};
let p;
const btn=async(re,scope='')=>p.evaluate((re,scope)=>{const x=[...document.querySelectorAll(scope+'ion-button')].filter(x=>!x.disabled&&x.offsetParent!==null).find(x=>new RegExp(re,'i').test(x.innerText));if(x){x.click();return true}return false},re,scope);
const yes=async()=>{await w(600);await p.evaluate(()=>{const x=[...document.querySelectorAll('ion-alert button')].find(x=>/yes/i.test(x.innerText));x&&x.click()});await w(1300)};
const login=async u=>{p=await P();await p.goto('http://localhost:8800/login');await w(1200);await p.type('#lUser',u);await p.type('#lPass','jfm2026');await p.focus('app-slide-verify .slider');await p.keyboard.press('End');await p.click('#lBtn');await w(1800)};
const tab=async v=>{await p.evaluate(v=>document.querySelector(`ion-segment-button[value=${v}]`).click(),v);await w(1100)};
const ionIn=async(scope,label,val)=>p.evaluate((scope,label,val)=>{const i=[...document.querySelectorAll(scope+' ion-input')].find(x=>(x.label||'').startsWith(label));const e=i.querySelector('input');e.value=val;e.dispatchEvent(new Event('input',{bubbles:true}))},scope,label,val);
const sel=async(scope,label,val)=>p.evaluate((scope,label,val)=>{const s=[...document.querySelectorAll(scope+' ion-select')].find(x=>(x.label||'').startsWith(label));s.value=val;s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:val}}))},scope,label,val);
try{
p=await P();await p.goto('http://localhost:8800/');await w(800);await p.evaluate(()=>localStorage.clear());await p.close();
await login('kadri');await p.goto('http://localhost:8800/buildings/b0');await w(1500);await tab('works');
o.period=await p.evaluate(()=>[document.querySelector('app-period ion-select')?.value,[...document.querySelectorAll('h2')].map(h=>h.innerText).find(t=>/Completed/.test(t))]);
// new work: duplicate warning
await p.evaluate(()=>document.querySelector('ion-fab-button').click());await w(1200);
await ionIn('ion-modal','What needs doing','Lift repair quotation');await w(400);o.dup=await p.evaluate(()=>document.querySelector('ion-modal .dup')?.innerText);
await ionIn('ion-modal','What needs doing','Monthly fire alarm test');await ionIn('ion-modal','Reference','FA-01');await sel('ion-modal','Repeats','month');await sel('ion-modal','Who is responsible','u-tom');await w(300);
o.note=await p.evaluate(()=>document.querySelector('ion-modal ion-note')?.innerText);
await p.evaluate(()=>[...document.querySelectorAll('ion-modal ion-button')].find(b=>/^save$/i.test(b.innerText)).click());await yes();await w(800);
let st=await p.evaluate(()=>JSON.parse(localStorage.getItem('jfm_app_demo_v1')).tasks.find(t=>t.title==='Monthly fire alarm test'));o.created=[st.ref,st.repeat,st.assign?.status,st.assign?.to];
// complete it (Kadri still owner) -> next created
await p.evaluate(()=>[...document.querySelectorAll('app-task-card ion-item')].find(x=>/Monthly fire alarm/.test(x.innerText)).click());await w(1300);
o.detail=await p.evaluate(()=>document.querySelector('ion-modal').innerText.match(/When this is completed[^\n]*/)?.[0]);
// mention
await p.evaluate(()=>{const i=[...document.querySelectorAll('ion-modal form.add')][1].querySelector('ion-input input');i.value='Please check this @To';i.dispatchEvent(new Event('input',{bubbles:true}))});await w(500);
o.msugg=await p.evaluate(()=>[...document.querySelectorAll('ion-modal .msugg button')].map(b=>b.innerText));
await p.evaluate(()=>document.querySelector('ion-modal .msugg button').click());await w(300);
await p.evaluate(()=>[...document.querySelectorAll('ion-modal form.add')][1].querySelector('#lBtn').click());await w(1200);
o.mentionShown=await p.evaluate(()=>document.querySelector('ion-modal .mention')?.innerText);
st=await p.evaluate(()=>JSON.parse(localStorage.getItem('jfm_app_demo_v1')).notifications.filter(n=>n.to_id==='u-tom').map(n=>n.body));o.tomNotes=st;
await btn('Close','ion-modal ');await w(700);
await p.evaluate(()=>[...document.querySelectorAll('app-task-card')].find(x=>/Monthly fire alarm/.test(x.innerText)).querySelector('.tick').click());await yes();await w(800);
st=await p.evaluate(()=>JSON.parse(localStorage.getItem('jfm_app_demo_v1')).tasks.filter(t=>t.title==='Monthly fire alarm test').map(t=>[t.stage,t.due,!!t.next_id]));o.repeat=st;
// period change
await p.evaluate(()=>{const s=document.querySelector('app-period ion-select');s.value='7';s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'7'}}))});await w(500);
o.period7=await p.evaluate(()=>[...document.querySelectorAll('h2')].map(h=>h.innerText).find(t=>/Completed/.test(t)));
await btn('Works, Excel');await w(2500);o.xlsx=await p.evaluate(()=>window.JFM_LAST_XLSX&&[window.JFM_LAST_XLSX.file,window.JFM_LAST_XLSX.sheets[0].rows.length,window.JFM_LAST_XLSX.sheets[0].title]);
// reminders: age an assignment
await p.evaluate(()=>{const s=JSON.parse(localStorage.getItem('jfm_app_demo_v1'));const t=s.tasks.find(t=>t.title==='Monthly fire alarm test'&&t.assign);if(t)t.assign.at=new Date(Date.now()-50*3600e3).toISOString();localStorage.setItem('jfm_app_demo_v1',JSON.stringify(s))});
await p.reload();await w(5000);
st=await p.evaluate(()=>JSON.parse(localStorage.getItem('jfm_app_demo_v1')).notifications.filter(n=>/Reminder|48 hours/.test(n.body)).map(n=>n.to_id+': '+n.body));o.reminders=st;
}catch(e){o.FAIL=e.message.slice(0,300)}
console.log(JSON.stringify(o,null,1),errs);await b.close()})();
