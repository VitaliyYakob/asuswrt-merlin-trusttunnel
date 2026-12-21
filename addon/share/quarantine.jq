include "router";
# Independently validated old/new policies. Quarantine covers their union.
def nets: if .schema==1 then [{lan_if,sources}] else .networks end;
def restore($program;$lines): {op:"restore",program:$program,stdin:(($lines|join("\n"))+"\n")};
def hook($operation;$program;$parent;$chain): {op:$operation,program:$program,table:"filter",parent:$parent,chain:$chain};
.[0] as $old | .[1] as $new |
[$old,$new|nets[] as $n|$n.sources[]|{lan_if:$n.lan_if,source:.}]|unique as $union |
(if ($old|router_selected) or ($new|router_selected) then
    if $mode=="remove" or ($mode=="trial" and ($new|router_selected)) then output_remove("TXNO")
    else output_filters("TXNO";$peer;$bootstrap) end
 else [] end) +
if $mode=="remove" then [
    hook("detach";"iptables";"FORWARD";"TTM4_TXN"),hook("detach";"iptables";"INPUT";"TTM4_TXNI"),
    hook("detach";"ip6tables";"FORWARD";"TTM6_TXN"),hook("detach";"ip6tables";"INPUT";"TTM6_TXNI")]
else [
    restore("iptables-restore";["*filter",":TTM4_TXN - [0:0]",":TTM4_TXNI - [0:0]","-F TTM4_TXN","-F TTM4_TXNI"]+
        (if (($old.ports//[])+($new.ports//[])|length)>0 then [
          "-A TTM4_TXN -m mark --mark 0x20000000/0x20000000 -j SKIPLOG",
          "-A TTM4_TXN -m mark --mark 0x20000000/0x20000000 -j REJECT",
          "-A TTM4_TXNI -m mark --mark 0x20000000/0x20000000 -p udp --dport 53 -j REJECT",
          "-A TTM4_TXNI -m mark --mark 0x20000000/0x20000000 -p tcp --dport 53 -j REJECT"] else [] end)+
        [$union[]|"-A TTM4_TXN -i \(.lan_if) -s \(.source) -j SKIPLOG", "-A TTM4_TXN -o \(.lan_if) -d \(.source) -j SKIPLOG"]+
        (if $mode=="trial" and (($new.ports//[])|length)>0 then ["-A TTM4_TXN -m mark --mark 0x10000000/0x10000000 -j RETURN"] else [] end)+
        (if $mode=="trial" then [$new|nets[] as $n|$n.sources[]|"-A TTM4_TXN -i \($n.lan_if) -s \(.) -j RETURN"] else [] end)+
        [$union[]|"-A TTM4_TXN -i \(.lan_if) -s \(.source) -j REJECT",
          "-A TTM4_TXNI -i \(.lan_if) -s \(.source) -p udp --dport 53 -j REJECT",
          "-A TTM4_TXNI -i \(.lan_if) -s \(.source) -p tcp --dport 53 -j REJECT"]+["COMMIT"]),
    hook("jump";"iptables";"FORWARD";"TTM4_TXN"),hook("jump";"iptables";"INPUT";"TTM4_TXNI"),
    restore("ip6tables-restore";["*filter",":TTM6_TXN - [0:0]",":TTM6_TXNI - [0:0]","-F TTM6_TXN","-F TTM6_TXNI"]+
        (if (($old.ports//[])+($new.ports//[])|length)>0 then [
          "-A TTM6_TXN -m mark --mark 0x20000000/0x20000000 -j SKIPLOG",
          "-A TTM6_TXN -m mark --mark 0x20000000/0x20000000 -j REJECT",
          "-A TTM6_TXNI -m mark --mark 0x20000000/0x20000000 -p udp --dport 53 -j REJECT",
          "-A TTM6_TXNI -m mark --mark 0x20000000/0x20000000 -p tcp --dport 53 -j REJECT"] else [] end)+
        [$union|map(.lan_if)|unique[]|"-A TTM6_TXN -i \(.) -j SKIPLOG", "-A TTM6_TXN -o \(.) -j SKIPLOG", "-A TTM6_TXN -i \(.) -j REJECT",
          "-A TTM6_TXNI -i \(.) -p udp --dport 53 -j REJECT",
          "-A TTM6_TXNI -i \(.) -p tcp --dport 53 -j REJECT"]+["COMMIT"]),
    hook("jump";"ip6tables";"FORWARD";"TTM6_TXN"),hook("jump";"ip6tables";"INPUT";"TTM6_TXNI"),
    {op:"flush-flows",interfaces:($union|map(.lan_if)|unique)}]
end
