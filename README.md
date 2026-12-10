# pfSense Migrator

**Move a pfSense® configuration from one Netgate® hardware model to another, without hand-editing XML.**

> pfSense → pfSense, old box → new box. This is **not** a pfSense → OPNsense converter.

You bought a new firewall. Your old `config.xml` is full of interface names that only exist on the old box: `mvneta0.4091` on a 1100, `lagg0.4090` on a 7100, `ix3` on a 6100. Restore it as-is and the new box comes up with no working WAN or LAN.

pfSense Migrator reads your backup, shows every interface and VLAN, lets you choose where each one should land on the new hardware, and writes a new `config.xml` that you can restore directly.

It is a single static web page. **Your configuration never leaves your browser.**

🇸🇪 [Läs på svenska](README.sv.md)

![Screenshot: migrating a Netgate 1100 config to a Netgate 6100](docs/screenshot.png)

---

## Features

- **Any Netgate model to any other.** Includes the switch-based models (1100, 2100, 3100, 7100), and custom hardware such as VMs or whitebox builds via a plain port list.
- **Detects the source model automatically** from the interface names, the switch configuration and `<switchif>`.
- **Maps per logical interface.** WAN, LAN, OPTx and unassigned VLANs each get a target port. Firewall rules, DHCP, NAT, gateways, VPNs and so on follow automatically, because pfSense refers to them by logical name (`wan`, `lan`, `opt1`).
- **Splits switch-based boxes properly.** On a 1100, WAN, LAN and OPT are switch VLANs on the same NIC. They become real ports on the target, and your own VLANs move with the port they were trunked on.
- **Can turn a port into a VLAN** when the target has fewer ports than the source, with any tag you choose.
- **Rewrites what actually references hardware.** That means `<interfaces>`, `<vlans>` (in the correct `if`/`tag`/`vlanif` format), PPPoE ports (including PPPoE over a VLAN) and `lagg0` for the 7100. It removes `<switches>` and `<switchif>`, which belong to the old hardware.
- **Validation before download.** It catches two untagged interfaces on one port, duplicate tags, and tags that collide with the target switch's internal VLANs. After rewriting, it also scans the whole file for any old device name that is left.
- **Preview of every change** and of the resulting `<interfaces>` and `<vlans>` before you download.
- **Remove what you don't need right in the mapping.** The ✕ on each row removes an interface together with its firewall rules, DHCP, NAT and gateways. That is handy when the target has fewer ports, for example when you drop a second LAN on the way to a 1100.
- **Packages are left untouched.** `<installedpackages>` and all package settings pass through as-is. You get a warning listing them, plus a note if a removed interface is still referenced by a package.
- **Export the package list.** The Packages tab lists every installed package with its version and which settings sections it has. Download it as a `.txt` file (named after your file, e.g. `backup122-packages.txt`) or print it / save it as PDF from the browser. Only names, versions and the number of settings are exported, never the setting values, so the list is safe to share.
- **Extra tools:** edit interface name, IP and DHCP range, or add a VLAN with interface, DHCP pool and allow rule.
- **12 languages**, picked from the browser language: English, Svenska, Norsk, Dansk, Suomi, Deutsch, Français, Español, Italiano, Nederlands, Polski, Português.
- **The output file is named after the input:** `backup122.xml` becomes `backup122-migrated.xml`.

## Supported hardware

Port names were checked against the "Input and Output Ports" pages in Netgate's documentation (December 2026).

| Model | Interfaces | Notes | Verified |
|---|---|---|:-:|
| Netgate 1100 | `mvneta0.4090` WAN, `.4091` LAN, `.4092` OPT | Internal switch (802.1q) | ✅ |
| Netgate 2100 | `mvneta0` WAN, `mvneta1` LAN1-4 | LAN switch (Port VLAN) | ✅ |
| Netgate 3100 | `mvneta2` WAN, `mvneta1` LAN1-4, `mvneta0` OPT1 | LAN switch | ✅ |
| Netgate 4100 / MAX | `ix3` WAN1, `ix2` WAN2, `igc0-3` LAN1-4 | | ✅ |
| Netgate 4200 / MAX | `igc3` port 1 WAN, `igc2` port 2 LAN, `igc1`, `igc0` | | ✅ |
| Netgate 5100 | `igb0` WAN, `igb1` LAN, `ix0-3` OPT1-4 | | ✅ |
| Netgate 6100 / MAX | `ix3` WAN1, `ix2` WAN2, `ix0/ix1` SFP+, `igc0-3` LAN1-4 | | ✅ |
| Netgate 7100 (desktop / 1U) | `lagg0.4090` WAN, `lagg0.4091` LAN, `ix0/ix1` SFP+ | Switch via `lagg0` (ix2+ix3) | ✅ |
| Netgate 8200 / MAX | Same layout as the 6100 | | ✅ |
| Netgate 8300 / MAX | `igc0` WAN, `igc1` LAN, `igc2`, `ice0-7` | | ✅ |
| Netgate XG-1537 | `igb0` WAN, `igb1` LAN, `ix0/ix1` | Without add-on card | ✅ |
| Netgate XG-1541 | `ix0` WAN, `ix1` LAN, `igb0/igb1` | Without add-on card | ✅ |
| SG-1000, SG-2220, SG-2440, SG-4860, SG-8860 | `cpsw*` / `igb*` | | ⚠️ |
| Anything else | Your own port list | VMs, whitebox, other appliances | — |

