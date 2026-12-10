import os, sys
out = sys.argv[1]
def iface(name, dev, descr, ip=None, sub=None, enable=True, switchif=None):
    s = f"\t\t<{name}>\n" + ("\t\t\t<enable></enable>\n" if enable else "") + f"\t\t\t<if>{dev}</if>\n" + (f"\t\t\t<blockbogons></blockbogons>\n\t\t\t<switchif>{switchif}</switchif>\n" if switchif else "") + f"\t\t\t<descr><![CDATA[{descr}]]></descr>\n"
    if ip: s += f"\t\t\t<ipaddr>{ip}</ipaddr>\n" + (f"\t\t\t<subnet>{sub}</subnet>\n" if sub else "")
    return s + f"\t\t</{name}>\n"
def vlan(parent, tag, descr):
    return f"\t\t<vlan>\n\t\t\t<if>{parent}</if>\n\t\t\t<tag>{tag}</tag>\n\t\t\t<pcp></pcp>\n\t\t\t<descr><![CDATA[{descr}]]></descr>\n\t\t\t<vlanif>{parent}.{tag}</vlanif>\n\t\t</vlan>\n"
def dhcp(name, frm, to):
    return f"\t\t<{name}>\n\t\t\t<enable></enable>\n\t\t\t<range>\n\t\t\t\t<from>{frm}</from>\n\t\t\t\t<to>{to}</to>\n\t\t\t</range>\n\t\t\t<staticmap><mac>aa:bb:cc:dd:ee:ff</mac><ipaddr>{frm.rsplit('.',1)[0]}.5</ipaddr></staticmap>\n\t\t</{name}>\n"
def rule(iface, descr):
    return f"\t\t<rule>\n\t\t\t<type>pass</type>\n\t\t\t<interface>{iface}</interface>\n\t\t\t<ipprotocol>inet</ipprotocol>\n\t\t\t<source><network>{iface}</network></source>\n\t\t\t<destination><any></any></destination>\n\t\t\t<descr><![CDATA[{descr}]]></descr>\n\t\t</rule>\n"
PKGS = """	<installedpackages>
		<package><name>pfBlockerNG</name><version>3.2.0_8</version><configurationfile>pfblockerng.xml</configurationfile></package>
		<package><name>suricata</name><version>7.0.6</version><configurationfile>suricata.xml</configurationfile></package>
		<suricata><rule><interface>wan</interface><descr><![CDATA[WAN]]></descr></rule></suricata>
		<pfblockerng><config><inbound_interface>wan</inbound_interface><outbound_interface>lan,opt1</outbound_interface></config></pfblockerng>
	</installedpackages>
"""
def config(ifaces, vlans, dhcps, rules, extra=""):
    return f"""<?xml version="1.0"?>
<pfsense>
	<version>23.3</version>
	<system><hostname>fw</hostname><domain>home.arpa</domain></system>
	<interfaces>
{''.join(ifaces)}	</interfaces>
	<vlans>
{''.join(vlans)}	</vlans>
{extra}	<dhcpd>
{''.join(dhcps)}	</dhcpd>
	<filter>
{''.join(rules)}		<rule><type>pass</type><interface>wan,lan</interface><floating>yes</floating><descr><![CDATA[floating]]></descr></rule>
	</filter>
	<nat><outbound><mode>automatic</mode></outbound><rule><interface>wan</interface><descr><![CDATA[pf web]]></descr></rule></nat>
	<gateways><gateway_item><interface>wan</interface><name>WAN_DHCP</name></gateway_item></gateways>
</pfsense>
"""
def switches(groups, cpu_desc):
    g = "".join(f"\t\t\t\t<vlangroup>\n\t\t\t\t\t<vgroup>{i}</vgroup>\n\t\t\t\t\t<vlanid>{vid}</vlanid>\n\t\t\t\t\t<descr><![CDATA[{d}]]></descr>\n\t\t\t\t\t<members>{m}</members>\n\t\t\t\t</vlangroup>\n" for i,(vid,d,m) in enumerate(groups))
    return f"\t<switches>\n\t\t<switch>\n\t\t\t<device>/dev/etherswitch0</device>\n\t\t\t<vlanmode>DOT1Q</vlanmode>\n\t\t\t<swports></swports>\n\t\t\t<vlangroups>\n{g}\t\t\t</vlangroups>\n\t\t</switch>\n\t</switches>\n"
