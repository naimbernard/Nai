const pp=require('puppeteer-core');(async()=>{const b=await pp.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});const errs=[];const o={};const w=t=>new Promise(r=>setTimeout(r,t));
const P=async()=>{const p=await b.newPage();p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/fonts.googleapis|ERR_|403/.test(m.text()))Promise.all(m.args().map(a=>a.evaluate(x=>x&&x.message?x.message:String(x)))).then(v=>errs.push(v.join(' ')))});await p.setRequestInterception(true);p.on('request',r=>/fonts\.g|microsoftonline/.test(r.url())?r.abort():r.continue());await p.setViewport({width:1300,height:900});return p};
let p;
const btn=async(re,scope='')=>p.evaluate((re,scope)=>{const x=[...document.querySelectorAll(scope+'ion-button')].filter(x=>!x.disabled&&x.offsetParent!==null).find(x=>new RegExp(re,'i').test(x.innerText));if(x){x.click();return true}return false},re,scope);
const yes=async()=>{await w(500);await p.evaluate(()=>{const x=[...document.querySelectorAll('ion-alert button')].find(x=>/yes/i.test(x.innerText));x&&x.click()});await w(1300)};
const login=async u=>{p=await P();await p.goto('http://localhost:8800/login');await w(1200);await p.type('#lUser',u);await p.type('#lPass','jfm2026');await p.focus('app-slide-verify .slider');await p.keyboard.press('End');await p.click('#lBtn');await w(1800)};
const tab=async v=>{await p.evaluate(v=>document.querySelector(`ion-segment-button[value=${v}]`).click(),v);await w(1100)};
const typeIn=async(sel,txt)=>p.evaluate((sel,txt)=>{const e=document.querySelector(sel);e.value=txt;e.dispatchEvent(new Event('input',{bubbles:true}))},sel,txt);
const ionIn=async(scope,label,val,ta)=>p.evaluate((scope,label,val,ta)=>{const i=[...document.querySelectorAll(scope+(ta?' ion-textarea':' ion-input'))].find(x=>(x.label||'').startsWith(label));const e=i.querySelector(ta?'textarea':'input');e.value=val;e.dispatchEvent(new Event('input',{bubbles:true}))},scope,label,val,ta);
try{
p=await P();await p.goto('http://localhost:8800/');await w(800);await p.evaluate(()=>localStorage.clear());await p.close();
await login('kadri');await p.goto('http://localhost:8800/buildings/b0');await w(1500);await tab('inbox');
o.list=await p.evaluate(()=>[...document.querySelectorAll('app-inbox .em')].map(e=>e.innerText.replace(/\n/g,' | ')));
await p.evaluate(()=>[...document.querySelectorAll('app-inbox .em')].find(e=>/Leak/.test(e.innerText)).click());await w(700);
await btn('Create tasks from email','app-inbox ');await w(1200);
o.draft=await p.evaluate(()=>[document.querySelector('ion-modal ion-title')?.innerText,[...document.querySelectorAll('ion-modal ion-input input')].map(i=>i.value),document.querySelector('ion-modal .nt')?.innerText,[...document.querySelectorAll('ion-modal ion-select')].map(s=>s.value).slice(0,4)]);
await btn('Confirm and create','ion-modal ');await w(1500);
o.raised=await p.evaluate(()=>[...document.querySelectorAll('app-inbox .em')].find(e=>/Leak/.test(e.innerText))?.innerText.replace(/\n/g,' | '));
// compose to owners
await btn('New email','app-inbox ');await w(500);
await typeIn('app-recipients input','owners');await w(300);o.sugg=await p.evaluate(()=>[...document.querySelectorAll('app-recipients .sugg button')].map(b=>b.innerText));
await p.evaluate(()=>document.querySelector('app-recipients .sugg button').click());await w(300);
await typeIn('app-recipients input','tenants');await w(300);await p.evaluate(()=>document.querySelector('app-recipients .sugg button').click());await w(300);
await ionIn('app-inbox','Subject','Service charge reminder');await ionIn('app-inbox','Message','Please pay your balance.',true);await w(400);
o.blocked=await p.evaluate(()=>[document.querySelector('app-inbox .warn')?.innerText,document.querySelector('app-recipients p')?.innerText]);
await p.evaluate(()=>[...document.querySelectorAll('app-recipients .rchip')].find(c=>/tenants/.test(c.innerText)).querySelector('.x').click());await w(400);
o.unblocked=await p.evaluate(()=>!document.querySelector('app-inbox .warn'));
await btn('^Send$','app-inbox ');await yes();
o.sent=await p.evaluate(()=>document.querySelector('app-inbox .em')?.innerText.replace(/\n/g,' | '));
// notices
await tab('overview');await btn('Post a notice','app-notices ');await w(500);
await ionIn('app-notices','Title','Budget meeting');await ionIn('app-notices','Notice','The budget for next year will be discussed on Monday.',true);await w(300);
o.nwarn=await p.evaluate(()=>document.querySelector('app-notices .warn')?.innerText);
await p.evaluate(()=>{const s=document.querySelector('app-notices ion-select');s.value='Leaseholders';s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'Leaseholders'}}))});await w(300);
await btn('Post notice','app-notices ');await yes();
await btn('Post a notice','app-notices ');await w(500);await ionIn('app-notices','Title','Fire alarm test');await ionIn('app-notices','Notice','Monday at 10am. The alarm will sound for a few minutes.',true);await w(200);await btn('Post notice','app-notices ');await yes();
o.notices=await p.evaluate(()=>[...document.querySelectorAll('app-notices .nt')].map(n=>n.innerText.split('\n').slice(0,1).join('')+' / '+(n.innerText.match(/read by[^\n]*/)||[''])[0]));
await p.close();
// leaseholder
await login('flat42.patel');await p.goto('http://localhost:8800/buildings/b0');await w(1800);
o.resNotices=await p.evaluate(()=>[...document.querySelectorAll('app-notices .nt')].map(n=>n.innerText.split('\n')[0]));
await btn('Mark as read','app-notices ');await w(1000);
await ionIn('','What is the problem','Entry phone not working');await ionIn('','Details','The door does not open when I buzz visitors in.',true);await btn('Send to the team');await w(1200);
o.reported=await p.evaluate(()=>document.querySelector('ion-toast')?.message);
o.noInboxTab=await p.evaluate(()=>!document.querySelector('ion-segment-button[value=inbox]'));
await p.close();
await login('flat18.reed');await p.goto('http://localhost:8800/buildings/b0');await w(1800);o.tenantNotices=await p.evaluate(()=>[...document.querySelectorAll('app-notices .nt')].map(n=>n.innerText.split('\n')[0]));await p.close();
// kadri sees report + read count
await login('kadri');await p.goto('http://localhost:8800/buildings/b0');await w(1500);
o.readCounts=await p.evaluate(()=>[...document.querySelectorAll('app-notices .nt')].map(n=>(n.innerText.match(/read by[^\n]*/)||[''])[0]));
await tab('inbox');o.report=await p.evaluate(()=>document.querySelector('app-inbox .em')?.innerText.replace(/\n/g,' | '));
// personal inbox + settings
await p.goto('http://localhost:8800/inbox');await w(2000);o.inboxPage=await p.evaluate(()=>[...document.querySelectorAll('ion-button')].map(b=>b.innerText).filter(t=>/outlook|new email/i.test(t)));
await p.goto('http://localhost:8800/settings');await w(1500);
await p.evaluate(()=>{const s=document.querySelector('app-settings ion-segment');s.value='dark';s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'dark'}}))});await w(800);
o.dark=await p.evaluate(()=>document.documentElement.classList.contains('ion-palette-dark'));await p.screenshot({path:'/tmp/v14_dark.png'});
await p.goto('http://localhost:8800/buildings/b0');await w(1500);o.darkAfterNav=await p.evaluate(()=>document.documentElement.classList.contains('ion-palette-dark'));
}catch(e){o.FAIL=e.message.slice(0,300)}
console.log(JSON.stringify(o,null,1),errs);await b.close()})();
