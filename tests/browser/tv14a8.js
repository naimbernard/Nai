const pp=require('puppeteer-core');(async()=>{const b=await pp.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});const errs=[];const o={};const w=t=>new Promise(r=>setTimeout(r,t));
const p=await b.newPage();p.on('pageerror',e=>errs.push(e.message));await p.setRequestInterception(true);p.on('request',r=>/fonts\.g/.test(r.url())?r.abort():r.continue());
await p.setViewport({width:400,height:860,isMobile:true});
try{
await p.goto('http://localhost:8800/login');await w(1200);
o.manifest=await p.evaluate(async()=>{const l=document.querySelector('link[rel=manifest]');const j=await (await fetch(l.href)).json();return [j.name,j.display,j.icons.length]});
await p.type('#lUser','kadri');await p.type('#lPass','jfm2026');await p.focus('app-slide-verify .slider');await p.keyboard.press('End');await p.click('#lBtn');await w(2000);
await w(33000);
o.sw=await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();return r?(r.active||r.installing||r.waiting)?.scriptURL:null});
await p.goto('http://localhost:8800/settings');await w(1500);
o.settings=await p.evaluate(()=>document.querySelector('app-settings').innerText.match(/Phone app and alerts[\s\S]{0,260}/)?.[0].replace(/\n/g,' | '));
await p.screenshot({path:'/tmp/v14_settings_mobile.png',fullPage:true});
// offline start
await p.setOfflineMode(true);await p.goto('http://localhost:8800/');await w(2500);o.offline=await p.evaluate(()=>document.body.innerText.slice(0,80).replace(/\n/g,' | '));
await p.setOfflineMode(false);
}catch(e){o.FAIL=e.message.slice(0,300)}
console.log(JSON.stringify(o,null,1),errs);await b.close()})();
