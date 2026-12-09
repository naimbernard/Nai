const pp=require('puppeteer-core');const ExcelJS=require('/home/claude/jfm-app/node_modules/exceljs');const fs=require('fs');
(async()=>{const b=await pp.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});const errs=[];const o={};const w=t=>new Promise(r=>setTimeout(r,t));
const P=async()=>{const p=await b.newPage();p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/fonts.googleapis|ERR_|403/.test(m.text()))errs.push(m.text())});await p.setBypassServiceWorker(true);await p.setRequestInterception(true);p.on('request',r=>route(r));await p.setViewport({width:1300,height:900});const cdp=await p.target().createCDPSession();await cdp.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:'/tmp/dl'});return p};
let p;
const btn=async(re,scope='')=>p.evaluate((re,scope)=>{const x=[...document.querySelectorAll(scope+'ion-button')].filter(x=>!x.disabled&&x.offsetParent!==null).find(x=>new RegExp(re,'i').test(x.innerText));if(x){x.click();return true}return false},re,scope);
const yes=async()=>{await w(600);await p.evaluate(()=>{const x=[...document.querySelectorAll('ion-alert button')].find(x=>/yes/i.test(x.innerText));x&&x.click()});await w(1300)};
const login=async (u,pw='jfm2026')=>{p=await P();await p.goto('http://localhost:8800/login');await w(1200);await p.type('#lUser',u);await p.type('#lPass',pw);await p.focus('app-slide-verify .slider');await p.keyboard.press('End');await p.click('#lBtn');await w(1800)};
const tab=async v=>{await p.evaluate(v=>document.querySelector(`ion-segment-button[value=${v}]`).click(),v);await w(1100)};
const S=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('jfm_app_demo_v1')));
const ionIn=async(scope,label,val)=>p.evaluate((scope,label,val)=>{const i=[...document.querySelectorAll(scope+' ion-input')].find(x=>(x.label||'').startsWith(label));const e=i.querySelector('input');e.value=val;e.dispatchEvent(new Event('input',{bubbles:true}))},scope,label,val);
const sel=async(scope,label,val)=>p.evaluate((scope,label,val)=>{const s=[...document.querySelectorAll(scope+' ion-select')].find(x=>(x.label||'').startsWith(label));s.value=val;s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:val}}))},scope,label,val);
let graph401=false;
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
function route(r){const u=r.url();
 if(/fonts\.g/.test(u))return r.abort();
 if(u.startsWith('https://login.microsoftonline.com/common/oauth2/v2.0/authorize')){const q=new URL(u).searchParams;o.redirectUri=q.get('redirect_uri');o.scope=q.get('scope');return r.respond({status:302,headers:{Location:q.get('redirect_uri')+'?code=CODE123&state='+q.get('state')}});}
 if(u.startsWith('https://login.microsoftonline.com/common/oauth2/v2.0/token')){if(r.method()==='OPTIONS')return r.respond({status:204,headers:cors});o.tokenBody=(r.postData()||'').includes('code_verifier');return r.respond({status:200,headers:{...cors,'Content-Type':'application/json'},body:JSON.stringify({access_token:'AT',refresh_token:'RT',expires_in:3600})});}
 if(u.startsWith('https://graph.microsoft.com/')){if(r.method()==='OPTIONS')return r.respond({status:204,headers:cors});
  if(graph401)return r.respond({status:401,headers:cors,body:'{}'});
  if(/\/me\?/.test(u))return r.respond({status:200,headers:{...cors,'Content-Type':'application/json'},body:JSON.stringify({displayName:'Kadri Tamm',mail:'kadri@jfm.example'})});
  if(/\/messages\?/.test(u))return r.respond({status:200,headers:{...cors,'Content-Type':'application/json'},body:JSON.stringify({value:[{id:'M1',subject:'Problems at Saffron Square',from:{emailAddress:{name:'Priya Patel',address:'priya@example.com'}},receivedDateTime:new Date().toISOString(),bodyPreview:'Hi, the light outside flat 42 is out...',webLink:'https://outlook.office.com/x',isRead:false}]})});
  if(/\/messages\/M1/.test(u))return r.respond({status:200,headers:{...cors,'Content-Type':'application/json'},body:JSON.stringify({body:{content:'Hi,\n\nThe light outside flat 42 is out and the stairs are dark.\nThere is water leaking from the ceiling near the lift.\nCould you also send me a copy of the budget?\n\nThanks for fixing the gate last week.\n\nKind regards,\nPriya'}})});
 }
 return r.continue();}
