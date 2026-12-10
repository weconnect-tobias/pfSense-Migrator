# pfSense Migrator

**Flytta en pfSense®-konfiguration från en Netgate®-hårdvarumodell till en annan, utan att handredigera XML.**

> pfSense → pfSense, gammal box → ny box. Det här är **inte** en konverterare från pfSense till OPNsense.

Du har köpt en ny brandvägg. Din gamla `config.xml` är full av interfacenamn som bara finns på den gamla boxen: `mvneta0.4091` på en 1100, `lagg0.4090` på en 7100, `ix3` på en 6100. Återställer du den rakt av startar den nya boxen utan fungerande WAN eller LAN.

pfSense Migrator läser din backup, visar alla interface och VLAN, låter dig välja var vart och ett ska hamna på den nya hårdvaran och skriver en ny `config.xml` som du kan återställa direkt.

Det är en enda statisk webbsida. **Din konfiguration lämnar aldrig webbläsaren.**

🇬🇧 [Read in English](README.md)

![Skärmdump: en Netgate 1100-config flyttas till en Netgate 6100](docs/screenshot.png)

---

## Funktioner

- **Från vilken Netgate-modell som helst till vilken som helst.** Det gäller även switch-modellerna (1100, 2100, 3100, 7100). Egen hårdvara, som VM:ar eller egna byggen, går också att välja via en vanlig portlista.
- **Källmodellen känns igen automatiskt** från interfacenamn, switch-konfiguration och `<switchif>`.
- **Mappning per logiskt interface.** WAN, LAN, OPTx och ej tilldelade VLAN får var sin målport. Brandväggsregler, DHCP, NAT, gateways, VPN och så vidare följer med automatiskt, eftersom pfSense refererar till dem med det logiska namnet (`wan`, `lan`, `opt1`).
- **Delar upp switch-boxar ordentligt.** På en 1100 är WAN, LAN och OPT switch-VLAN på samma nätverkskort. De blir riktiga portar på målet, och dina egna VLAN följer med den port de var trunkade på.
- **Kan göra om en port till VLAN** när målet har färre portar än källan, med valfri tagg.
- **Skriver bara om det som pekar på hårdvara.** Det gäller `<interfaces>`, `<vlans>` (i rätt `if`/`tag`/`vlanif`-format), PPPoE-portar (även PPPoE över VLAN) och `lagg0` för 7100. `<switches>` och `<switchif>`, som hör till den gamla hårdvaran, tas bort.
- **Validering före nedladdning.** Verktyget hittar två otaggade interface på samma port, dubbla taggar och taggar som krockar med målswitchens interna VLAN. Efter omskrivningen söker det också igenom hela filen efter gamla portnamn som finns kvar.
- **Förhandsgranskning** av varje ändring och av nya `<interfaces>` och `<vlans>` innan nedladdning.
- **Ta bort det du inte behöver direkt i mappningen.** ✕ på varje rad tar bort interfacet tillsammans med dess brandväggsregler, DHCP, NAT och gateways. Det är praktiskt när målet har färre portar, till exempel när ett andra LAN ska bort på vägen till en 1100.
- **Paket lämnas orörda.** `<installedpackages>` och alla paketinställningar följer med som de är. Du får en varning som listar dem, och en notis om ett borttaget interface fortfarande används av ett paket.
- **Exportera paketlistan.** Fliken Paket listar alla installerade paket med version och vilka inställningssektioner de har. Ladda ner listan som `.txt` (döpt efter din fil, t.ex. `backup122-packages.txt`) eller skriv ut / spara som PDF från webbläsaren. Bara namn, versioner och antal inställningar exporteras, aldrig själva värdena, så listan är säker att dela.
- **Extraverktyg:** ändra namn, IP och DHCP-intervall, eller lägg till VLAN med interface, DHCP-pool och tillåt-regel.
- **12 språk**, valt efter webbläsarens språk.
- **Utfilen får samma namn som infilen:** `backup122.xml` blir `backup122-migrated.xml`.

## Hårdvarustöd

Se tabellen i [README.md](README.md#supported-hardware). Modellerna finns i [`database.js`](database.js).

## Användning

1. I pfSense, gå till **Diagnostics > Backup & Restore** och ladda ner konfigurationen **utan kryptering**.
2. Öppna verktyget (GitHub Pages eller `index.html` lokalt) och dra in `config.xml`.
3. Kontrollera den identifierade **källmodellen** och välj **målmodell**.
4. Justera vart varje interface ska under **Portmappning**. Använd *Typ = VLAN* för att lägga ett interface på en delad port.
5. Rätta det som står i rött, läs varningarna och klicka **Förhandsgranska ändringar**.
6. **Ladda ner** filen som slutar på `-migrated.xml`.
7. Återställ den på den nya boxen. Ha en konsolkabel inkopplad första gången.

### Kontrollera efter återställning

- **Målet är 1100 eller 7100:** verktyget skapar de interna VLAN:en (4090/4091/…) men ingen switch-konfiguration. Gå till **Interfaces > Switches** och lägg till VLAN-grupper för dina egna VLAN, med CPU-porten taggad.
- **Målet är 2100 eller 3100:** VLAN på LAN-switchen går ut taggade på alla fyra LAN-portar (Port VLAN-läge). Byt till 802.1q-läge om du behöver VLAN per port.
- **Paket:** efter en återställning installerar pfSense om paketen i bakgrunden, vilket kan ta flera minuter. Om ett paket inte kommer tillbaka eller inte startar, installera om eller ladda om det under **System > Package Manager**. Kontrollera också paketinställningar som pekar på interface (till exempel Suricata eller pfBlockerNG) om du har tagit bort eller bytt något.

## Köra verktyget

**GitHub Pages:** Settings > Pages > *Deploy from a branch* > `main` och `/ (root)`. Sidan hamnar på `https://weconnect-tobias.github.io/pfsense-migrator/`.

**Lokalt:** öppna `index.html` i en webbläsare. Ingen server, inget byggsteg och ingen internetanslutning behövs.

## Integritet och säkerhet

- Allt körs i webbläsaren. Sidan gör **inga nätverksanrop** och har ingen statistik, inga cookies och inga externa typsnitt. Det enda som sparas är språkvalet, i `localStorage`.
- En `config.xml` innehåller hemligheter: lösenordshashar, VPN-nycklar, certifikat och PPPoE-inloggningar. Verktyget laddar aldrig upp dem, men **dela inte din config eller den migrerade filen öppet**.
- Spara alltid originalbackupen. Verktyget skriver en ny fil och ändrar aldrig originalet.

## Begränsningar

- Krypterade backuper stöds inte.
- QinQ, trådlöst, bridge-medlemmar och multilink-PPP utöver första länken flyttas inte automatiskt. De visas i gränssnittet.
- Ingen switch-konfiguration skapas för switch-baserade mål.
- Tilläggskort kan ändra interfacenamn (till exempel `ice` på 8300).
- Testa alltid innan den nya boxen sätts i drift.

## Bidra

Rättelser av modeller, nya språk och sanerade testconfigs är välkomna. Se [Contributing](README.md#contributing).

## Ansvarsfriskrivning

Detta är ett fristående community-projekt och är **inte knutet till, godkänt av eller supportat av Netgate**. pfSense® och Netgate® är registrerade varumärken som tillhör Rubicon Communications, LLC (Netgate).

Programvaran tillhandahålls i befintligt skick, utan garantier. Du ansvarar själv för att kontrollera en migrerad konfiguration innan du använder den. Se [LICENSE](LICENSE).
