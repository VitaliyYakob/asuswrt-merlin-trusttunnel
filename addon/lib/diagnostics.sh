#!/bin/sh
# shellcheck source=compatibility.sh
. "$TT_BASE/lib/compatibility.sh"
# Read-only inventory. No packet probes or writes to router network configuration.
tt_client_inventory() {
    TT_LEASES="$TT_ROOT/var/lib/misc/dnsmasq.leases"
    [ -f "$TT_LEASES" ] || { printf '[]\n'; return 0; }
    TT_CLIENT_ASSOC='[]'
    if type tt_wifi_associations >/dev/null 2>&1; then
        TT_CLIENT_ASSOC=$(tt_wifi_associations "${TT_DISCOVERED_NETWORKS:-[]}") || TT_CLIENT_ASSOC='[]'
    fi
    head -n 1024 "$TT_LEASES" | jq -Rn --argjson associations "$TT_CLIENT_ASSOC" '[inputs|split(" ")|map(select(length>0))|
        select(length>=4)|select(.[2]|test("^[0-9]+(\\.[0-9]+){3}$"))|
        select(.[2]|split(".")|all(.[];tonumber<=255))|
        {ip:.[2],name:(if .[3]=="*" then .[2] else .[3][0:128] end),
         mac:.[1],lease_expires:(.[0]|tonumber?)}|. as $lease|
         .+{wireless:[$associations[]|select(.mac==($lease.mac|ascii_downcase))|del(.mac)]}]|unique_by(.ip)'
}
tt_guard_state() {
    [ -z "$TT_ROOT" ] || { printf 'unverified\n'; return 0; }
    [ -f "$TT_ENABLED" ] || { printf 'disabled\n'; return 0; }
    if tt_router_selected "$TT_POLICY"; then
        if iptables -t filter -C OUTPUT -j TTM4_OUT >/dev/null 2>&1 &&
            ip6tables -t filter -C OUTPUT -j TTM6_OUT >/dev/null 2>&1 &&
            iptables -t mangle -C OUTPUT -j TTM4_RMARK >/dev/null 2>&1 &&
            iptables -t mangle -C POSTROUTING -j TTM4_RPOST >/dev/null 2>&1 &&
            iptables -t mangle -C TTM4_RPOST -m mark --mark 0x08000000/0x08000000 -m conntrack --ctdir REPLY -j RETURN >/dev/null 2>&1 &&
            iptables -t mangle -C TTM4_RPOST -m mark --mark 0x08000000/0x08000000 -m addrtype --src-type LOCAL ! -o tt0 -j DROP >/dev/null 2>&1 &&
            iptables -t nat -C POSTROUTING -j TTM4_RNAT >/dev/null 2>&1 &&
            ip -4 rule show | grep -Eq '^17133:.*fwmark 0x0?8000000/0x0?8000000 iif lo lookup 871$' &&
            ip -4 route show table 871 | grep -q 'prohibit default'; then
            if jq -e '(.networks|length)==0 and ((.ports//[])|length)==0' "$TT_POLICY" >/dev/null; then
                printf 'installed_unverified\n'; return
            fi
        else printf 'incomplete\n'; return; fi
    fi
    if iptables -t filter -C FORWARD -j TTM4_FWD >/dev/null 2>&1 &&
        ip6tables -t filter -C FORWARD -j TTM6_FWD >/dev/null 2>&1 &&
        ip6tables -t filter -C INPUT -j TTM6_IN >/dev/null 2>&1 &&
        ip -4 route show table 871 | grep -q 'prohibit default'; then printf 'installed_unverified\n'
    else printf 'incomplete\n'; fi
}
# Never publish rc_service or process arguments. A single busy snapshot
# can be transient. Only flag Samba I/O wait if the blocked worker exists.
tt_firmware_queue() (
    command=$(tt_nvram_get rc_service) || { printf 'unknown\n'; return; }
    case "$command" in
        '') printf 'idle\n'; return;;
        start_samba|restart_samba)
            for pid in $(pidof write_smb_conf 2>/dev/null); do
                case "$pid" in ''|*[!0-9]*) continue;; esac
                if awk '$2=="(write_smb_conf)" && $3=="D" { found=1 } END { exit !found }' "$TT_PROC/$pid/stat" 2>/dev/null; then
                    printf 'samba_wait\n'; return
                fi
            done;;
    esac
    printf 'busy\n'
)
tt_diagnostics() {
    TT_DIAG_RETRY=null
    [ ! -f "$TT_RUN/retry.json" ] || TT_DIAG_RETRY=$(jq '{failures,next_attempt}' "$TT_RUN/retry.json")
    TT_DIAG_TOOLS=
    for TT_DIAG_TOOL in jq ip iptables ip6tables iptables-restore ip6tables-restore flock openssl sha256sum; do
        TT_DIAG_OK=false; type "$TT_DIAG_TOOL" >/dev/null 2>&1 && TT_DIAG_OK=true
        TT_DIAG_TOOLS="$TT_DIAG_TOOLS
$(jq -nc --arg name "$TT_DIAG_TOOL" --argjson available "$TT_DIAG_OK" '{name:$name,available:$available}')"
    done
    TT_DIAG_IPV6=unknown; TT_DIAG_QUEUE=unknown
    TT_DIAG_ARCH=offline; TT_DIAG_MODEL=unknown; TT_DIAG_FW=unknown; TT_DIAG_ACCEL=unknown
    TT_DIAG_EARLIER=null; TT_DIAG_BINARY=false; TT_DIAG_HASH=
    [ ! -x "$TT_BIN" ] || TT_DIAG_BINARY=true
    if [ -f "$TT_BIN.sha256" ]; then
        TT_DIAG_HASH=$(head -n 1 "$TT_BIN.sha256")
        printf '%s' "$TT_DIAG_HASH" | grep -Eq '^[0-9a-f]{64}$' || TT_DIAG_HASH=
    fi
    if [ -z "$TT_ROOT" ]; then
        TT_DIAG_ARCH=$(uname -m)
        TT_DIAG_RULES=$(ip -4 rule show 2>/dev/null) &&
            TT_DIAG_EARLIER=$(printf '%s\n' "$TT_DIAG_RULES" | awk -F: '$1>0 && $1<17100 {n++} END {print n+0}')
        if type nvram >/dev/null 2>&1; then
            TT_DIAG_QUEUE=$(tt_firmware_queue)
            TT_DIAG_IPV6=$(tt_nvram_get ipv6_service)
            TT_DIAG_MODEL=$(tt_nvram_get productid)
            TT_DIAG_FW="$(tt_nvram_get firmver).$(tt_nvram_get buildno)_$(tt_nvram_get extendno)"
            TT_DIAG_ACCEL=$(tt_nvram_get ctf_disable)
        fi
    fi
    TT_DIAG_READINESS=$(tt_start_readiness) || TT_DIAG_READINESS=null
    printf '%s\n' "$TT_DIAG_TOOLS" | jq -s --arg model "$TT_DIAG_MODEL" --arg arch "$TT_DIAG_ARCH" \
        --arg ipv6_service "$TT_DIAG_IPV6" --arg firmware "$TT_DIAG_FW" --arg acceleration "$TT_DIAG_ACCEL" --arg guard "$(tt_guard_state)" --arg queue "$TT_DIAG_QUEUE" \
        --argjson startup "$TT_DIAG_READINESS" --arg version "$TT_VERSION" --arg revision "$(tt_revision)" --argjson retry "$TT_DIAG_RETRY" \
        --argjson earlier_rules "$TT_DIAG_EARLIER" --argjson binary_present "$TT_DIAG_BINARY" --arg hash "$TT_DIAG_HASH" \
        '{schema:1,addon_version:$version,revision:$revision,model:$model,architecture:$arch,
          firmware:$firmware,ipv6_service:$ipv6_service,tools:.,startup:$startup,guard:$guard,firmware_queue:$queue,ctf_disable:$acceleration,
          hnd_acceleration_verified:false,packet_path_verified:false,
          browser_transport_hardware_verified:false,client_version_target:"1.1.5",retry:$retry,
          earlier_ipv4_rules:$earlier_rules,client_binary_present:$binary_present,recorded_binary_sha256:$hash}'
}
