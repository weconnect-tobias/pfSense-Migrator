const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const DIR=process.argv[2] || require('path').resolve(__dirname, '..');
(async()=>{const b=await chromium.launch();
for (const loc of ['sv-SE','nb-NO','nn-NO','no','da-DK','fi-FI','de-AT','fr-FR','es-ES','it-IT','nl-NL','pl-PL','pt-BR','ja-JP','en-US']) {
  const ctx=await b.newContext({locale:loc, acceptDownloads:true});const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto('file://'+DIR+'/index.html');
  await p.setInputFiles('#fileInput',DIR+'/testconfigs/sg1100.xml');await p.waitForSelector('#work:not(.hidden)');
  await p.selectOption('#targetSelect','sg2100');
  await p.click('button[data-pane="pane-ifaces"]');
  const txt=await p.evaluate(()=>document.body.innerText);
  const raw=(txt.match(/\b(ui|m|c|p|cat|info)\.[a-z][A-Za-z0-9]+/g)||[]).filter(x=>!/^(c|p|m)\.(dev|xml)/.test(x));
  console.log(loc.padEnd(6),'->',await p.evaluate(()=>I18N.lang),'|',await p.$eval('#downloadBtn',e=>e.textContent),'|',(await p.$eval('#validation',e=>e.innerText)).replace(/\n/g,' / ').slice(0,110),'| raw:',raw.join(','),'errs:',errs.join(';'));
  await ctx.close();
}
// persistence + switch after load keeps plan
const ctx=await b.newContext({locale:'sv-SE'});const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('file://'+DIR+'/index.html');
await p.setInputFiles('#fileInput',DIR+'/testconfigs/sg1100.xml');await p.waitForSelector('#work:not(.hidden)');
await p.selectOption('#targetSelect','sg6100');
await p.selectOption('tr[data-item="if:opt1"] select[data-field="port"]','igc3');
await p.selectOption('#langSelect','de');
console.log('after switch: lang',await p.evaluate(()=>I18N.lang),'target',await p.$eval('#targetSelect',e=>e.value),'opt1 port',await p.$eval('tr[data-item="if:opt1"] select[data-field="port"]',e=>e.value),'| h2:',await p.$eval('h2',e=>e.textContent));
await p.click('#previewBtn'); console.log('preview de:',(await p.$eval('#preview',e=>e.innerText)).slice(0,200).replace(/\n/g,' / '));
await p.screenshot({path:'/tmp/tests/de.png',fullPage:false});
await p.reload(); console.log('after reload lang:',await p.evaluate(()=>I18N.lang), 'errs', errs);
await b.close();})();
