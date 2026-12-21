#!/bin/sh
# All probes are opt-in. Exit 2 means "could not test", never a network failure.
# Keep probes away from explicit bypass rules, including broad CIDRs and ports.
tt_probe_targets() {
    jq -r '
      def ipnum: split(".") | reduce .[] as $octet (0; . * 256 + ($octet|tonumber));
      def bypass($t):
        ascii_downcase as $s |
        if contains("/") then split("/") as $a | pow(2;32-($a[1]|tonumber)) as $size |
          (($t.ip|ipnum)/$size|floor)==(($a[0]|ipnum)/$size|floor)
        elif contains(":") then split(":") as $a | ($a[0]=="*" or $a[0]==$t.ip) and ($a[1]|tonumber)==443
        else ($s|ltrimstr("*.")) as $name | $t.ip==$s or $t.host==$name or ($t.host|endswith("."+$name)) end;
      (.exclusions//[]) as $rules |
      [{host:"one.one.one.one",ip:"1.1.1.1"},{host:"dns.google",ip:"8.8.8.8"}][] as $t |
      select(all($rules[];bypass($t)|not)) | "\($t.host):443:\($t.ip)"' "$1" 2>/dev/null
}
tt_probe_exit() (
    [ -z "$TT_ROOT" ] && [ -f "$TT_ENABLED" ] && [ ! -f "$TT_PAUSED" ] &&
        [ -f "$TT_OWNED" ] && cmp -s "$TT_POLICY" "$TT_RUNTIME_POLICY" &&
        type curl >/dev/null 2>&1 || return 2
    targets=$(tt_probe_targets "$TT_ENDPOINT") && [ -n "$targets" ] || return 2
    if ! tt_pid_matches || [ ! -d "$TT_SYS/class/net/tt0" ]; then
        [ "$(tt_guard_state)" = installed_unverified ] || return 2
        return 1
    fi
    tt_check_guard_rules || return 2
    # if! forbids curl's fallback to an address/hostname. No proxy, redirects,
    # system DNS, curlrc or insecure certificate mode. Only fixed public targets.
    for target in $targets; do
        curl -q --noproxy '*' -4 --silent --head --output /dev/null --proto '=https' \
            --interface 'if!tt0' --resolve "$target" --connect-timeout 3 --max-time 5 \
            "https://${target%%:*}/" 2>/dev/null && return 0
        case "$?" in 2|4|43|45|48|77|127) return 2;; esac
    done
    return 1
)
# Probe saved servers over the router's existing path. No login, new tunnel,
# firewall exception, user-provided URL, or credentials in command arguments.
tt_probe_server() (
    [ -z "$TT_ROOT" ] && type curl >/dev/null 2>&1 && tt_validate endpoint "$1" || return 2
    source_file=$1
    set -- --head
    if jq -e '.protocol=="http3"' "$source_file" >/dev/null; then
        curl -q --version 2>/dev/null | grep -qw HTTP3 || return 2
        set -- "$@" --http3-only
    fi
    if jq -e '.certificate!=""' "$source_file" >/dev/null; then
        ca=$(mktemp "$TT_RUN/.probe-ca.XXXXXX") || return 2
        trap 'rm -f "$ca"' EXIT
        jq -jr '.certificate' "$source_file" >"$ca" || return 2
        set -- "$@" --cacert "$ca"
    fi
    # Probe the first configured address only. The validator restricts both
    # host fields to DNS/IPv4 syntax and a decimal port.
    jq -r '.addresses[0] as $addr | ($addr|split(":")[1]) as $port |
        "url = \"https://\(.hostname):\($port)/\"\nconnect-to = \"\(.hostname):\($port):\($addr)\""' "$source_file" |
        curl -q --noproxy '*' -4 --silent --output /dev/null --proto '=https' --connect-timeout 4 --max-time 7 \
            "$@" --config - 2>/dev/null && return 0
    case "$?" in 2|4|43|45|48|77|127) return 2;; *) return 1;; esac
)
tt_profile_check() (
    tt_live || return 6
    kind=server
    if [ "$1" = "$2" ] && [ -f "$TT_ENABLED" ] && [ ! -f "$TT_PAUSED" ]; then
        kind=tunnel
        tt_probe_exit
    else tt_probe_server "$3"; fi
    case "$?" in 0) state=ok;; 1) state=failed;; *) state=unavailable;; esac
    tmp=$(mktemp "$TT_RUN/.probe.XXXXXX") || return 1
    trap 'rm -f "$tmp"' EXIT
    jq -n --arg id "$1" --arg operation "$TT_OP_ID" --arg revision "$(tt_revision)" --arg kind "$kind" --arg state "$state" \
        --argjson at "$(date +%s)" '{id:$id,operation:$operation,revision:$revision,kind:$kind,state:$state,checked_at:$at}' >"$tmp" &&
        mv -f "$tmp" "$TT_RUN/profile-check.json"
)
tt_monitor_status() (
    for file in "$TT_RUN/profile-check.json" "$TT_RUN/failover.json"; do
        if [ -f "$file" ] && [ ! -L "$file" ]; then cat "$file"; else printf 'null\n'; fi
    done | jq -cs --arg rev "$(tt_revision)" '{
      check:(.[0]|if .revision==$rev then {id,operation,kind,state,checked_at} else null end),
      monitor:(.[1]|if .revision==$rev then {state,failures,checked_at,last_switch} else null end)}'
)
tt_monitor_record() (
    tmp=$(mktemp "$TT_RUN/.monitor.XXXXXX") || return 1
    trap 'rm -f "$tmp"' EXIT
    jq -n --arg rev "$(tt_revision)" --arg boot "$boot" --argjson up "$up" --argjson at "$(date +%s)" \
        --arg state "$1" --argjson failures "$2" --argjson tried "$3" --argjson until "$4" --argjson last "$last_switch" \
        '{revision:$rev,boot:$boot,up:$up,checked_at:$at,state:$state,failures:$failures,tried:$tried,until:$until,last_switch:$last}' \
        >"$tmp" && mv -f "$tmp" "$TT_RUN/failover.json"
)
tt_failover_ready() {
    [ -z "$TT_ROOT" ] && [ "$(tt_nvram_get ntp_ready)" = 1 ] &&
        ip -4 route show table main default | grep -q '^default '
}
# Called only by refresh, under control.lock, after rebuilding the requested
# guards. No new daemon or flash writes for samples. Try one peer per tick.
tt_failover_tick() (
    [ -f "$TT_ENABLED" ] && [ ! -f "$TT_PAUSED" ] && [ -f "$TT_PROFILES" ] &&
        [ ! -e "$TT_CONFIG/transaction" ] && [ ! -e "$TT_CONFIG/client-update-journal.json" ] &&
        [ ! -e "$TT_RUN/transfer/meta.json" ] || return 0
    tt_live || return 1
    order=$(tt_profiles_read | jq -L "$TT_BASE/share" -er 'include "profiles"; select(.failover.enabled) |
        .active as $id | (group-[$id])|join(" ")') || return 0
    [ -n "$order" ] || return 0
    up=$(tt_uptime) && boot=$(tt_boot_id) && [ -n "$boot" ] || return 1
    failures=0; tried=0; until_at=0; last_switch=null
    file="$TT_RUN/failover.json"
    if [ -f "$file" ] && [ ! -L "$file" ] &&
        jq -e --arg rev "$(tt_revision)" --arg boot "$boot" --argjson up "$up" '
          .revision==$rev and .boot==$boot and .up<=$up and
          all(.up,.failures,.tried,.until;type=="number" and .>=0 and floor==.)' "$file" >/dev/null 2>&1; then
        age=$((up-$(jq -r .up "$file")))
        [ "$age" -ge 55 ] || return 0
        until_at=$(jq -r .until "$file")
        last_switch=$(jq -c .last_switch "$file")
        if [ "$age" -le 150 ]; then
            failures=$(jq -r .failures "$file")
            tried=$(jq -r .tried "$file")
        fi
    fi
    if ! tt_failover_ready; then tt_monitor_record waiting 0 0 "$until_at"; return; fi
    tt_probe_exit
    case "$?" in
        0) tt_monitor_record ok 0 0 "$until_at"; return;;
        1) :;;
        *) tt_monitor_record unavailable 0 0 "$until_at"; return;;
    esac
    if [ "$up" -lt "$until_at" ]; then tt_monitor_record cooldown 0 0 "$until_at"; return; fi
    failures=$((failures+1))
    if [ "$failures" -lt 3 ]; then tt_monitor_record failing "$failures" 0 0; return; fi
    # Group membership and opaque IDs have been validated by profile_book.
    set -f
    # shellcheck disable=SC2086
    set -- $order
    total=$#
    [ "$tried" -lt "$total" ] || { tt_monitor_record exhausted 0 0 "$((up+900))"; return; }
    shift "$tried"
    candidate=$(mktemp "$TT_RUN/.candidate.XXXXXX") || return 1
    trap 'rm -f "$candidate"' EXIT
    jq -n --arg id "$1" '{id:$id}' >"$candidate" || return 1
    TT_OP_ID=$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')
    tt_id_valid "$TT_OP_ID" || return 1
    if tt_profile_apply profile_switch "$candidate" automatic; then
        if tt_probe_exit && tt_transaction_confirm "$TT_OP_ID" automatic; then
            rm -f "$TT_RUN/retry.json"
            last_switch=$(date +%s)
            tt_monitor_record switched 0 0 "$((up+900))"
            return
        fi
        tt_transaction_rollback || return 1
    fi
    [ ! -e "$TT_CONFIG/transaction" ] || return 1
    tried=$((tried+1))
    if [ "$tried" -lt "$total" ]; then tt_monitor_record retry 3 "$tried" 0
    else tt_monitor_record exhausted 0 0 "$((up+900))"; fi
)
