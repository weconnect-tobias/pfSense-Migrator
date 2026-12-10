/*
 * NetgateMigrator: the logic of the pfSense config migrator, without any UI.
 * Works on an XML DOM Document (browser DOMParser). Loaded by index.html.
 *
 * Idea: pfSense refers to interfaces by their logical name (wan, lan, opt1 ...)
 * everywhere (rules, DHCP, NAT, gateways ...). Only a few places name the hardware
 * device (igc0, mvneta0.4091 ...). So a migration = give every logical interface a new
 * device on the target box, rewrite <vlans>, <ppps>, <laggs> and drop <switches>.
 */
(function (root) {
  "use strict";
  // Translations come from i18n.js + lang/*.js. Without them the key is returned.
  const t = (k, p) => (root.I18N ? root.I18N.t(k, p) : k + (p ? " " + JSON.stringify(p) : ""));

  const PPP_PREFIXES = ["pppoe", "pptp", "l2tp", "ppp"];

  // ---------- small DOM helpers ----------
  function kids(el, name) {
    if (!el) return [];
    return Array.from(el.children).filter(c => !name || c.nodeName === name);
  }
  function kid(el, name) { return kids(el, name)[0] || null; }
  function text(el, name) {
    const k = name ? kid(el, name) : el;
    return k ? k.textContent.trim() : "";
  }
  function top(doc, name) { return kid(doc.documentElement, name); }
  function ensureTop(doc, name, after) {
    let el = top(doc, name);
    if (!el) {
      el = doc.createElement(name);
      const ref = after ? top(doc, after) : null;
      if (ref && ref.nextSibling) doc.documentElement.insertBefore(el, ref.nextSibling);
      else doc.documentElement.appendChild(el);
    }
    return el;
  }
  function setText(doc, parent, name, value) {
    let el = kid(parent, name);
    if (!el) { el = doc.createElement(name); parent.appendChild(el); }
    el.textContent = value;
    return el;
  }
  // Build an element from a plain object: {tag: value | object | null(empty)}
  function build(doc, name, obj, cdataKeys) {
    const el = doc.createElement(name);
    Object.keys(obj).forEach(k => {
      const v = obj[k];
      if (v === undefined) return;
      if (v !== null && typeof v === "object") { el.appendChild(build(doc, k, v, cdataKeys)); return; }
      const c = doc.createElement(k);
      if (v !== null && v !== "") {
        if (cdataKeys && cdataKeys.includes(k)) c.appendChild(doc.createCDATASection(String(v)));
        else c.textContent = String(v);
      }
      el.appendChild(c);
    });
    return el;
  }

  // Indent a node we created so the exported file stays readable (pfSense uses tabs).
  function pretty(doc, el, depth) {
    Array.from(el.childNodes).forEach(c => { if (c.nodeType === 3 && !c.textContent.trim()) el.removeChild(c); });
    const elems = Array.from(el.children);
    if (!elems.length) return el;
    elems.forEach(c => { el.insertBefore(doc.createTextNode("\n" + "\t".repeat(depth + 1)), c); pretty(doc, c, depth + 1); });
    el.appendChild(doc.createTextNode("\n" + "\t".repeat(depth)));
    return el;
  }
  function appendPretty(doc, parent, el, depth) {
    // keep the parent's closing tag on its own line
    const last = parent.lastChild;
    if (last && last.nodeType === 3 && !last.textContent.trim()) parent.removeChild(last);
    parent.appendChild(doc.createTextNode("\n" + "\t".repeat(depth)));
    pretty(doc, el, depth);
    parent.appendChild(el);
    parent.appendChild(doc.createTextNode("\n" + "\t".repeat(depth - 1)));
    return el;
  }

  function devKind(dev) {
    if (!dev) return "none";
    if (PPP_PREFIXES.some(p => new RegExp("^" + p + "\\d+$").test(dev))) return "ppp";
    if (/^lagg\d+$/.test(dev)) return "lagg";
    if (/^(ovpn[cs]?|wg|tun|tap|gif|gre|bridge|lo|enc|ipsec|vti)\d*/.test(dev) || dev.startsWith("_vip")) return "virtual";
    if (/^qinq/.test(dev) || /\.\d+\.\d+$/.test(dev)) return "qinq";
    if (/\.\d+$/.test(dev)) return "vlan";
    if (/^wlan\d+/.test(dev)) return "wireless";
    return "physical";
  }

  // ---------- model helpers ----------
  function modelById(db, id) { return (db || []).find(m => m.id === id) || null; }
  function portVlanParent(port) { return port.base || port.dev; }

  /** Ports for a "custom" target, from text like "igb0, igb1, ix0". First = WAN, second = LAN. */
  function customModel(portList) {
    const devs = String(portList || "").split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
    return {
      id: "custom", name: "Egen portlista", verified: false, custom: true,
      ports: devs.map((d, i) => ({ dev: d, label: d, role: i === 0 ? "wan" : i === 1 ? "lan" : "opt" })),
      infoKey: "info.custom"
    };
  }

  // ---------- parsing ----------
  function parseConfig(doc) {
    const root = doc.documentElement;
    if (!root || root.nodeName !== "pfsense") throw new Error(t("m.notPfsense"));
    if (kid(root, "encrypted_config") || /^-----BEGIN config\.xml/.test(root.textContent.trim()))
      throw new Error(t("m.encrypted"));

    const cfg = { interfaces: [], vlans: [], laggs: [], ppps: [], qinqs: [], switches: null, version: text(root, "version"), packages: [] };
    // Installed packages are passed through untouched; only listed so the user can be warned
    kids(top(doc, "installedpackages"), "package").forEach(p => { const n = text(p, "name"); if (n) cfg.packages.push(n); });

    kids(top(doc, "interfaces")).forEach(n => {
      cfg.interfaces.push({
        id: n.nodeName,
        descr: text(n, "descr") || n.nodeName.toUpperCase(),
        dev: text(n, "if"),
        enabled: !!kid(n, "enable"),
        ipaddr: text(n, "ipaddr"),
        subnet: text(n, "subnet"),
        ipaddrv6: text(n, "ipaddrv6"),
        switchif: text(n, "switchif"),
        swport: (text(n, "switchif").match(/port(\d+)$/) || [])[1] ? parseInt(text(n, "switchif").match(/port(\d+)$/)[1], 10) : null
      });
    });
    kids(top(doc, "vlans"), "vlan").forEach(v => {
      const parent = text(v, "if"), tag = parseInt(text(v, "tag"), 10);
      cfg.vlans.push({ parent, tag, vlanif: text(v, "vlanif") || (parent + "." + tag), descr: text(v, "descr"), pcp: text(v, "pcp") });
    });
    kids(top(doc, "laggs"), "lagg").forEach(l => {
      cfg.laggs.push({ laggif: text(l, "laggif"), members: text(l, "members").split(",").map(s => s.trim()).filter(Boolean), proto: text(l, "proto") });
    });
    kids(top(doc, "ppps"), "ppp").forEach(p => {
      cfg.ppps.push({ ifname: text(p, "if"), type: text(p, "type"), ports: text(p, "ports").split(",").map(s => s.trim()).filter(Boolean) });
    });
    kids(top(doc, "qinqs"), "qinqentry").forEach(q => cfg.qinqs.push({ parent: text(q, "if"), tag: text(q, "tag") }));

    const sw = top(doc, "switches");
    if (sw) {
      cfg.switches = { groups: [] };
      sw.querySelectorAll("vlangroup").forEach(g => {
        const members = text(g, "members").split(/[\s,]+/).filter(Boolean).map(m => ({ port: parseInt(m, 10), tagged: /t$/i.test(m) }));
        cfg.switches.groups.push({ vlanid: parseInt(text(g, "vlanid"), 10), descr: text(g, "descr"), members });
      });
    }
    return cfg;
  }

  /** Guess which Netgate model a config came from. Returns [{model, score}] best first. */
  function detectModels(cfg, db) {
    const used = new Set();
    cfg.interfaces.forEach(i => used.add(i.dev));
    cfg.vlans.forEach(v => { used.add(v.parent); used.add(v.vlanif); });
    cfg.ppps.forEach(p => p.ports.forEach(x => used.add(x)));
    cfg.laggs.forEach(l => l.members.forEach(x => used.add(x)));
    const phys = [...used].filter(d => d && devKind(d) === "physical");
    const results = [];
    (db || []).forEach(m => {
      const devs = new Set();
      m.ports.forEach(p => { devs.add(p.dev); if (p.base) devs.add(p.base); });
      if (m.lagg) m.lagg.members.forEach(x => devs.add(x));
      if (m.switch) devs.add(m.switch.uplink);
      let hits = 0, misses = 0;
      phys.forEach(d => devs.has(d) ? hits++ : misses++);
      // switch-VLAN ports are strong evidence
      let strong = 0;
      m.ports.forEach(p => { if (p.base && used.has(p.dev)) strong += 2; });
      if (m.switch && cfg.switches) strong += 1;
      if (m.switch && cfg.interfaces.some(i => i.swport !== null && m.ports.some(p => (p.swports || []).includes(i.swport)))) strong += 1;
      if (hits === 0 && strong === 0) return;
      const score = hits + strong - misses * 2 - (devs.size - hits) * 0.05;
      results.push({ model: m, score });
    });
    results.sort((a, b) => b.score - a.score);
    return results;
  }

  // ---------- analysis: where does each logical interface sit on the source box? ----------
  /**
   * Returns {ports: [...sourcePorts], items: [...mappable items], virtual: [...], notes: [...]}
   * sourcePort = {key, dev, label, role, vlanParent, fromModel}
   * item = {key, kind: 'iface'|'vlan', ifaceId?, descr, oldDev, srcPort (key), tagged, tag, ppp?, pcp?, vlanDescr?}
   */
  function analyze(cfg, sourceModel) {
    const notes = [];
    const ports = [];
    const portByKey = {};
    function addPort(p) { if (!portByKey[p.key]) { portByKey[p.key] = p; ports.push(p); } return portByKey[p.key]; }

    if (sourceModel) {
      sourceModel.ports.forEach(p => addPort({ key: p.dev, dev: p.dev, label: p.label, role: p.role, vlanParent: portVlanParent(p), base: p.base, tag: p.tag, fromModel: true }));
    }
    const vlanByIf = {};
    cfg.vlans.forEach(v => { vlanByIf[v.vlanif] = v; });
    const pppByIf = {};
    cfg.ppps.forEach(p => { pppByIf[p.ifname] = p; });

    // Switch-internal ports of the source model (1100: mvneta0.4090 ...), keyed by tag
    const switchPortsByTag = {};
    const switchBases = new Set();
    const modelFrontToPort = {};   // switch front port number -> source model port (from database swports)
    if (sourceModel) sourceModel.ports.forEach(p => {
      if (p.base) { switchPortsByTag[p.tag] = p.dev; switchBases.add(p.base); }
      (p.swports || []).forEach(n => { modelFrontToPort[n] = p.dev; });
    });

    // Which front switch ports belong to which internal port (from <switches> in the config)
    function switchLocationForTag(tag) {
      if (!cfg.switches || !switchBases.size) return null;
      const internalGroups = cfg.switches.groups.filter(g => switchPortsByTag[g.vlanid]);
      const cpu = new Set();
      // CPU/uplink ports are tagged in every internal group
      if (internalGroups.length) {
        const first = internalGroups[0].members.filter(m => m.tagged).map(m => m.port);
        first.forEach(p => { if (internalGroups.every(g => g.members.some(m => m.port === p && m.tagged))) cpu.add(p); });
      }
      const frontToPort = Object.assign({}, modelFrontToPort);
      internalGroups.forEach(g => g.members.forEach(m => { if (!cpu.has(m.port) && !m.tagged) frontToPort[m.port] = switchPortsByTag[g.vlanid]; }));
      const g = cfg.switches.groups.find(x => x.vlanid === tag);
      if (!g) return null;
      const found = [];
      g.members.forEach(m => { if (!cpu.has(m.port) && frontToPort[m.port] && !found.includes(frontToPort[m.port])) found.push(frontToPort[m.port]); });
      return found;
    }
    function defaultSwitchPort() {
      const lan = sourceModel && sourceModel.ports.find(p => p.base && p.role === "lan");
      return lan ? lan.dev : (sourceModel && sourceModel.ports.find(p => p.base) || {}).dev;
    }

    /** Resolve a device to {portKey, tagged, tag} */
    function locate(dev) {
      const kind = devKind(dev);
      if (kind === "physical" || kind === "wireless") {
        if (!portByKey[dev]) addPort({ key: dev, dev, label: dev, role: "", vlanParent: dev, fromModel: false });
        return { portKey: dev, tagged: false, tag: null };
      }
      if (kind === "lagg") {
        if (!portByKey[dev]) {
          const l = cfg.laggs.find(x => x.laggif === dev);
          addPort({ key: dev, dev, label: dev + (l ? " (" + l.members.join(", ") + ")" : ""), role: "", vlanParent: dev, fromModel: false, isLagg: true });
        }
        return { portKey: dev, tagged: false, tag: null };
      }
      if (kind === "vlan") {
        const v = vlanByIf[dev];
        const m = dev.match(/^(.*)\.(\d+)$/);
        const parent = v ? v.parent : m[1];
        const tag = v ? v.tag : parseInt(m[2], 10);
        if (portByKey[dev] && portByKey[dev].base) return { portKey: dev, tagged: false, tag: null }; // 1100 WAN/LAN/OPT itself
        if (switchBases.has(parent)) {
          const loc = switchLocationForTag(tag);
          let portKey = defaultSwitchPort();
          if (loc && loc.length) {
            const lanPick = loc.find(k => portByKey[k] && portByKey[k].role === "lan");
            portKey = lanPick || loc[0];
            if (loc.length > 1) notes.push(t("m.vlanMultiPorts", { tag, ports: loc.map(k => portByKey[k].label).join(", "), port: portByKey[portKey].label }));
          } else {
            notes.push(t("m.vlanNoSwitchPort", { tag, parent, port: portByKey[portKey] ? portByKey[portKey].label : portKey }));
          }
          return { portKey, tagged: true, tag };
        }
        const p = locate(parent);
        if (p.tagged) return { portKey: p.portKey, tagged: true, tag, qinq: true };
        return { portKey: p.portKey, tagged: true, tag };
      }
      return null;
    }

    const items = [];
    const virtual = [];
    const usedVlanifs = new Set();
    cfg.interfaces.forEach(i => {
      let dev = i.dev, ppp = null;
      const kind = devKind(dev);
      if (kind === "ppp") {
        ppp = pppByIf[dev];
        if (!ppp || !ppp.ports.length) { virtual.push({ ...i, reason: t("m.reasonPpp") }); return; }
        if (ppp.ports.length > 1) notes.push(t("m.mlppp", { name: `${i.descr} (${i.id})`, ports: ppp.ports.join(", ") }));
        dev = ppp.ports[0];
      }
      if (["virtual", "qinq", "none"].includes(devKind(dev))) { virtual.push({ ...i, reason: devKind(dev) === "qinq" ? t("m.reasonQinq") : t("m.reasonVirtual") }); return; }
      let loc = null;
      // <switchif>switch0.portN</switchif> says which front port of the internal switch the interface uses
      if (i.swport !== null && modelFrontToPort[i.swport]) {
        const k = devKind(dev), mp = modelFrontToPort[i.swport];
        const vm = dev.match(/^(.*)\.(\d+)$/);
        if (dev === mp || switchBases.has(dev)) loc = { portKey: mp, tagged: false, tag: null };
        else if (k === "vlan" && switchBases.has(vm[1])) loc = { portKey: mp, tagged: true, tag: parseInt(vm[2], 10) };
      }
      if (!loc) loc = locate(dev);
      if (!loc) { virtual.push({ ...i, reason: t("m.reasonUnknown") }); return; }
      if (devKind(dev) === "vlan") usedVlanifs.add(dev);
      items.push({ key: "if:" + i.id, kind: "iface", ifaceId: i.id, descr: i.descr, oldDev: dev, ppp: ppp ? ppp.ifname : null,
        srcPort: loc.portKey, tagged: loc.tagged, tag: loc.tag, vlan: vlanByIf[dev] || null, switchif: i.switchif });
    });
    // VLANs defined but not assigned to any interface (and not the source box's own switch VLANs)
    cfg.vlans.forEach(v => {
      if (usedVlanifs.has(v.vlanif)) return;
      if (portByKey[v.vlanif] && portByKey[v.vlanif].base) return;
      if (devKind(v.parent) === "vlan" && !portByKey[v.parent]) return; // QinQ-ish, leave alone
      const loc = locate(v.vlanif);
      if (!loc) return;
      items.push({ key: "vlan:" + v.vlanif, kind: "vlan", descr: v.descr || ("VLAN " + v.tag), oldDev: v.vlanif, srcPort: loc.portKey, tagged: true, tag: v.tag, vlan: v, unassigned: true });
    });
    return { ports, items, virtual, notes };
  }

  // ---------- default plan ----------
  /** Suggest a target port for every source port, by role (wan->wan, lan->lan, rest in order). */
  function suggestPortMap(analysis, targetModel) {
    const map = {};
    if (!targetModel) return map;
    const free = targetModel.ports.slice();
    const take = pred => { const i = free.findIndex(pred); return i >= 0 ? free.splice(i, 1)[0] : null; };
    const usedPorts = analysis.ports.filter(p => analysis.items.some(it => it.srcPort === p.key));
    // the role of a source port: model role, or the logical interface that sits untagged on it
    const roleOf = p => {
      const untagged = analysis.items.find(it => it.srcPort === p.key && !it.tagged && it.kind === "iface");
      if (untagged && (untagged.ifaceId === "wan" || untagged.ifaceId === "lan")) return untagged.ifaceId;
      return p.role || "opt";
    };
    const order = { wan: 0, lan: 1, opt: 2 };
    // "side": does a port belong to the WAN family or the LAN family? Used to place OPT interfaces sensibly.
    const sideOfTarget = t => (t.role === "wan" || /WAN/i.test(t.label)) ? "wan" : "lan";
    const sideOfSource = p => {
      if (roleOf(p) === "wan" || /WAN/i.test(p.label || "")) return "wan";
      const untagged = analysis.items.find(it => it.srcPort === p.key && !it.tagged && it.kind === "iface");
      return untagged && /WAN/i.test(untagged.descr) ? "wan" : "lan";
    };
    // first: OPT ports whose device name also exists as an OPT port on the target keep their name
    usedPorts.forEach(p => {
      if (roleOf(p) !== "opt" || p.base || p.isLagg) return;
      const t = take(x => x.dev === p.dev && x.role === "opt");
      if (t) map[p.key] = t.dev;
    });
    usedPorts.slice().sort((a, b) => (order[roleOf(a)] ?? 3) - (order[roleOf(b)] ?? 3)).forEach(p => {
      if (map[p.key]) return;
      if (p.isLagg && !targetModel.custom) {
        const same = targetModel.lagg && targetModel.lagg.laggif === p.dev;
        if (!same) { map[p.key] = "__keep__"; return; }
      }
      const role = roleOf(p), side = sideOfSource(p);
      const t = (role !== "opt" ? take(x => x.role === role) : null)
        || take(x => x.role === "opt" && sideOfTarget(x) === side)
        || take(x => x.role === "opt")
        || take(() => true);
      map[p.key] = t ? t.dev : "";
    });
    return map;
  }

  /** Build a full plan: for every item, its target port and tag. */
  function defaultPlan(analysis, targetModel) {
    const portMap = suggestPortMap(analysis, targetModel);
    const items = {};
    analysis.items.forEach(it => {
      items[it.key] = { port: portMap[it.srcPort] || "", tag: it.tagged ? it.tag : null };
    });
    return { portMap, items };
  }

  // ---------- computing the result ----------
  function resolveItem(item, choice, targetModel) {
    if (choice.port === "__keep__") return { dev: item.oldDev, keep: true };
    const tp = targetModel.ports.find(p => p.dev === choice.port);
    if (!tp) return { dev: "", error: choice.port ? t("m.portMissing", { port: choice.port }) : t("m.noPort") };
    if (choice.tag !== null && choice.tag !== undefined && choice.tag !== "") {
      const parent = portVlanParent(tp);
      return { dev: parent + "." + choice.tag, parent, tag: parseInt(choice.tag, 10), port: tp, tagged: true };
    }
    return { dev: tp.dev, port: tp, tagged: false, switchVlan: tp.base ? { parent: tp.base, tag: tp.tag } : null };
  }

  function validate(cfg, analysis, plan, targetModel, sourceModel) {
    const errors = [], warnings = [], info = [];
    if (!targetModel) { errors.push(t("m.selectTarget")); return { errors, warnings, info }; }
    if (!targetModel.ports.length) errors.push(t("m.noTargetPorts"));
    if (targetModel.verified === false) warnings.push(t("m.unverified", { model: targetModel.name }));
    const untaggedOn = {}, tagsOn = {};
    analysis.items.forEach(it => {
      const ch = plan.items[it.key];
      const r = resolveItem(it, ch, targetModel);
      const name = it.kind === "iface" ? `${it.descr} (${it.ifaceId})` : t("m.unassignedVlan", { tag: it.tag, descr: it.descr });
      if (r.error) { errors.push(`${name}: ${r.error}.`); return; }
      if (r.keep) { info.push(t("m.kept", { name, dev: r.dev })); return; }
      if (r.tagged) {
        if (!(r.tag >= 1 && r.tag <= 4094)) { errors.push(t("m.badTag", { name, tag: ch.tag })); return; }
        const k = r.parent + "." + r.tag;
        (tagsOn[k] = tagsOn[k] || []).push(name);
        const clash = targetModel.ports.find(p => p.base === r.parent && p.tag === r.tag);
        if (clash) errors.push(t("m.tagInternal", { name, tag: r.tag, port: clash.label }));
      } else if (it.kind === "iface") {
        (untaggedOn[r.dev] = untaggedOn[r.dev] || []).push(name);
      }
    });
    Object.keys(untaggedOn).forEach(d => { if (untaggedOn[d].length > 1) errors.push(t("m.untaggedClash", { dev: d, names: untaggedOn[d].join(", ") })); });
    Object.keys(tagsOn).forEach(k => { if (tagsOn[k].length > 1) errors.push(t("m.tagClash", { vlan: k, names: tagsOn[k].join(", ") })); });

    if (cfg.switches && (!sourceModel || !targetModel || sourceModel.id !== targetModel.id))
      info.push(t("m.switchesRemoved"));
    if (cfg.interfaces.some(i => i.switchif) && (!sourceModel || sourceModel.id !== targetModel.id))
      info.push(t("m.switchifRemoved", { ifaces: cfg.interfaces.filter(i => i.switchif).map(i => i.id).join(", ") }));
    if (targetModel.switch && targetModel.switch.mode === "dot1q") {
      const tagged = analysis.items.filter(it => {
        const r = resolveItem(it, plan.items[it.key], targetModel);
        return r.tagged && targetModel.ports.some(p => p.base === r.parent);
      }).map(it => plan.items[it.key].tag);
      warnings.push(t("m.dot1q", { model: targetModel.name, groups: targetModel.ports.filter(p => p.base).map(p => p.tag).join("/") }) +
        (tagged.length ? " " + t("m.dot1qVlans", { tags: [...new Set(tagged)].join(", ") }) : ""));
    }
    if (targetModel.switch && targetModel.switch.mode === "portvlan") {
      const onSwitch = analysis.items.filter(it => { const r = resolveItem(it, plan.items[it.key], targetModel); return r.tagged && r.parent === targetModel.switch.uplink; });
      if (onSwitch.length) info.push(t("m.portvlan", { uplink: targetModel.switch.uplink }));
    }
    analysis.virtual.forEach(v => info.push(t("m.virtualNote", { name: v.descr, id: v.id, dev: v.dev, reason: v.reason })));
    analysis.notes.forEach(n => info.push(n));
    if (cfg.packages.length) warnings.push(packageNote(cfg));
    if (sourceModel && sourceModel.id === targetModel.id) info.push(t("m.sameModel"));
    return { errors, warnings, info };
  }

  /**
   * Apply the plan to a copy of doc. Returns {doc, changes: [{what, from, to}], warnings: []}.
   */
  function applyPlan(doc, analysis, plan, targetModel, sourceModel) {
    const out = doc.cloneNode(true);
    const cfg = parseConfig(out);
    const changes = [], warnings = [];
    const rename = {};          // oldDev -> newDev
    const neededVlans = [];     // {parent, tag, vlanif, descr, pcp}
    const needVlan = v => { if (!neededVlans.some(x => x.vlanif === v.vlanif)) neededVlans.push(v); };

    const interfacesEl = top(out, "interfaces");
    analysis.items.forEach(it => {
      const r = resolveItem(it, plan.items[it.key], targetModel);
      if (r.error) throw new Error(`${it.descr}: ${r.error}`);
      if (r.keep) return;
      if (r.tagged) needVlan({ parent: r.parent, tag: r.tag, vlanif: r.dev, descr: (it.tagged && it.vlan && it.vlan.descr) || it.descr, pcp: it.vlan ? it.vlan.pcp : "" });
      if (r.switchVlan) {
        const sp = targetModel.ports.find(p => p.dev === r.dev);
        needVlan({ parent: r.switchVlan.parent, tag: r.switchVlan.tag, vlanif: r.dev, descr: sp ? sp.label.replace(/[^\w -]/g, "") : "", pcp: "", internal: true });
      }
      if (it.oldDev !== r.dev) rename[it.oldDev] = r.dev;
      if (it.kind === "iface") {
        const n = kid(interfacesEl, it.ifaceId);
        if (it.ppp) {
          const pppEl = kids(top(out, "ppps"), "ppp").find(p => text(p, "if") === it.ppp);
          const ports = text(pppEl, "ports").split(",").map(s => s.trim());
          ports[0] = r.dev;
          setText(out, pppEl, "ports", ports.join(","));
          changes.push({ what: t("c.via", { name: `${it.descr} (${it.ifaceId})`, ppp: it.ppp }), from: it.oldDev, to: r.dev });
        } else {
          setText(out, n, "if", r.dev);
          changes.push({ what: `${it.descr} (${it.ifaceId})`, from: it.oldDev, to: r.dev });
        }
      } else {
        changes.push({ what: t("c.unassignedVlan", { descr: it.descr }), from: it.oldDev, to: r.dev });
      }
    });

    // Rewrite other device references (lagg members, extra ppp ports, qinq parents)
    const renameList = val => val.split(",").map(s => rename[s.trim()] || s.trim()).join(",");
    kids(top(out, "laggs"), "lagg").forEach(l => { const m = kid(l, "members"); if (m) m.textContent = renameList(m.textContent); });
    kids(top(out, "ppps"), "ppp").forEach(p => { const m = kid(p, "ports"); if (m) m.textContent = renameList(m.textContent); });
    kids(top(out, "qinqs"), "qinqentry").forEach(q => { const m = kid(q, "if"); if (m && rename[m.textContent.trim()]) m.textContent = rename[m.textContent.trim()]; });

    // Target needs a lagg (7100)?
    if (targetModel.lagg && neededVlans.some(v => v.parent === targetModel.lagg.laggif)) {
      const laggs = ensureTop(out, "laggs", "interfaces");
      const exists = kids(laggs, "lagg").some(l => text(l, "laggif") === targetModel.lagg.laggif);
      if (!exists) {
        appendPretty(out, laggs, build(out, "lagg", { members: targetModel.lagg.members.join(","), descr: "Switch uplink", laggif: targetModel.lagg.laggif, proto: targetModel.lagg.proto, lacptimeout: "slow", lagghashing: "l2,l3,l4" }, ["descr"]), 2);
        changes.push({ what: t("c.laggCreated"), from: "", to: `${targetModel.lagg.laggif} (${targetModel.lagg.members.join(" + ")})` });
      }
    }

    // Rebuild <vlans>
    const referenced = new Set();
    kids(interfacesEl).forEach(n => referenced.add(text(n, "if")));
    kids(top(out, "ppps"), "ppp").forEach(p => text(p, "ports").split(",").forEach(x => referenced.add(x.trim())));
    kids(top(out, "laggs"), "lagg").forEach(l => text(l, "members").split(",").forEach(x => referenced.add(x.trim())));
    kids(top(out, "qinqs"), "qinqentry").forEach(q => referenced.add(text(q, "if")));
    const handledOld = new Set(analysis.items.map(it => it.oldDev));
    const vlansEl = top(out, "vlans");
    const oldVlanEls = kids(vlansEl, "vlan");
    const keepOld = [];
    oldVlanEls.forEach(v => {
      const vlanif = text(v, "vlanif") || (text(v, "if") + "." + text(v, "tag"));
      if (handledOld.has(vlanif) && !neededVlans.some(n => n.vlanif === vlanif)) {
        v.parentNode.removeChild(v);
        return;
      }
      if (neededVlans.some(n => n.vlanif === vlanif)) { v.parentNode.removeChild(v); return; } // re-added below
      if (!referenced.has(vlanif)) {
        v.parentNode.removeChild(v);
        changes.push({ what: t("c.vlanRemoved"), from: vlanif, to: "" });
        return;
      }
      keepOld.push(v);
    });
    if (neededVlans.length) {
      const vEl = ensureTop(out, "vlans", "interfaces");
      // internal switch VLANs first, then the rest sorted by parent/tag
      neededVlans.sort((a, b) => (b.internal ? 1 : 0) - (a.internal ? 1 : 0) || a.parent.localeCompare(b.parent) || a.tag - b.tag);
      neededVlans.forEach(v => {
        appendPretty(out, vEl, build(out, "vlan", { "if": v.parent, tag: v.tag, pcp: v.pcp || "", descr: v.descr || "", vlanif: v.vlanif }, ["descr"]), 2);
      });
    }
    const vFinal = top(out, "vlans");
    if (vFinal) pretty(out, vFinal, 1);

    // Lagg from the source that nobody uses any more (e.g. 7100 -> other box)
    const refNow = new Set();
    kids(interfacesEl).forEach(n => refNow.add(text(n, "if")));
    kids(top(out, "vlans"), "vlan").forEach(v => refNow.add(text(v, "if")));
    kids(top(out, "ppps"), "ppp").forEach(p => text(p, "ports").split(",").forEach(x => refNow.add(x.trim())));
    kids(top(out, "laggs"), "lagg").forEach(l => {
      const name = text(l, "laggif");
      if (!refNow.has(name)) {
        l.parentNode.removeChild(l);
        changes.push({ what: t("c.laggRemoved"), from: name + " (" + text(l, "members") + ")", to: "" });
      }
    });
    if (top(out, "laggs")) pretty(out, top(out, "laggs"), 1);

    // <switchif> (which switch port to watch for link state) belongs to the source hardware
    if (!sourceModel || sourceModel.id !== targetModel.id) {
      kids(interfacesEl).forEach(n => {
        const si = kid(n, "switchif");
        if (!si) return;
        changes.push({ what: t("c.switchifRemoved", { name: `${text(n, "descr") || n.nodeName} (${n.nodeName})` }), from: si.textContent.trim(), to: "" });
        const prev = si.previousSibling;
        if (prev && prev.nodeType === 3 && !prev.textContent.trim()) n.removeChild(prev);
        n.removeChild(si);
      });
    }

    // Switch config belongs to the source hardware
    const sw = top(out, "switches");
    if (sw && (!sourceModel || sourceModel.id !== targetModel.id)) {
      sw.parentNode.removeChild(sw);
      changes.push({ what: t("c.switchesRemoved"), from: t("c.sourceSwitch"), to: "" });
    }

    // Safety net: old device names that still appear anywhere
    const oldDevs = Object.keys(rename);
    const targetDevs = new Set(targetModel.ports.map(p => p.dev));
    targetModel.ports.forEach(p => { if (p.base) targetDevs.add(p.base); });
    if (targetModel.lagg) targetModel.lagg.members.forEach(m => targetDevs.add(m));
    if (oldDevs.length) {
      const walker = out.createTreeWalker ? out.createTreeWalker(out.documentElement, 1) : null;
      const seen = new Set();
      const check = el => {
        if (el.children.length) return;
        const tokens = el.textContent.split(/[\s,]+/).filter(Boolean);
        tokens.forEach(tok => {
          if (oldDevs.includes(tok) && !targetDevs.has(tok) && !Object.values(rename).includes(tok)) {
            const path = []; let e = el; while (e && e !== out.documentElement) { path.unshift(e.nodeName); e = e.parentNode; }
            const key = path.join(" > ") + ":" + tok;
            if (!seen.has(key)) { seen.add(key); warnings.push(t("m.leftover", { dev: tok, path: path.join("> <") })); }
          }
        });
      };
      if (walker) { let n = walker.nextNode(); while (n) { check(n); n = walker.nextNode(); } }
      else out.documentElement.querySelectorAll("*").forEach(check);
    }
    if (cfg.packages.length) warnings.push(packageNote(cfg));
    return { doc: out, changes, warnings };
  }

  function serialize(doc) {
    let s = new XMLSerializer().serializeToString(doc);
    if (!/^<\?xml/.test(s)) s = '<?xml version="1.0"?>\n' + s;
    return s;
  }

  // ---------- edits on the working document (Manage / Add / Purge tabs) ----------
  function updateInterface(doc, ifaceId, fields) {
    const n = kid(top(doc, "interfaces"), ifaceId);
    if (!n) throw new Error(t("m.notFound", { id: ifaceId }));
    if (fields.descr !== undefined) {
      let d = kid(n, "descr"); if (!d) { d = doc.createElement("descr"); n.appendChild(d); }
      d.textContent = ""; d.appendChild(doc.createCDATASection(fields.descr));
    }
    ["ipaddr", "subnet"].forEach(k => {
      if (fields[k] === undefined) return;
      const el = kid(n, k);
      if (fields[k]) setText(doc, n, k, fields[k]); else if (el) n.removeChild(el);
    });
    if (fields.dhcp) {
      const dhcpd = ensureTop(doc, "dhcpd");
      let d = kid(dhcpd, ifaceId);
      if (fields.dhcp.enabled) {
        if (!d) { d = doc.createElement(ifaceId); dhcpd.appendChild(d); }
        if (!kid(d, "enable")) d.insertBefore(doc.createElement("enable"), d.firstChild);
        let range = kid(d, "range"); if (!range) { range = doc.createElement("range"); d.appendChild(range); }
        setText(doc, range, "from", fields.dhcp.from || "");
        setText(doc, range, "to", fields.dhcp.to || "");
      } else if (d) {
        const en = kid(d, "enable"); if (en) d.removeChild(en); // keep the rest (static mappings etc.)
      }
    }
  }

  function addVlanInterface(doc, { descr, tag, parent, ip, mask, dhcpFrom, dhcpTo, addRule }) {
    tag = parseInt(tag, 10);
    if (!(tag >= 1 && tag <= 4094)) throw new Error(t("m.tagRange"));
    const vlanif = parent + "." + tag;
    const cfg = parseConfig(doc);
    if (cfg.vlans.some(v => v.vlanif === vlanif)) throw new Error(t("m.vlanExists", { vlan: vlanif }));
    let n = 1; const ifs = top(doc, "interfaces");
    while (kid(ifs, "opt" + n)) n++;
    const id = "opt" + n;
    appendPretty(doc, ensureTop(doc, "vlans", "interfaces"), build(doc, "vlan", { "if": parent, tag, pcp: "", descr: descr, vlanif }, ["descr"]), 2);
    const ifObj = { descr, "if": vlanif, enable: null, spoofmac: "" };
    if (ip) { ifObj.ipaddr = ip; ifObj.subnet = mask || "24"; }
    appendPretty(doc, ifs, build(doc, id, ifObj, ["descr"]), 2);
    if (dhcpFrom && dhcpTo) {
      appendPretty(doc, ensureTop(doc, "dhcpd"), build(doc, id, { enable: null, range: { from: dhcpFrom, to: dhcpTo } }), 2);
    }
    if (addRule) {
      const filter = ensureTop(doc, "filter");
      appendPretty(doc, filter, build(doc, "rule", {
        id: "", tracker: String(Math.floor(Date.now() / 1000)), type: "pass", "interface": id, ipprotocol: "inet", tag: "", tagged: "",
        max: "", "max-src-nodes": "", "max-src-conn": "", "max-src-states": "", statetimeout: "", statetype: "keep state", os: "",
        source: { network: id }, destination: { any: null }, descr: `Default allow ${descr} to any`
      }, ["descr"]), 2);
    }
    return { id, vlanif };
  }

  /**
   * List installed packages: [{name, version, descr, website, settings: [{section, values}]}] plus
   * settings sections that could not be tied to a package. Only names and counts, never values
   * (package settings can hold passwords and keys).
   */
  function listPackages(doc) {
    const ip = top(doc, "installedpackages");
    if (!ip) return { packages: [], other: [] };
    const norm = x => String(x || "").toLowerCase().replace(/^pfsense-pkg-/, "").replace(/[^a-z0-9]/g, "");
    const leafCount = el => el.children.length ? Array.from(el.children).reduce((n, c) => n + leafCount(c), 0) : 1;
    const packages = kids(ip, "package").map(p => ({
      name: text(p, "name"), version: text(p, "version"), descr: text(p, "descr"), website: text(p, "website"),
      configurationfile: text(p, "configurationfile"), settings: []
    })).filter(p => p.name);
    const other = [];
    kids(ip).filter(el => el.nodeName !== "package" && el.nodeName !== "service").forEach(el => {
      const sec = norm(el.nodeName);
      const entry = { section: el.nodeName, values: leafCount(el) };
      const owner = packages.find(p => {
        const n = norm(p.name), cf = norm((p.configurationfile || "").replace(/\.xml$/i, ""));
        return sec === n || sec === cf || (n.length > 2 && sec.startsWith(n)) || (cf.length > 2 && sec.startsWith(cf));
      });
      (owner ? owner.settings : other).push(entry);
    });
    return { packages, other };
  }

  /** Plain-text report of installed packages. labels: translated strings from the UI. */
  function packagesText(doc, meta) {
    const { packages, other } = listPackages(doc);
    const L = [];
    const line = "=".repeat(60);
    L.push(t("ui.pkgReportTitle"), line);
    if (meta.file) L.push(t("ui.pkgReportFrom", { file: meta.file }));
    if (meta.model) L.push(t("ui.pkgReportModel", { model: meta.model }));
    if (meta.version) L.push(t("ui.pkgReportVersion", { v: meta.version }));
    L.push(t("ui.pkgReportDate", { date: meta.date || new Date().toISOString().slice(0, 16).replace("T", " ") }));
    L.push(t("ui.pkgReportCount", { n: packages.length }), "");
    if (!packages.length) L.push(t("ui.pkgNone"));
    packages.forEach((p, i) => {
      L.push(`${i + 1}. ${p.name}${p.version ? "  " + p.version : ""}`);
      if (p.descr) L.push("   " + p.descr.replace(/\s+/g, " "));
      if (p.website) L.push("   " + p.website);
      if (p.settings.length) L.push("   " + t("ui.pkgColSettings") + ": " + p.settings.map(x => `${x.section} (${t("ui.pkgSettingsCount", { n: x.values })})`).join(", "));
      L.push("");
    });
    if (other.length) {
      L.push(t("ui.pkgOtherSections") + ":");
      other.forEach(x => L.push(`   - ${x.section} (${t("ui.pkgSettingsCount", { n: x.values })})`));
      L.push("");
    }
    L.push(line, t("ui.pkgReinstallHint"));
    return L.join("\n") + "\n";
  }

  function packageNote(cfg) {
    return t("m.packages", { n: cfg.packages.length, names: cfg.packages.join(", ") });
  }

  /** Remove a VLAN definition that is not assigned to any interface. */
  function removeVlan(doc, vlanif) {
    const removed = [];
    kids(top(doc, "vlans"), "vlan").forEach(v => {
      if ((text(v, "vlanif") || text(v, "if") + "." + text(v, "tag")) === vlanif) { v.parentNode.removeChild(v); removed.push(t("p.vlan", { dev: vlanif })); }
    });
    if (!removed.length) throw new Error(t("m.notFound", { id: vlanif }));
    return removed;
  }

  function purgeInterface(doc, ifaceId) {
    const removed = [];
    const ifs = top(doc, "interfaces");
    const n = kid(ifs, ifaceId);
    if (!n) throw new Error(t("m.notFound", { id: ifaceId }));
    const dev = text(n, "if");
    ifs.removeChild(n); removed.push(t("p.iface", { id: ifaceId, dev }));
    kids(top(doc, "vlans"), "vlan").forEach(v => { if ((text(v, "vlanif") || text(v, "if") + "." + text(v, "tag")) === dev) { v.parentNode.removeChild(v); removed.push(t("p.vlan", { dev })); } });
    const hasIf = (el, tag) => (text(el, tag) || "").split(",").map(s => s.trim().toLowerCase()).includes(ifaceId.toLowerCase());
    // rules: drop single-interface rules, strip the interface from floating multi-interface rules
    kids(top(doc, "filter"), "rule").forEach(r => {
      if (!hasIf(r, "interface")) return;
      const list = text(r, "interface").split(",").map(s => s.trim()).filter(s => s.toLowerCase() !== ifaceId.toLowerCase());
      if (list.length) setText(doc, r, "interface", list.join(","));
      else { r.parentNode.removeChild(r); removed.push(t("p.rule", { descr: text(r, "descr") || text(r, "tracker") })); }
    });
    // rules that use the interface's network/address as source or destination
    kids(top(doc, "filter"), "rule").forEach(r => {
      ["source", "destination"].forEach(s => { const e = kid(r, s); if (e && [text(e, "network")].some(x => x === ifaceId || x === ifaceId + "ip")) { r.parentNode && r.parentNode.removeChild(r); removed.push(t("p.ruleNet", { id: ifaceId, descr: text(r, "descr") })); } });
    });
    ["dhcpd", "dhcpdv6"].forEach(sec => { const d = kid(top(doc, sec), ifaceId); if (d) { d.parentNode.removeChild(d); removed.push(sec + " " + ifaceId); } });
    const nat = top(doc, "nat");
    if (nat) {
      kids(kid(nat, "outbound"), "rule").forEach(r => { if (hasIf(r, "interface")) { r.parentNode.removeChild(r); removed.push(t("p.outNat", { descr: text(r, "descr") })); } });
      kids(nat, "rule").forEach(r => { if (hasIf(r, "interface")) { r.parentNode.removeChild(r); removed.push(t("p.portFwd", { descr: text(r, "descr") })); } });
      kids(nat, "onetoone").forEach(r => { if (hasIf(r, "interface")) { r.parentNode.removeChild(r); removed.push(t("p.onetoone", { descr: text(r, "descr") })); } });
    }
    kids(top(doc, "gateways"), "gateway_item").forEach(g => { if (text(g, "interface") === ifaceId) { g.parentNode.removeChild(g); removed.push(t("p.gateway", { name: text(g, "name") })); } });
    // Package settings are left alone, but say so if a package still refers to the interface
    const pk = top(doc, "installedpackages");
    if (pk && Array.from(pk.querySelectorAll("*")).some(e => !e.children.length && e.textContent.split(/[\s,]+/).includes(ifaceId))) removed.push(t("p.pkgRef", { id: ifaceId }));
    return removed;
  }

  const api = { parseConfig, detectModels, analyze, suggestPortMap, defaultPlan, resolveItem, validate, applyPlan, serialize,
    updateInterface, addVlanInterface, purgeInterface, removeVlan, listPackages, packagesText, customModel, modelById, devKind, portVlanParent };
  root.NetgateMigrator = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