⚠️ = taken from older sources and not verified. Corrections are very welcome. The models live in [`database.js`](database.js).

## Usage

1. In pfSense, go to **Diagnostics > Backup & Restore** and download the configuration **without encryption**.
2. Open the tool (on GitHub Pages, or `index.html` locally) and drop in the `config.xml`.
3. Check the detected **source model** and pick the **target model**.
4. Under **Port mapping**, adjust where each interface goes. Use *Type = VLAN* to put an interface on a shared port.
5. Fix anything listed in red, read the warnings, and click **Preview changes**.
6. **Download** the `-migrated.xml` file.
7. Restore it on the new box. Keep a console cable connected the first time.

### Things to check after restoring

- **Target is a 1100 or 7100:** the tool creates the internal VLANs (4090/4091/…) but not a switch configuration. Go to **Interfaces > Switches** and add VLAN groups for your own VLANs, with the CPU port tagged.
- **Target is a 2100 or 3100:** VLANs on the LAN switch leave tagged on all four LAN ports (Port VLAN mode). Switch to 802.1q mode if you need per-port VLANs.
- **Packages:** after a restore, pfSense reinstalls packages in the background, which can take several minutes. If a package does not come back or does not start, reinstall or reload it under **System > Package Manager**. Also check package settings that refer to interfaces (for example Suricata or pfBlockerNG) if you removed or renamed any.
- Anything the tool lists under *Not affected* or *Check after migration*.

## Running it

**GitHub Pages (recommended for sharing)**

1. Fork or push this repository.
2. Go to **Settings > Pages > Build and deployment**, choose *Deploy from a branch*, then `main` and `/ (root)`.
3. Open `https://weconnect-tobias.github.io/pfsense-migrator/`.

**Locally:** download the repository and open `index.html` in a browser. No server, build step or internet connection is needed.

## Privacy and security

- Everything runs client-side in JavaScript. The page makes **no network requests** and has no analytics, cookies or external fonts. The only thing it stores is your language choice, in `localStorage`.
- A `config.xml` contains secrets: password hashes, VPN keys, certificates and PPPoE credentials. This tool never uploads them, but **do not share your config or the migrated file publicly**. Remove secrets before attaching a config to a bug report.
- Always keep the original backup. The tool writes a new file and never changes the original.

## Limitations

- Encrypted backups are not supported. Export without encryption.
- QinQ, wireless, bridge members and multilink PPP beyond the first link are not moved automatically. They are listed in the UI.
- No switch configuration is generated for switch-based targets (see above).
- Interface names are only as good as [`database.js`](database.js). Add-on cards can shift names (for example `ice` on the 8300).
- This is a helper, not a guarantee. Test before you put the new box into production.

## Development

Plain HTML and JavaScript with no build step.

| File | Purpose |
|---|---|
| `index.html` | UI |
| `migrator.js` | Parsing, model detection, mapping, validation and XML rewriting (no UI code) |
| `database.js` | Hardware models |
| `i18n.js`, `lang/*.js` | Translations, one file per language |
| `testconfigs/` | Synthetic configs for 1100 (two variants), 2100, 3100, 4200 (with packages), 6100 and 7100 |
| `test/` | Playwright tests and the test config generator |

```sh
npm install
npx playwright install chromium
npm test
```

`npm test` migrates every test config to every model (126 combinations). It checks that each interface ends up on a port that exists on the target, that every VLAN is defined correctly, that `lagg0` and the switch configuration are handled correctly, that no interfaces or rules are lost, and that `<installedpackages>` is byte-for-byte unchanged. It also opens the page with 15 browser locales to check language detection, and checks the Packages tab, the TXT export and the print view.

## Contributing

- **Hardware:** correct or add a model in `database.js` and link the Netgate documentation page you used. A sanitized config from a real box is the best possible test case.
- **Translations:** copy `lang/en.js` to `lang/<code>.js`, translate the values (keep every `{placeholder}`), and add a `<script src="lang/<code>.js">` line to `index.html`. Native speakers are welcome to review the existing translations.
- **Bugs:** open an issue with the source and target models and a **sanitized** excerpt of `<interfaces>`, `<vlans>` and `<switches>`.

## Disclaimer

This is an independent community project. It is **not affiliated with, endorsed by or supported by Netgate**. pfSense® and Netgate® are registered trademarks of Rubicon Communications, LLC (Netgate). All other trademarks belong to their respective owners.

The software is provided "as is", without warranty of any kind. You are responsible for verifying a migrated configuration before using it. See [LICENSE](LICENSE).
