const pp=require('puppeteer-core');(async()=>{const b=await pp.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});const errs=[];const o={};const w=t=>new Promise(r=>setTimeout(r,t));
const P=async()=>{const p=await b.newPage();p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/fonts.googleapis|ERR_|403/.test(m.text()))Promise.all(m.args().map(a=>a.evaluate(x=>x&&x.message?x.message:String(x)))).then(v=>errs.push(v.join(' ')))});await p.setRequestInterception(true);p.on('request',r=>/fonts\.g/.test(r.url())?r.abort():r.continue());await p.setViewport({width:1300,height:900});const cdp=await p.target().createCDPSession();await cdp.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:'/tmp/dl'});return p};
let p;
const btn=async(re,scope='')=>p.evaluate((re,scope)=>{const x=[...document.querySelectorAll(scope+'ion-button')].filter(x=>!x.disabled&&x.offsetParent!==null).find(x=>new RegExp(re,'i').test(x.innerText));if(x){x.click();return true}return false},re,scope);
const yes=async()=>{await w(500);await p.evaluate(()=>{const x=[...document.querySelectorAll('ion-alert button')].find(x=>/yes|confirm|mark away/i.test(x.innerText));x&&x.click()});await w(1300)};
const login=async u=>{p=await P();await p.goto('http://localhost:8800/login');await w(1200);await p.type('#lUser',u);await p.type('#lPass','jfm2026');await p.focus('app-slide-verify .slider');await p.keyboard.press('End');await p.click('#lBtn');await w(1800)};
const sel=async(el,val)=>p.evaluate((el,val)=>{el.value=val;el.dispatchEvent(new CustomEvent('ionChange',{detail:{value:val}}))},el,val);
const openTaskByTitle=async(title)=>{await p.evaluate(t=>[...document.querySelectorAll('app-task-card ion-item')].find(x=>x.innerText.includes(t)).click(),title);await w(1300)};
try{
p=await P();await p.goto('http://localhost:8800/');await w(800);await p.evaluate(()=>localStorage.clear());await p.close();
await login('dana');
o.nav=await p.evaluate(()=>[...document.querySelectorAll('ion-menu ion-item')].map(i=>i.innerText.replace(/\n/g,' ')).slice(0,5));
await p.goto('http://localhost:8800/team');await w(1500);
o.chips=await p.evaluate(()=>document.querySelector('app-team .actions').innerText.replace(/\n/g,' | '));
// set lead on a no lead building
const nl=await p.evaluateHandle(()=>[...document.querySelectorAll('app-team .card-pad.gap')][0].querySelector('ion-select'));await sel(nl,'u-kadri');await w(1200);
o.chips2=await p.evaluate(()=>document.querySelector('app-team .actions').innerText.replace(/\n/g,' | '));
// add Tom to Beta Road (third card)
const add=await p.evaluateHandle(()=>[...document.querySelectorAll('app-team .card-pad')].find(c=>/Beta Road/.test(c.innerText)).querySelector('.addp'));await sel(add,'u-tom');await w(1200);
o.beta=await p.evaluate(()=>[...document.querySelectorAll('app-team .card-pad')].find(c=>/Beta Road/.test(c.innerText)).innerText.replace(/\n/g,' | ').slice(0,200));
// add employee
await btn('Add employee');await w(500);
await p.evaluate(()=>{const set=(l,v)=>{const i=[...document.querySelectorAll('app-team ion-input')].find(x=>x.label.startsWith(l)).querySelector('input');i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}))};set('Full name','Lena Brooks');set('First name','Lena');set('Work email','lena@jfm.example')});await w(200);
await btn('Add and send');await w(1200);o.added=await p.evaluate(()=>document.querySelector('ion-toast')?.message);
// by employee view
await p.evaluate(()=>{const s=document.querySelector('app-team ion-segment');s.value='p';s.dispatchEvent(new CustomEvent('ionChange',{detail:{value:'p'}}))});await w(800);
o.people=await p.evaluate(()=>[...document.querySelectorAll('app-team .card-pad')].map(c=>c.innerText.split('\n').slice(0,2).join(' ')).slice(0,8));
await p.screenshot({path:'/tmp/v14_team.png',fullPage:true});
// clients
await p.goto('http://localhost:8800/clients');await w(2500);o.clients=await p.evaluate(()=>[...document.querySelectorAll('app-clients .card-pad h2')].map(h=>h.innerText));
o.clientTiles=await p.evaluate(()=>document.querySelector('app-clients .tiles')?.innerText.replace(/\n/g,' '));
await btn('All clients, Excel');await w(2500);o.xlsx=await p.evaluate(()=>window.JFM_LAST_XLSX&&window.JFM_LAST_XLSX.sheets.map(s=>s.name+':'+s.rows.length));
await p.close();
// Kadri sends work to Tom
await login('kadri');await p.goto('http://localhost:8800/buildings/b0');await w(1500);await p.evaluate(()=>document.querySelector('ion-segment-button[value=works]').click());await w(1000);
await openTaskByTitle('Lift repair quotation');
o.sendOpts=await p.evaluate(()=>!!document.querySelector('ion-modal .asg'));
const s1=await p.evaluateHandle(()=>[...document.querySelectorAll('ion-modal .asg ion-select')].pop());await sel(s1,'u-tom');
await p.evaluate(()=>{const i=[...document.querySelectorAll('ion-modal .asg ion-input input')].pop();i.value='Can you chase the electrician';i.dispatchEvent(new Event('input',{bubbles:true}))});await w(200);
await btn('^Send$','ion-modal ');await yes();
o.afterSend=await p.evaluate(()=>document.querySelector('ion-modal .asg')?.innerText.slice(0,160).replace(/\n/g,' | '));
await p.close();
// Tom gets pop up and declines
await login('tom');await w(1000);
o.pop=await p.evaluate(()=>document.querySelector('app-bell .pop')?.innerText.replace(/\n/g,' | '));
await p.evaluate(()=>[...document.querySelectorAll('app-bell .pop .chip')].find(c=>/Too busy/.test(c.innerText)).click());await w(1500);
o.popGone=await p.evaluate(()=>!document.querySelector('app-bell .pop'));
await p.close();
// Kadri sees urgent bell, escalates
await login('kadri');await w(1000);
o.bellKadri=await p.evaluate(()=>[document.querySelector('app-bell ion-badge')?.innerText,document.querySelector('app-bell ion-badge')?.getAttribute('color'),document.querySelector('app-bell .pop')?.innerText.replace(/\n/g,' | ')]);
await p.goto('http://localhost:8800/my-tasks');await w(1500);o.sent=await p.evaluate(()=>[...document.querySelectorAll('ion-list-header')].map(h=>h.innerText));
await openTaskByTitle('Lift repair quotation');
o.declinedView=await p.evaluate(()=>document.querySelector('ion-modal .asg')?.innerText.slice(0,260).replace(/\n/g,' | '));
await btn('send to manager','ion-modal ');await yes();
await p.close();
// Dana chooses who takes it
await login('dana');await w(1000);
o.danaPop=await p.evaluate(()=>document.querySelector('app-bell .pop.red')?.innerText.replace(/\n/g,' | ').slice(0,200));
await p.evaluate(()=>document.querySelector('app-bell .bell').click());await w(400);
await p.evaluate(()=>document.querySelector('app-bell .n.urgent').click());await w(1500);
o.danaView=await p.evaluate(()=>document.querySelector('ion-modal .asg')?.innerText.slice(0,200).replace(/\n/g,' | '));
const s2=await p.evaluateHandle(()=>[...document.querySelectorAll('ion-modal .asg ion-select')].pop());await sel(s2,'u-maya');await btn('^Send$','ion-modal ');await w(800);
o.needNote=await p.evaluate(()=>document.querySelector('ion-toast')?.message);
await p.evaluate(()=>{const i=[...document.querySelectorAll('ion-modal .asg ion-input input')].pop();i.value='Maya please cover, Tom is stretched';i.dispatchEvent(new Event('input',{bubbles:true}))});await w(200);
await btn('^Send$','ion-modal ');await yes();
await p.close();
// Maya accepts from My tasks
await login('maya');await w(1000);
await p.evaluate(()=>document.querySelector('app-bell .pop ion-button').click());await w(1500);
await p.goto('http://localhost:8800/my-tasks');await w(1500);o.maya=await p.evaluate(()=>[...document.querySelectorAll('ion-list-header')].map(h=>h.innerText).concat([...document.querySelectorAll('app-task-card h2')].map(h=>h.innerText).slice(0,2)));
await p.screenshot({path:'/tmp/v14_maya.png'});
const st=await p.evaluate(()=>JSON.parse(localStorage.getItem('jfm_app_demo_v1')).tasks.find(t=>t.title.includes('Lift repair quotation')));o.final=[st.owner_id,st.assign.status,st.assign.from];
}catch(e){o.FAIL=e.message.slice(0,300)}
console.log(JSON.stringify(o,null,1),errs);await b.close()})();
