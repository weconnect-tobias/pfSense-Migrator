/*
 * Netgate hardware database for the pfSense config migrator.
 *
 * Every model lists the interfaces the operating system can assign ("ports").
 *   dev        Interface name as it appears in config.xml (<interfaces><x><if>).
 *   label      Text printed on the box / used by Netgate in the docs.
 *   role       Default role in Netgate's factory config: wan | lan | opt.
 *   base, tag  Only for ports that live behind an internal switch and are reached
 *              through a VLAN on the switch uplink (1100, 7100). dev = base + "." + tag.
 *              Tagged user VLANs on such a port are created on "base" (e.g. mvneta0.10)
 *              and the switch decides which front port they leave on.
 *   swports    Front ports on the internal switch (switch0.portN in <switchif>) that belong to this port.
 *   lagg       The 7100 reaches its switch through lagg0 (ix2 + ix3); the migrator creates
 *              it when it is needed.
 *   switch     The model has an integrated switch: "dot1q" = ports separated by internal
 *              VLANs, "portvlan" = all switch ports act as one interface.
 *   category, infoKey  Translation keys (see lang/*.js).
 *   verified   true = checked against docs.netgate.com ("Input and Output Ports"), Dec 2026.
 */
const remoteDevices = [
  {
    name: "Netgate 1100", id: "sg1100", category: "cat.desktopSwitch", verified: true,
    switch: { mode: "dot1q", uplink: "mvneta0" },
    ports: [
      { dev: "mvneta0.4090", base: "mvneta0", tag: 4090, label: "WAN", role: "wan", swports: [3] },
      { dev: "mvneta0.4091", base: "mvneta0", tag: 4091, label: "LAN", role: "lan", swports: [2] },
      { dev: "mvneta0.4092", base: "mvneta0", tag: 4092, label: "OPT", role: "opt", swports: [1] }
    ],
    infoKey: "info.sg1100"
  },
  {
    name: "Netgate 2100", id: "sg2100", category: "cat.desktopSwitch", verified: true,
    switch: { mode: "portvlan", uplink: "mvneta1" },
    ports: [
      { dev: "mvneta0", label: "WAN (RJ-45/SFP combo)", role: "wan" },
      { dev: "mvneta1", label: "LAN1-4 (switch)", role: "lan" }
    ],
    infoKey: "info.sg2100"
  },
  {
    name: "Netgate 3100", id: "sg3100", category: "cat.desktopSwitch", verified: true,
    switch: { mode: "portvlan", uplink: "mvneta1" },
    ports: [
      { dev: "mvneta2", label: "WAN", role: "wan" },
      { dev: "mvneta1", label: "LAN1-4 (switch)", role: "lan" },
      { dev: "mvneta0", label: "OPT1", role: "opt" }
    ],
    infoKey: "info.sg3100"
  },
  {
    name: "Netgate 4100 / MAX", id: "sg4100", category: "cat.desktop", verified: true,
    ports: [
      { dev: "ix3", label: "WAN1 (RJ-45/SFP)", role: "wan" },
      { dev: "ix2", label: "WAN2 (RJ-45/SFP)", role: "opt" },
      { dev: "igc0", label: "LAN1", role: "lan" },
      { dev: "igc1", label: "LAN2", role: "opt" },
      { dev: "igc2", label: "LAN3", role: "opt" },
      { dev: "igc3", label: "LAN4", role: "opt" }
    ],
    infoKey: "info.discrete"
  },
  {
    name: "Netgate 4200 / MAX", id: "sg4200", category: "cat.desktop", verified: true,
    ports: [
      { dev: "igc3", label: "Port 1 (WAN)", role: "wan" },
      { dev: "igc2", label: "Port 2 (LAN)", role: "lan" },
      { dev: "igc1", label: "Port 3", role: "opt" },
      { dev: "igc0", label: "Port 4", role: "opt" }
    ],
    infoKey: "info.discrete"
  },
  {
    name: "Netgate 5100", id: "sg5100", category: "cat.desktopLegacy", verified: true,
    ports: [
      { dev: "igb0", label: "WAN", role: "wan" },
      { dev: "igb1", label: "LAN", role: "lan" },
      { dev: "ix0", label: "OPT1", role: "opt" },
      { dev: "ix1", label: "OPT2", role: "opt" },
      { dev: "ix2", label: "OPT3", role: "opt" },
      { dev: "ix3", label: "OPT4", role: "opt" }
    ],
    infoKey: "info.discrete"
  },
  {
    name: "Netgate 6100 / MAX", id: "sg6100", category: "cat.desktop", verified: true,
    ports: [
      { dev: "ix3", label: "WAN1 (RJ-45/SFP)", role: "wan" },
      { dev: "ix2", label: "WAN2 (RJ-45/SFP)", role: "opt" },
      { dev: "ix0", label: "WAN3 (SFP+ 10G)", role: "opt" },
      { dev: "ix1", label: "WAN4 (SFP+ 10G)", role: "opt" },
      { dev: "igc0", label: "LAN1", role: "lan" },
      { dev: "igc1", label: "LAN2", role: "opt" },
      { dev: "igc2", label: "LAN3", role: "opt" },
      { dev: "igc3", label: "LAN4", role: "opt" }
    ],
    infoKey: "info.discrete"
  },
  {
    name: "Netgate 7100 (desktop / 1U)", id: "sg7100", category: "cat.rackSwitch", verified: true,
    switch: { mode: "dot1q", uplink: "lagg0" },
    lagg: { laggif: "lagg0", members: ["ix2", "ix3"], proto: "loadbalance" },
    ports: [
      { dev: "lagg0.4090", base: "lagg0", tag: 4090, label: "ETH1 (switch, WAN)", role: "wan", swports: [1] },
      { dev: "lagg0.4091", base: "lagg0", tag: 4091, label: "ETH2-8 (switch, LAN)", role: "lan", swports: [2, 3, 4, 5, 6, 7, 8] },
      { dev: "ix0", label: "SFP+ 1 (10G)", role: "opt" },
      { dev: "ix1", label: "SFP+ 2 (10G)", role: "opt" }
    ],
    infoKey: "info.sg7100"
  },
  {
    name: "Netgate 8200 / MAX", id: "sg8200", category: "cat.rack", verified: true,
    ports: [
      { dev: "ix3", label: "WAN1 (RJ-45/SFP)", role: "wan" },
      { dev: "ix2", label: "WAN2 (RJ-45/SFP)", role: "opt" },
      { dev: "ix0", label: "WAN3 (SFP+ 10G)", role: "opt" },
      { dev: "ix1", label: "WAN4 (SFP+ 10G)", role: "opt" },
      { dev: "igc0", label: "LAN1", role: "lan" },
      { dev: "igc1", label: "LAN2", role: "opt" },
      { dev: "igc2", label: "LAN3", role: "opt" },
      { dev: "igc3", label: "LAN4", role: "opt" }
    ],
    infoKey: "info.discrete"
  },
  {
    name: "Netgate 8300 / MAX", id: "sg8300", category: "cat.rack", verified: true,
    ports: [
      { dev: "igc0", label: "P10 WAN", role: "wan" },
      { dev: "igc1", label: "P9 LAN", role: "lan" },
      { dev: "igc2", label: "P8", role: "opt" },
      { dev: "ice0", label: "P0 (SFP+)", role: "opt" },
      { dev: "ice1", label: "P1 (SFP+)", role: "opt" },
      { dev: "ice2", label: "P2 (SFP+)", role: "opt" },
      { dev: "ice3", label: "P3 (SFP+)", role: "opt" },
      { dev: "ice4", label: "P4 (SFP)", role: "opt" },
      { dev: "ice5", label: "P5 (SFP)", role: "opt" },
      { dev: "ice6", label: "P6 (SFP)", role: "opt" },
      { dev: "ice7", label: "P7 (SFP)", role: "opt" }
    ],
    infoKey: "info.sg8300"
  },
  {
    name: "Netgate XG-1537", id: "sg1537", category: "cat.rackLegacy", verified: true,
    ports: [
      { dev: "igb0", label: "WAN", role: "wan" },
      { dev: "igb1", label: "LAN", role: "lan" },
      { dev: "ix0", label: "OPT1 (SFP+)", role: "opt" },
      { dev: "ix1", label: "OPT2 (SFP+)", role: "opt" }
    ],
    infoKey: "info.discrete"
  },
  {
    name: "Netgate XG-1541", id: "sg1541", category: "cat.rackLegacy", verified: true,
    ports: [
      { dev: "ix0", label: "WAN (10G)", role: "wan" },
      { dev: "ix1", label: "LAN (10G)", role: "lan" },
      { dev: "igb0", label: "OPT1", role: "opt" },
      { dev: "igb1", label: "OPT2", role: "opt" }
    ],
    infoKey: "info.discrete"
  },
  {
    name: "Netgate SG-1000", id: "sg1000", category: "cat.unverified", verified: false,
    ports: [
      { dev: "cpsw0", label: "WAN", role: "wan" },
      { dev: "cpsw1", label: "LAN", role: "lan" }
    ],
    infoKey: "info.unverified"
  },
  {
    name: "Netgate SG-2220", id: "sg2220", category: "cat.unverified", verified: false,
    ports: [
      { dev: "igb0", label: "WAN", role: "wan" },
      { dev: "igb1", label: "LAN", role: "lan" }
    ],
    infoKey: "info.unverified"
  },
  {
    name: "Netgate SG-2440", id: "sg2440", category: "cat.unverified", verified: false,
    ports: [
      { dev: "igb0", label: "WAN", role: "wan" },
      { dev: "igb1", label: "LAN", role: "lan" },
      { dev: "igb2", label: "OPT1", role: "opt" },
      { dev: "igb3", label: "OPT2", role: "opt" }
    ],
    infoKey: "info.unverified"
  },
  {
    name: "Netgate SG-4860", id: "sg4860", category: "cat.unverified", verified: false,
    ports: [
      { dev: "igb0", label: "WAN", role: "wan" },
      { dev: "igb1", label: "LAN", role: "lan" },
      { dev: "igb2", label: "OPT1", role: "opt" },
      { dev: "igb3", label: "OPT2", role: "opt" },
      { dev: "igb4", label: "OPT3", role: "opt" },
      { dev: "igb5", label: "OPT4", role: "opt" }
    ],
    infoKey: "info.unverified"
  },
  {
    name: "Netgate SG-8860", id: "sg8860", category: "cat.unverified", verified: false,
    ports: [
      { dev: "igb0", label: "WAN", role: "wan" },
      { dev: "igb1", label: "LAN", role: "lan" },
      { dev: "igb2", label: "OPT1", role: "opt" },
      { dev: "igb3", label: "OPT2", role: "opt" },
      { dev: "igb4", label: "OPT3", role: "opt" },
      { dev: "igb5", label: "OPT4", role: "opt" }
    ],
    infoKey: "info.unverified"
  }
];

if (typeof module !== "undefined" && module.exports) module.exports = { remoteDevices };
