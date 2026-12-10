const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const fs = require('fs'), path = require('path');
const DIR = process.argv[2] || path.resolve(__dirname, '..');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('file://' + DIR + '/index.html');
  const configs = fs.readdirSync(DIR + '/testconfigs').filter(f => f.endsWith('.xml'));
  let fails = 0, combos = 0;
  for (const f of configs) {
    const xml = fs.readFileSync(path.join(DIR, 'testconfigs', f), 'utf8');
    const res = await page.evaluate(({ xml, f }) => {
      const M = window.NetgateMigrator; const DB = remoteDevices;
      const doc = new DOMParser().parseFromString(xml, 'text/xml');
      const cfg = M.parseConfig(doc);
      const det = M.detectModels(cfg, DB);
      const source = det[0] && det[0].model;
      const out = { file: f, detected: det.slice(0, 3).map(d => d.model.id + ':' + d.score.toFixed(2)), combos: [] };
      const targets = DB.concat([M.customModel('vtnet0, vtnet1')]);
      for (const target of targets) {
        const a = M.analyze(cfg, source);
        const plan = M.defaultPlan(a, target);
        const v = M.validate(cfg, a, plan, target, source);
        const c = { target: target.id, errors: v.errors, problems: [], mapping: {} };
        if (!v.errors.length) {
          const r = M.applyPlan(doc, a, plan, target, source);
          const s = M.serialize(r.doc);
          const d2 = new DOMParser().parseFromString(s, 'text/xml');
          if (d2.getElementsByTagName('parsererror').length) c.problems.push('output does not parse');
          const cfg2 = M.parseConfig(d2);
          const vl = {}; cfg2.vlans.forEach(x => vl[x.vlanif] = x);
          if (d2.querySelector('vif')) c.problems.push('<vif> present');
          const pk = d => { const e = d.querySelector('pfsense > installedpackages'); return e ? new XMLSerializer().serializeToString(e) : ''; };
          if (pk(d2) !== pk(doc)) c.problems.push('<installedpackages> changed');
          if (source.id !== target.id && d2.querySelector('interfaces switchif')) c.problems.push('<switchif> kept');
          const devs = new Set(target.ports.map(p => p.dev).concat(target.ports.map(p => p.base).filter(Boolean)));
          const pppPorts = {}; cfg2.ppps.forEach(p => pppPorts[p.ifname] = p.ports);
          cfg2.interfaces.forEach(i => {
            let dev = i.dev;
            if (M.devKind(dev) === 'ppp') dev = (pppPorts[dev] || [])[0];
            c.mapping[i.id] = i.dev + (i.dev !== dev ? '(' + dev + ')' : '');
            const k = M.devKind(dev);
            if (k === 'virtual') return;
            if (k === 'vlan') {
              const x = vl[dev]; if (!x) { c.problems.push(`${i.id}: VLAN ${dev} missing in <vlans>`); return; }
              if (x.parent + '.' + x.tag !== dev) c.problems.push(`${i.id}: vlan entry mismatch`);
              if (!devs.has(x.parent) && !devs.has(dev)) c.problems.push(`${i.id}: parent ${x.parent} not on target`);
            } else if (!devs.has(dev)) c.problems.push(`${i.id}: ${dev} not a target port`);
          });
          cfg2.vlans.forEach(x => { if (!devs.has(x.parent) && !devs.has(x.vlanif)) c.problems.push(`vlan ${x.vlanif} parent not on target`); });
          const usesLagg = cfg2.vlans.some(x => x.parent === 'lagg0');
          if (usesLagg !== cfg2.laggs.some(l => l.laggif === 'lagg0')) c.problems.push('lagg0 mismatch');
          if (target.lagg && usesLagg) { const l = cfg2.laggs.find(x => x.laggif === 'lagg0'); if (l.members.join(',') !== target.lagg.members.join(',')) c.problems.push('lagg members ' + l.members); }
          if (cfg2.switches && source.id !== target.id) c.problems.push('switches kept');
          // counts preserved
          if (cfg2.interfaces.length !== cfg.interfaces.length) c.problems.push('interface count changed');
          if (d2.querySelectorAll('filter > rule').length !== doc.querySelectorAll('filter > rule').length) c.problems.push('rules changed');
          c.warnings = r.warnings;
        }
        out.combos.push(c);
      }
      return out;
    }, { xml, f });
    console.log(`\n== ${f}  detected: ${res.detected.join(', ')}`);
    for (const c of res.combos) {
      combos++;
      const bad = c.problems.length;
      if (bad) fails++;
      console.log(`${bad ? 'FAIL' : c.errors.length ? 'ERR ' : 'ok  '} -> ${c.target.padEnd(7)} ${c.errors.length ? 'ERRORS: ' + c.errors.join(' | ') : JSON.stringify(c.mapping)} ${bad ? 'PROBLEMS: ' + c.problems.join('; ') : ''}${c.warnings && c.warnings.length ? ' WARN: ' + c.warnings.join(' | ') : ''}`);
    }
  }
  console.log(`\n${combos} combos, ${fails} with structural problems. page errors: ${JSON.stringify(errs)}`);
  await browser.close();
})();
