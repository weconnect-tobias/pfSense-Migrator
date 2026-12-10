// Packages tab: list, TXT export (names/versions/counts only, no setting values) and print view.
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const path = require('path'), fs = require('fs'), os = require('os');
const DIR = process.argv[2] || path.resolve(__dirname, '..');
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
(async () => {
  const b = await chromium.launch();
  for (const locale of ['en-US', 'sv-SE']) {
    const ctx = await b.newContext({ locale, acceptDownloads: true });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { window.__printed = null; window.print = () => { window.__printed = { cls: document.body.className, title: document.title, html: document.getElementById('printArea').innerText }; }; });
    await p.goto('file://' + DIR + '/index.html');
    await p.setInputFiles('#fileInput', DIR + '/testconfigs/sg4200.xml'); await p.waitForSelector('#work:not(.hidden)');
    ok(await p.$eval('#pkgCount', e => e.textContent) === '2', `[${locale}] badge shows 2 packages`);
    await p.click('button[data-pane="pane-packages"]');
    const table = await p.$eval('#pkgList', e => e.innerText);
    ok(/pfBlockerNG/.test(table) && /suricata/.test(table) && /3\.2\.0_8/.test(table) && /7\.0\.6/.test(table), `[${locale}] table lists names and versions`);
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#pkgTxtBtn')]);
    const f = path.join(os.tmpdir(), 'pkgs.txt'); await d.saveAs(f); const txt = fs.readFileSync(f, 'utf8');
    ok(d.suggestedFilename() === 'sg4200-packages.txt', `[${locale}] file name ${d.suggestedFilename()}`);
    ok(/pfBlockerNG/.test(txt) && /suricata/.test(txt) && /7\.0\.6/.test(txt) && /pfblockerng/.test(txt), `[${locale}] txt has packages, versions, settings sections`);
    ok(!/inbound_interface|lan,opt1|<|CDATA/.test(txt), `[${locale}] txt has no setting values or XML`);
    ok(!/\b(ui|m|p)\.[a-zA-Z]+\b/.test(txt.replace(/\S+\.(xml|txt)/g, '')), `[${locale}] txt has no raw i18n keys`);
    await p.click('#pkgPrintBtn');
    const pr = await p.evaluate(() => window.__printed);
    ok(pr && /printing/.test(pr.cls) && pr.title === 'sg4200-packages' && /suricata/.test(pr.html), `[${locale}] print view prepared (title ${pr && pr.title})`);
    await p.waitForTimeout(1200);
    ok(!(await p.evaluate(() => document.body.classList.contains('printing'))), `[${locale}] print mode cleaned up`);
    // config without packages
    await p.setInputFiles('#fileInput', DIR + '/testconfigs/sg2100.xml'); await p.waitForTimeout(300);
    const none = await p.$eval('#pkgList', e => e.innerText), dis = await p.$eval('#pkgTxtBtn', e => e.disabled);
    ok(dis && none.length > 0, `[${locale}] no-package config: buttons disabled, message "${none.trim()}"`);
    ok(errs.length === 0, `[${locale}] no page errors ${errs.join('; ')}`);
    if (locale === 'sv-SE') console.log('--- sv TXT ---\n' + txt);
    await ctx.close();
  }
  await b.close(); process.exit(fail ? 1 : 0);
})();