lanrules = lambda ids: [rule(i, f"allow {i}") for i in ids]

files = {}
# 1100: WAN/LAN/OPT on switch, VLAN 10 + 20 trunked on LAN port, VLAN 30 on OPT port, OPT assigned as DMZ, VLAN 99 unassigned
files["sg1100.xml"] = config(
  [iface("wan","mvneta0.4090","WAN","dhcp"), iface("lan","mvneta0.4091","LAN","192.168.1.1","24"),
   iface("opt1","mvneta0.4092","DMZ","172.16.0.1","24"), iface("opt2","mvneta0.10","GUEST","192.168.10.1","24"),
   iface("opt3","mvneta0.20","IOT","192.168.20.1","24"), iface("opt4","mvneta0.30","CAMS","192.168.30.1","24"),
   iface("opt5","ovpns1","VPN",None,None)],
  [vlan("mvneta0",4090,"WAN"),vlan("mvneta0",4091,"LAN"),vlan("mvneta0",4092,"OPT"),vlan("mvneta0",10,"Guest"),vlan("mvneta0",20,"IoT"),vlan("mvneta0",30,"Cams"),vlan("mvneta0",99,"Spare")],
  [dhcp("lan","192.168.1.100","192.168.1.199"),dhcp("opt2","192.168.10.100","192.168.10.199"),dhcp("opt3","192.168.20.100","192.168.20.199")],
  lanrules(["lan","opt1","opt2","opt3","opt4"]),
  switches([(1,"Default","0 1 2 3"),(4090,"WAN","0t 3"),(4091,"LAN","0t 2"),(4092,"OPT","0t 1"),(10,"Guest","0t 2t"),(20,"IoT","0t 2t"),(30,"Cams","0t 1t"),(99,"Spare","0t")],""))
# 1100 variant seen in a real config: WAN directly on mvneta0 + <switchif>, LAN on 4091 + <switchif>
files["sg1100-switchif.xml"] = config(
  [iface("wan","mvneta0","WAN","dhcp",switchif="switch0.port3"), iface("lan","mvneta0.4091","LAN","192.168.1.1","24",switchif="switch0.port2"),
   iface("opt1","mvneta0.10","GUEST","192.168.10.1","24")],
  [vlan("mvneta0",4091,"LAN"),vlan("mvneta0",10,"Guest")],
  [dhcp("lan","192.168.1.100","192.168.1.199")], lanrules(["lan","opt1"]),
  switches([(1,"Default","0 3"),(4091,"LAN","0t 2"),(10,"Guest","0t 2t")],""))
# 4200 with a second LAN and packages (forum case: 4200 -> 1100, LAN_2 removed first)
files["sg4200.xml"] = config(
  [iface("wan","igc3","WAN","dhcp"), iface("lan","igc2","LAN","192.168.1.1","24"), iface("opt1","igc1","LAN_2","192.168.2.1","24"),
   iface("opt2","igc2.10","GUEST","192.168.10.1","24")],
  [vlan("igc2",10,"Guest")],
  [dhcp("lan","192.168.1.100","192.168.1.199"),dhcp("opt1","192.168.2.100","192.168.2.199")], lanrules(["lan","opt1","opt2"]),
  PKGS)
