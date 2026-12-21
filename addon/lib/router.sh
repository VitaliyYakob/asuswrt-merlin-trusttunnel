#!/bin/sh
tt_router_selected() { [ -f "$1" ] && jq -e '.include_router==true or .router_only==true' "$1" >/dev/null 2>&1; }

# A boot can start with an invalid wall clock and no cached transport address.
# Merlin's WAN resolver file is separate from the loopback resolver in /etc.
tt_router_wan_resolvers() {
    [ -z "$TT_ROOT" ] || return 1
    awk '$1=="nameserver"{print $2}' /tmp/resolv.conf 2>/dev/null |
        jq -Rsc 'split("\n") | map(select(test("^[0-9]{1,3}(\\.[0-9]{1,3}){3}$")) |
            select((split(".")|map(tonumber)) as $ip |
                $ip[0]>0 and $ip[0]<224 and $ip[0]!=127 and all($ip[];.<=255))) |
            unique | .[:4]'
}
tt_router_bootstrap() (
    [ -z "$TT_ROOT" ] || { printf 'null\n'; exit 0; }
    ntp=false
    [ "$(tt_nvram_get ntp_ready)" != 0 ] || ntp=true
    if [ "$ntp" = false ] && [ "$1" != null ]; then printf 'null\n'; exit 0; fi
    # Scope the exception to the WAN used by the single IPv4 default.
    wan=$(ip -4 route show table main default | awk '$1=="default" {
        for(i=1;i<NF;i++) if($i=="dev") print $(i+1)
    }' | sort -u)
    case "$wan" in ''|lo|br*|tt0) printf 'null\n'; exit 0;; esac
    printf '%s\n' "$wan" | grep -Eq '^[A-Za-z0-9_.-]{1,15}$' &&
        [ "$(printf '%s\n' "$wan" | wc -l)" -eq 1 ] || { printf 'null\n'; exit 0; }
    dns=$(tt_router_wan_resolvers) || dns='[]'
    jq -nc --arg wan "$wan" --argjson dns "$dns" --argjson ntp "$ntp" '{wan:$wan,dns:$dns,ntp:$ntp}'
)
tt_router_lookup() {
    timeout -k 1 4 nslookup "$@" 2>/dev/null | awk '
        /^[[:space:]]*Name[[:space:]]*:/ {answer=1}
        answer && /^[[:space:]]*Address/ {
            for(i=2;i<=NF;i++) if($i~/^[0-9]+[.][0-9]+[.][0-9]+[.][0-9]+$/){print $i;exit}
        }'
}