try{
p=await P();await p.goto('http://localhost:8800/');await w(800);await p.evaluate(()=>localStorage.clear());await p.close();
await login('kadri');await p.goto('http://localhost:8800/inbox');await w(1500);
await btn('Connect Outlook');await w(4000);
o.url=p.url();o.connected=await p.evaluate(()=>document.querySelector('app-inbox-page .card-pad')?.innerText.slice(0,400));
await btn('Read full email');await w(1200);o.body=await p.evaluate(()=>document.querySelector('.olbody')?.innerText.slice(0,60));
await btn('Create tasks from email');await w(1500);
o.drafts=await p.evaluate(()=>[...document.querySelectorAll('ion-modal ion-input input')].map(i=>i.value).filter(Boolean));
o.notTasks=await p.evaluate(()=>document.querySelector('ion-modal')?.innerText.match(/Thanks for fixing[^\n]*/)?.[0]);
o.dest=await p.evaluate(()=>[...document.querySelectorAll('ion-modal ion-select')].map(s=>s.value).filter(v=>v&&String(v).startsWith('b')).slice(0,2));
await p.evaluate(()=>[...document.querySelectorAll('ion-modal ion-button')].find(b=>/create|confirm/i.test(b.innerText)).click());await yes();await w(1500);
o.fx=await p.evaluate(()=>document.querySelector('.jfm-confirm')?.innerText);
o.tasked=await p.evaluate(()=>[document.querySelector('app-inbox-page .ol')?.innerText.includes('Task created'),[...document.querySelectorAll('app-inbox-page .ol ion-button')].some(b=>/create tasks/i.test(b.innerText))]);
let st=await S();o.made=st.tasks.filter(t=>/Raised from Outlook/.test(t.source||'')).map(t=>[t.title,t.priority,t.building_id]);
graph401=true;await btn('Refresh');await w(1500);o.expired=await p.evaluate(()=>document.querySelector('app-inbox-page .warn')?.innerText);
// settings: Outlook section and sound
await p.goto('http://localhost:8800/settings');await w(1200);
await p.evaluate(()=>[...document.querySelectorAll('.setitem')].find(x=>/Sound/.test(x.innerText)).click());await w(300);
await p.evaluate(()=>document.querySelector('.setrow .switch').click());await w(800);
st=await S();o.sound=st.people.find(x=>x.id==='u-kadri').prefs?.sound;
await p.evaluate(()=>document.querySelector('.back').click());await w(300);
await p.evaluate(()=>[...document.querySelectorAll('.setitem')].find(x=>/Notifications/.test(x.innerText)).click());await w(300);
await p.evaluate(()=>document.querySelector('.setrow .switch').click());await w(800);
st=await S();o.fxOff=st.people.find(x=>x.id==='u-kadri').prefs?.fx;
// tick a work: no pop now that pop-ups are off
await p.goto('http://localhost:8800/buildings/b0');await w(1500);await p.evaluate(()=>document.querySelector('ion-segment-button[value=works]').click());await w(1000);
await p.evaluate(()=>document.querySelector('app-task-card .tick').click());await yes();await w(200);
o.noPop=await p.evaluate(()=>!document.querySelector('.jfm-confirm'));
// activity page and sidebar counts
await p.goto('http://localhost:8800/activity');await w(1500);o.activity=await p.evaluate(()=>document.querySelectorAll('app-activity .row').length);
o.badges=await p.evaluate(()=>[...document.querySelectorAll('aside .badge')].map(b=>b.innerText).join(','));
// portfolio open item goes to the right tab
await p.goto('http://localhost:8800/');await w(1800);
await p.evaluate(()=>{const r=[...document.querySelectorAll('app-portfolio .row')].find(x=>/Compliance/.test(x.innerText));r.querySelector('button').click()});await w(1500);
o.tabAfterOpen=await p.evaluate(()=>document.querySelector('ion-segment')?.value);
}catch(e){o.err=e.stack}
console.log(JSON.stringify(o,null,1));console.log('ERRS',errs);await b.close()})();