# 2100: WAN discrete, LAN switch mvneta1, VLAN 10 on LAN, PPPoE WAN
files["sg2100.xml"] = config(
  [iface("wan","pppoe0","WAN","pppoe"), iface("lan","mvneta1","LAN","192.168.1.1","24"), iface("opt1","mvneta1.10","GUEST","192.168.10.1","24")],
  [vlan("mvneta1",10,"Guest")],
  [dhcp("lan","192.168.1.100","192.168.1.199"),dhcp("opt1","192.168.10.100","192.168.10.199")],
  lanrules(["lan","opt1"]),
  "\t<ppps>\n\t\t<ppp>\n\t\t\t<ptpid>0</ptpid>\n\t\t\t<type>pppoe</type>\n\t\t\t<if>pppoe0</if>\n\t\t\t<ports>mvneta0</ports>\n\t\t\t<username>u</username>\n\t\t</ppp>\n\t</ppps>\n")
# 3100: WAN mvneta2, LAN mvneta1 (switch), OPT1 mvneta0, VLANs on LAN and on OPT
files["sg3100.xml"] = config(
  [iface("wan","mvneta2","WAN","dhcp"), iface("lan","mvneta1","LAN","192.168.1.1","24"), iface("opt1","mvneta0","DMZ","172.16.0.1","24"),
   iface("opt2","mvneta1.10","GUEST","192.168.10.1","24"), iface("opt3","mvneta0.50","LAB","192.168.50.1","24")],
  [vlan("mvneta1",10,"Guest"), vlan("mvneta0",50,"Lab")],
  [dhcp("lan","192.168.1.100","192.168.1.199")], lanrules(["lan","opt1","opt2","opt3"]))
# 6100: WAN ix3, LAN igc0, OPT igc1, VLANs on igc0, WAN2 on ix2, PPPoE over VLAN on ix3 (fiber VLAN 7) as wan
files["sg6100.xml"] = config(
  [iface("wan","pppoe0","WAN","pppoe"), iface("lan","igc0","LAN","192.168.1.1","24"), iface("opt1","igc1","SERVERS","10.0.0.1","24"),
   iface("opt2","igc0.10","GUEST","192.168.10.1","24"), iface("opt3","igc0.20","IOT","192.168.20.1","24"), iface("opt4","ix2","WAN2","dhcp")],
  [vlan("ix3",7,"ISP VLAN"), vlan("igc0",10,"Guest"), vlan("igc0",20,"IoT")],
  [dhcp("lan","192.168.1.100","192.168.1.199")], lanrules(["lan","opt1","opt2","opt3"]),
  "\t<ppps>\n\t\t<ppp>\n\t\t\t<ptpid>0</ptpid>\n\t\t\t<type>pppoe</type>\n\t\t\t<if>pppoe0</if>\n\t\t\t<ports>ix3.7</ports>\n\t\t</ppp>\n\t</ppps>\n")
# 7100: WAN lagg0.4090, LAN lagg0.4091, VLAN 10 on switch, SFP ix0 as OPT1, lagg + switches
files["sg7100.xml"] = config(
  [iface("wan","lagg0.4090","WAN","dhcp"), iface("lan","lagg0.4091","LAN","192.168.1.1","24"), iface("opt1","ix0","SAN","10.10.0.1","24"),
   iface("opt2","lagg0.10","GUEST","192.168.10.1","24")],
  [vlan("lagg0",4090,"WAN"),vlan("lagg0",4091,"LAN"),vlan("lagg0",10,"Guest")],
  [dhcp("lan","192.168.1.100","192.168.1.199")], lanrules(["lan","opt1","opt2"]),
  "\t<laggs>\n\t\t<lagg>\n\t\t\t<members>ix2,ix3</members>\n\t\t\t<descr><![CDATA[switch]]></descr>\n\t\t\t<laggif>lagg0</laggif>\n\t\t\t<proto>loadbalance</proto>\n\t\t</lagg>\n\t</laggs>\n"
  + switches([(1,"Default",""),(4090,"WAN","9t 10t 1"),(4091,"LAN","9t 10t 2 3 4 5 6 7 8"),(10,"Guest","9t 10t 5t")],""))
for n,c in files.items():
    open(os.path.join(out,n),"w").write(c)
print("ok", list(files))