# Pin a single IPv4 transport for the lifetime of a router session.
tt_router_cache() {
    [ -s "$1" ] && [ ! -L "$1" ] || return 1
    TT_ROUTER_KEY=$(jq -ce '[.addresses,.protocol]' "$1" | sha256sum) || return 1
    printf '%s/router-%s.json\n' "$TT_RUN" "${TT_ROUTER_KEY%% *}"
}
tt_router_peer() (
    cache=$(tt_router_cache "$1") || return 1
    [ -s "$cache" ] && [ ! -L "$cache" ] || return 1
    jq -ce 'select((.ip|type=="string" and test("^[0-9]+(\\.[0-9]+){3}$") and (split(".")|all(.[];length<=3 and tonumber<=255))) and
      (.proto=="tcp" or .proto=="udp") and (.port|type=="number" and floor==. and .>0 and .<=65535))' "$cache"
)
tt_router_prepare() (
    tt_validate endpoint "$1" && jq -e '(.exclusions//[])==[]' "$1" >/dev/null || return 1
    tt_router_peer "$1" >/dev/null && return 0
    cache=$(tt_router_cache "$1") || return 1
    tmp=$(mktemp "$TT_RUN/.router.XXXXXX") || return 1
    trap 'rm -f "$tmp"' EXIT
    addresses=$(jq -r '.addresses[]' "$1") || return 1
    for address in $addresses; do
        host=${address%:*}
        case "$host" in
            *[!0-9.]*)
                [ -z "$TT_ROOT" ] || continue
                name=$host
                host=$(tt_router_lookup "$name")
                if [ -z "$host" ]; then
                    resolvers=$(tt_router_wan_resolvers | jq -r '.[]') || return 1
                    for server in $resolvers; do
                        host=$(tt_router_lookup "$name" "$server")
                        [ -z "$host" ] || break
                    done
                fi
                ;;
        esac
        jq -ce --arg ip "$host" --arg port "${address##*:}" '
          select($ip|test("^[0-9]+(\\.[0-9]+){3}$") and (split(".")|all(.[];length<=3 and tonumber<=255))) |
          {ip:$ip,port:($port|tonumber),proto:(if .protocol=="http3" then "udp" else "tcp" end)}' "$1" >"$tmp" || continue
        mv -f "$tmp" "$cache" && return 0
        return 1
    done
    return 1
)
tt_router_free() {
    TT_ROUTER_PRIORITIES=$(ip -4 rule show) || return 1
    if printf '%s\n' "$TT_ROUTER_PRIORITIES" | grep -q '^17133:'; then return 1; fi
    ! iptables -t filter -S TTM4_OUT >/dev/null 2>&1 &&
    ! ip6tables -t filter -S TTM6_OUT >/dev/null 2>&1 &&
    ! iptables -t mangle -S TTM4_RMARK >/dev/null 2>&1 &&
    ! iptables -t mangle -S TTM4_RPOST >/dev/null 2>&1 &&
    ! iptables -t nat -S TTM4_RNAT >/dev/null 2>&1
}
tt_router_check() (
    tt_router_selected "$TT_POLICY" || return 0
    if ! tt_router_selected "$TT_RUNTIME_POLICY" || [ ! -f "$TT_OWNED" ]; then tt_router_free || return 1; fi
    rules=$(ip -4 rule show) && marks=$(iptables-save -t mangle) || return 1
    if [ -f "$TT_OWNED" ] && tt_router_selected "$TT_RUNTIME_POLICY"; then
        rules=$(printf '%s\n' "$rules" | sed '/^17133:.*fwmark 0x0*8000000\/0x0*8000000 iif lo lookup 871$/d')
        marks=$(printf '%s\n' "$marks" | sed '/^-A TTM4_RMARK /d')
    fi
    if [ -f "$TT_RUN/ports-owned" ]; then
        rules=$(printf '%s\n' "$rules" | sed '/^17132:.*fwmark 0x10000000\/0x10000000 iif br0 lookup 871$/d')
        marks=$(printf '%s\n' "$marks" | sed '/^-A TTM4_PORT /d')
    fi
    if printf '%s\n' "$rules" | grep -q fwmark ||
        printf '%s\n' "$marks" | grep '^-A ' | grep -Eq -- '-j (MARK|CONNMARK)( |$)'; then return 1; fi
    tt_router_prepare "$TT_ENDPOINT"
)
tt_router_rule() {
    # Do not interrupt an existing route on the periodic firewall refresh.
    if [ "$1" = del ]; then
        ip -4 rule del pref 17133 fwmark 0x08000000/0x08000000 iif lo lookup 871 2>/dev/null || :
    fi
    TT_ROUTER_RULES=$(ip -4 rule show) || return 1
    TT_ROUTER_SLOT=$(printf '%s\n' "$TT_ROUTER_RULES" | awk '/^17133:/ {$1=$1;print}')
    case "$1:$TT_ROUTER_SLOT" in
        'add:17133: from all fwmark 0x8000000/0x8000000 iif lo lookup 871'|'add:17133: from all fwmark 0x08000000/0x08000000 iif lo lookup 871') return 0;;
        add:|del:) :;;
        *) tt_error 'router routing priority conflict'; return 1;;
    esac
    [ "$1" != add ] || ip -4 rule add pref 17133 fwmark 0x08000000/0x08000000 iif lo lookup 871
}
