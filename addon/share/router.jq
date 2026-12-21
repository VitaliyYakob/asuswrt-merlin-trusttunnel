# Only locally generated traffic reaches OUTPUT. Leave replies, LAN management,
# DHCP, multicast and the pinned VPN transport to the firmware.
def router_selected: .include_router==true or .router_only==true;
def boot_services($bootstrap):
  if $bootstrap==null then [] else
    ([$bootstrap.dns[] as $server | ["udp","tcp"][] |
       "-o \($bootstrap.wan) -d \($server)/32 -p \(.) --dport 53"] +
     if $bootstrap.ntp then ["-o \($bootstrap.wan) -p udp --dport 123"] else [] end)
  end;
def local4($peer;$bootstrap):
  ["-o lo","-o br+","-m conntrack --ctdir REPLY","-p udp --sport 68 --dport 67",
   "-d 224.0.0.0/4","-d 255.255.255.255/32"] +
  (if $peer==null then [] else ["-d \($peer.ip)/32 -p \($peer.proto) --dport \($peer.port)"] end) +
  boot_services($bootstrap);
def local6: ["-o lo","-o br+","-d fe80::/10","-d ff00::/8","-m conntrack --ctdir REPLY"];
def output_chain($table;$chain;$exceptions;$target):
  (["*\($table)",":\($chain) - [0:0]","-F \($chain)"] +
    [$exceptions[]|"-A \($chain) \(.) -j RETURN"] +
    ["-A \($chain) -j \($target)","COMMIT",""]) | join("\n");
def output_hook($op;$program;$table;$chain):
  {op:$op,program:$program,table:$table,parent:"OUTPUT",chain:$chain};
def router_mark: "0x08000000/0x08000000";
def output_filters($suffix;$peer;$bootstrap):
  # Linux 4.1 keeps the original out device for the entire LOCAL_OUT hook,
  # including filter OUTPUT after MARK reroutes the packet. Only the active
  # policy may pass the mark. Transaction quarantine never trusts a mark.
  (if $suffix=="OUT" then "-m mark --mark "+router_mark else "-o tt0" end) as $allow |
  [{op:"restore",program:"ip6tables-restore",stdin:output_chain("filter";"TTM6_"+$suffix;local6;"REJECT")},
   output_hook("jump";"ip6tables";"filter";"TTM6_"+$suffix),
   {op:"restore",program:"iptables-restore",stdin:output_chain("filter";"TTM4_"+$suffix;local4($peer;$bootstrap)+[$allow];"REJECT")},
   output_hook("jump";"iptables";"filter";"TTM4_"+$suffix)];
def output_remove($suffix):
  [output_hook("detach";"iptables";"filter";"TTM4_"+$suffix),
   output_hook("detach";"ip6tables";"filter";"TTM6_"+$suffix)];
def router_guard($peer;$bootstrap):
  # POSTROUTING sees the final device. Use mangle (every packet), not nat
  # (first packet of each flow). Install before allowing marks and remove last.
  # Merlin can set this mark on forwarded replies too. The router owns only
  # locally sourced requests. Keep replies and all forwarded traffic untouched.
  [{op:"restore",program:"iptables-restore",stdin:"*mangle\n:TTM4_RPOST - [0:0]\n-F TTM4_RPOST\n-A TTM4_RPOST -m mark --mark \(router_mark) -m conntrack --ctdir REPLY -j RETURN\n-A TTM4_RPOST -m mark --mark \(router_mark) -m addrtype --src-type LOCAL ! -o tt0 -j DROP\nCOMMIT\n"},
   {op:"jump",program:"iptables",table:"mangle",parent:"POSTROUTING",chain:"TTM4_RPOST"}] +
  output_filters("OUT";$peer;$bootstrap) + [
    {op:"command",argv:["ip","-4","route","replace","prohibit","default","table","871","metric","32760"]},
    {op:"restore",program:"iptables-restore",stdin:"*nat\n:TTM4_RNAT - [0:0]\n-F TTM4_RNAT\n-A TTM4_RNAT -o tt0 -m mark --mark \(router_mark) -m addrtype --src-type LOCAL -j MASQUERADE\nCOMMIT\n"},
    {op:"jump",program:"iptables",table:"nat",parent:"POSTROUTING",chain:"TTM4_RNAT"},
    {op:"router-rule",action:"add"},
    {op:"restore",program:"iptables-restore",stdin:output_chain("mangle";"TTM4_RMARK";local4($peer;$bootstrap);"MARK --set-xmark "+router_mark)},
    output_hook("jump";"iptables";"mangle";"TTM4_RMARK")];
def router_disarm:
  [output_hook("detach";"iptables";"mangle";"TTM4_RMARK"),
   {op:"router-rule",action:"del"},
   {op:"detach",program:"iptables",table:"nat",parent:"POSTROUTING",chain:"TTM4_RNAT"},
   {op:"remove",argv:["ip","-4","route","del","default","dev","tt0","table","871","metric","10"]},
   {op:"remove",argv:["ip","-4","route","del","prohibit","default","table","871","metric","32760"]}] + output_remove("OUT") +
   [{op:"detach",program:"iptables",table:"mangle",parent:"POSTROUTING",chain:"TTM4_RPOST"}];
