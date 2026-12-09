const pp=require('puppeteer-core');const ExcelJS=require('/home/claude/jfm-app/node_modules/exceljs');const fs=require('fs');
(async()=>{const b=await pp.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});const errs=[];const o={};const w=t=>new Promise(r=>setTimeout(r,t));
const P=async()=>{const p=await b.newPage();p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/fonts.googleapis|ERR_|403/.test(m.text()))errs.push(m.text())});await p.setRequestInterception(true);p.on('request',r=>/fonts\.g/.test(r.url())?r.abort():r.continue());await p.setViewport({width:1300,height:900});const cdp=await p.target().createCDPSession();await cdp.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:'/tmp/dl'});return p};
let p;
const btn=async(re,scope='')=>p.evaluate((re,scope)=>{const x=[...document.querySelectorAll(scope+'ion-button')].filter(x=>!x.disabled&&x.offsetParent!==null).find(x=>new RegExp(re,'i').test(x.innerText));if(x){x.click();return true}return false},re,scope);
const yes=async()=>{await w(600);await p.evaluate(()=>{const x=[...document.querySelectorAll('ion-alert button')].find(x=>/yes/i.test(x.innerText));x&&x.click()});await w(1300)};
const login=async (u,pw='jfm2026')=>{p=await P();await p.goto('http://localhost:8800/login');await w(1200);await p.type('#lUser',u);await p.type('#lPass',pw);await p.focus('app-slide-verify .slider');await p.keyboard.press('End');await p.click('#lBtn');await w(1800)};
const tab=async v=>{await p.evaluate(v=>document.querySelector(`ion-segment-button[value=${v}]`).click(),v);await w(1100)};
const S=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('jfm_app_demo_v1')));
const ionIn=async(scope,label,val)=>p.evaluate((scope,label,val)=>{const i=[...document.querySelectorAll(scope+' ion-input')].find(x=>(x.label||'').startsWith(label));const e=i.querySelector('input');e.value=val;e.dispatchEvent(new Event('input',{bubbles:true}))},scope,label,val);
const sel=async(scope,label,val)=>p.evaluate((scope,label,val)=>{const s=[...document.querySelectorAll(scope+' ion-select')].find(x=>(x.label||'').startsWith(label));s.value=val;s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:val}}))},scope,label,val);
try{
p=await P();await p.goto('http://localhost:8800/');await w(800);await p.evaluate(()=>localStorage.clear());await p.close();
// sign in: no slide, then wrong passwords, lockout
p=await P();await p.goto('http://localhost:8800/login');await w(1200);
o.ver=await p.evaluate(()=>document.querySelector('.lfoot')?.innerText);
await p.type('#lUser','kadri');await p.type('#lPass','jfm2026');await p.click('#lBtn');await w(600);
o.noSlide=await p.evaluate(()=>document.querySelector('.lerr')?.innerText);
await p.focus('app-slide-verify .slider');await p.keyboard.press('End');
for(let i=0;i<5;i++){await p.evaluate(()=>{const e=document.querySelector('#lPass');e.value='wrong';e.dispatchEvent(new Event('input',{bubbles:true}))});await w(150);
  const sv=await p.evaluate(()=>document.querySelector('app-slide-verify .slider').classList.contains('ok'));if(!sv){await p.focus('app-slide-verify .slider');await p.keyboard.press('End');}
  await p.evaluate(()=>document.querySelector('#lBtn').click());await w(500);}
o.lock=await p.evaluate(()=>[document.querySelector('.lerr')?.innerText,document.querySelector('#lBtn').disabled]);
await p.close();
p=await P();await p.goto('http://localhost:8800/login');await w(1200);await p.type('#lUser','kadri');await p.type('#lPass','jfm2026');await p.focus('app-slide-verify .slider');await p.keyboard.press('End');await p.click('#lBtn');await w(500);
o.greet=await p.evaluate(()=>document.querySelector('.welcome')?.innerText.replace(/\n+/g,' '));await w(1500);
o.menuVer=await p.evaluate(()=>document.querySelector('aside .ver')?.innerText);
o.demoBar=await p.evaluate(()=>document.querySelector('.notice-crit')?.innerText);
// legal
await p.goto('http://localhost:8800/buildings/b0');await w(1800);await tab('legal');
o.legal=await p.evaluate(()=>[...document.querySelectorAll('app-legal .lm b')].map(x=>x.innerText));
await btn('New matter');await w(300);await ionIn('app-legal','Title','Roof leak dispute with flat 9');await sel('app-legal','Type','Dispute');await btn('Save matter');await w(1000);
let st=await S();o.newMatter=st.legal_matters.some(l=>l.title==='Roof leak dispute with flat 9'&&l.type==='Dispute');
await p.evaluate(()=>{const lm=[...document.querySelectorAll('app-legal .lm')].find(x=>/Lift replacement/.test(x.innerText));const s=lm.querySelector('ion-select');s.value=2;s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:2}}))});await yes();
st=await S();o.stage=st.legal_matters.find(l=>l.id==='L1').stage;
await p.evaluate(()=>{const lm=[...document.querySelectorAll('app-legal .lm')].find(x=>/Lift replacement/.test(x.innerText));[...lm.querySelectorAll('ion-button')].find(b=>/draft notice/i.test(b.innerText)).click()});await w(1800);
o.s20=await p.evaluate(()=>[document.querySelector('app-inbox ion-input input')?.value,[...document.querySelectorAll('app-recipients .chip, app-recipients ion-chip, app-recipients span')].map(x=>x.innerText).find(t=>/owners/i.test(t))]);
// arrears template
await p.evaluate(()=>{const s=document.querySelector('app-inbox ion-select');s.value='Arrears reminder';s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'Arrears reminder'}}))});await w(500);
o.arrTpl=await p.evaluate(()=>[document.querySelector('app-inbox ion-input input')?.value,document.querySelector('app-recipients')?.innerText.match(/Leaseholders in arrears[^\n]*/)?.[0]]);
// history
await tab('history');o.hist=await p.evaluate(()=>[...document.querySelectorAll('ion-content ion-item, ion-content p')].map(x=>x.innerText).filter(t=>/Legal matter|Award of contract/.test(t)).slice(0,3));
// update everywhere
await tab('works');await p.evaluate(()=>document.querySelector('app-task-card ion-item').click());await w(1500);
await p.evaluate(()=>{const d=document.querySelector('details.upd');d.open=true;d.dispatchEvent(new Event('toggle'))});await w(300);
await p.evaluate(()=>{const t=document.querySelector('details.upd ion-textarea textarea');t.value='Contractor booked for Monday morning.';t.dispatchEvent(new Event('input',{bubbles:true}))});
await p.evaluate(()=>{const s=[...document.querySelectorAll('details.upd ion-select')][1];s.value='Residents';s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'Residents'}}))});
await p.evaluate(()=>{const c=document.querySelector('details.upd ion-checkbox');c.checked=true;c.dispatchEvent(new CustomEvent('ionChange',{detail:{checked:true}}))});await w(300);
await p.evaluate(()=>[...document.querySelectorAll('details.upd ion-button')].find(b=>/update everywhere/i.test(b.innerText)).click());await yes();await w(800);
st=await S();const ut=st.tasks.find(t=>t.description==='Contractor booked for Monday morning.');o.upd=ut&&[ut.visibility,st.emails.some(e=>e.subject==='Update: '+ut.title&&e.rcpts.length>20),st.notes.some(n=>n.task_id===ut.id&&/^Update:/.test(n.body))];
await p.keyboard.press('Escape');await w(600);
// inspection waiting media
await p.goto('http://localhost:8800/buildings/b0');await w(1500);await tab('inspection');
await btn('Start');await w(1200);
await p.evaluate(()=>{const s=document.querySelector('app-inspection ion-segment');s.value='issue';s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'issue'}}))});await w(1000);
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');fs.writeFileSync('/tmp/a.png',png);fs.writeFileSync('/tmp/b.png',png);
const fi=await p.$('app-inspection input[type=file][multiple]');await fi.uploadFile('/tmp/a.png','/tmp/b.png');await w(800);
o.wait=await p.evaluate(()=>[document.querySelectorAll('app-inspection .th').length,document.querySelector('app-inspection .wait p')?.innerText]);
await p.evaluate(()=>document.querySelector('app-inspection .th button').click());await w(300);
o.afterRemove=await p.evaluate(()=>document.querySelectorAll('app-inspection .th').length);
await btn('Confirm upload and move on');await w(900);
o.confirmed=await p.evaluate(()=>[document.querySelectorAll('app-inspection .th').length,[...document.querySelectorAll('app-inspection span.small')].map(x=>x.innerText).find(t=>/confirmed/.test(t)),document.querySelectorAll('app-inspection .flash').length]);
await p.close();
// view as
await login('naim');await w(500);
o.viewOpts=await p.evaluate(()=>document.querySelectorAll('select.viewas option').length);
await p.evaluate(()=>{const s=document.querySelector('select.viewas');const o=[...s.options].find(x=>/^Kadri/.test(x.text));s.value=o.value;s.dispatchEvent(new Event('change'))});await w(3000);
o.viewing=await p.evaluate(()=>[document.querySelector('.bar.viewing')?.innerText,document.querySelectorAll('ion-menu ion-list ion-item[ng-reflect-router-link], ion-menu ion-item').length]);
o.kadriBuildings=await p.evaluate(()=>document.querySelectorAll('aside a.bld').length);
await p.evaluate(()=>document.querySelector('.bar.viewing button').click());await w(3000);
o.back=await p.evaluate(()=>[!!document.querySelector('.bar.viewing'),document.querySelector('app-top .tl p')?.innerText]);
// integrations
await p.goto('http://localhost:8800/integrations');await w(1200);o.integ=await p.evaluate(()=>[...document.querySelectorAll('app-integrations h2')].map(x=>x.innerText).join('|'));
// settings
await p.goto('http://localhost:8800/settings');await w(1200);await p.evaluate(()=>[...document.querySelectorAll('.setitem')].find(x=>/Sound/.test(x.innerText)).click());await w(400);o.settings=await p.evaluate(()=>[...document.querySelectorAll('.setrow b')].map(x=>x.innerText));
await p.close();
// team typeahead
await login('dana');await p.goto('http://localhost:8800/team');await w(2000);
const ta=await p.$('app-typeahead input');await ta.click();await ta.type('Ma');await w(300);
o.taList=await p.evaluate(()=>[...document.querySelectorAll('app-typeahead li')].map(x=>x.innerText));
st=await S();const sb=(st&&st.staff.length)||0;await p.keyboard.press('ArrowDown');await p.keyboard.press('ArrowUp');await p.keyboard.press('Enter');await w(1200);
st=await S();o.taAdded=[sb,st.staff.length];
await p.close();
// resident report then handled
await login('flat42.patel');await p.goto('http://localhost:8800/buildings/b0');await w(1500);
await ionIn('ion-content','What is the problem?','Bin store door broken');
await p.evaluate(()=>{const t=[...document.querySelectorAll('ion-textarea')].find(x=>/Details/.test(x.label));const e=t.querySelector('textarea');e.value='The bin store door will not lock.';e.dispatchEvent(new Event('input',{bubbles:true}))});
await btn('Send to the team');await yes();await w(800);await p.close();
await login('kadri');await p.goto('http://localhost:8800/buildings/b0');await w(1500);await tab('inbox');
await p.evaluate(()=>[...document.querySelectorAll('app-inbox .em')].find(x=>/Bin store door broken/.test(x.innerText)).click());await w(500);
await btn('Create tasks from email');await w(1500);
await p.evaluate(()=>[...document.querySelectorAll('ion-modal ion-button')].find(b=>/create|confirm/i.test(b.innerText)).click());await yes();await w(1200);await p.close();
await login('flat42.patel');await p.goto('http://localhost:8800/buildings/b0');await w(1800);
o.handled=await p.evaluate(()=>document.querySelector('.upd1')?.innerText);
await p.close();
// reminder on a personal task fires to the bell (demo checks every 20 seconds)
await login('kadri');await p.goto('http://localhost:8800/my-tasks');await w(1500);
await p.evaluate(()=>document.querySelector('ion-fab-button').click());await w(1000);
await p.evaluate(()=>{const i=document.querySelector('ion-modal ion-input input');i.value='Call the insurer back';i.dispatchEvent(new Event('input',{bubbles:true}))});await w(200);
await p.evaluate(()=>[...document.querySelectorAll('ion-modal ion-button')].find(b=>/add|save|create/i.test(b.innerText)).click());await w(1200);
await p.evaluate(()=>[...document.querySelectorAll('app-task-card')].find(x=>/Call the insurer back/.test(x.innerText)).querySelector('ion-item').click());await w(1500);
o.mine=await p.evaluate(()=>!!document.querySelector('.mine'));
const at=new Date(Date.now()+30000);const pad=n=>String(n).padStart(2,'0');const loc=`${at.getFullYear()}-${pad(at.getMonth()+1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`;
await p.evaluate(v=>{const i=[...document.querySelectorAll('.mine ion-input')].find(x=>x.type==='datetime-local');i.value=v;i.dispatchEvent(new CustomEvent('ionChange',{detail:{value:v}}))},loc);await w(800);
await btn('\\+1 day');await w(800);
st=await S();const rt=st.tasks.find(t=>t.title==='Call the insurer back');o.rem=rt&&[!!rt.remind,rt.due];
await w(55000);
st=await S();o.remFired=st.notifications.some(n=>/^Reminder: Call the insurer back/.test(n.body));
}catch(e){o.err=e.stack}
console.log(JSON.stringify(o,null,1));console.log('ERRS',errs);await b.close()})();
