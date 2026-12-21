#!/bin/sh
# shellcheck source=operations.sh
. "$TT_BASE/lib/operations.sh"
# shellcheck source=backup.sh
. "$TT_BASE/lib/backup.sh"
# shellcheck source=certificate.sh
. "$TT_BASE/lib/certificate.sh"
# shellcheck source=router.sh
. "$TT_BASE/lib/router.sh"
# shellcheck source=profiles.sh
. "$TT_BASE/lib/profiles.sh"
# shellcheck source=failover.sh
. "$TT_BASE/lib/failover.sh"
tt_validate() {
    [ "$#" -eq 2 ] && [ -f "$2" ] && [ ! -L "$2" ] || { tt_error 'expected a regular configuration file'; return 1; }
    TT_V_SIZE=$(wc -c <"$2")
    [ "$TT_V_SIZE" -le 65536 ] || { tt_error 'configuration exceeds 64 KiB'; return 1; }
    # Exactly one JSON value: jq's exit status otherwise reflects the last value.
    jq -e -s 'length == 1' "$2" >/dev/null 2>&1 || {
        tt_error 'expected exactly one JSON configuration'; return 1;
    }
    # Do not echo parser context: invalid JSON may contain a secret.
    jq -e --arg kind "$1" -f "$TT_BASE/share/validate.jq" "$2" >/dev/null 2>&1 || {
        tt_error "invalid $1 configuration (see the example and schema documentation)"; return 1;
    }
    if [ "$1" = endpoint ]; then tt_validate_certificate "$2" || return 1; fi
}
tt_import() {
    [ ! -e "$TT_CONFIG/transaction" ] || { tt_error 'recover the pending transaction first'; return 1; }
    [ ! -e "$TT_CONFIG/client-update-journal.json" ] || { tt_error 'finish or recover the client update trial first'; return 1; }
    [ ! -f "$TT_ENABLED" ] || { tt_error 'disable the addon before changing configuration'; return 1; }
    tt_save_config "$@"
}
tt_save_config() {
    # Internal writer. Live callers must use the transaction coordinator.
    tt_validate "$1" "$2" || return 1
    case "$1" in endpoint) TT_DEST=$TT_ENDPOINT;; policy) TT_DEST=$TT_POLICY;; *) return 1;; esac
    # Stage first: the input may itself be the .previous file being restored.
    TT_IMPORT_TMP=$(mktemp "$TT_CONFIG/.import-$1.XXXXXX") || return 1
    # Legacy routing DNS is obsolete. Normalize only during a disabled import;
    # the private previous-file backup preserves the exact old configuration.
    if jq -S --arg kind "$1" 'if $kind=="policy" then
        (if .schema==1 then . + {networks:[{lan_if,sources}]} | del(.lan_if,.sources) else . end)
        | .schema=(if .schema==4 then 4 else 3 end) | del(.dns_ipv4) else . end' "$2" >"$TT_IMPORT_TMP" 2>/dev/null && chmod 600 "$TT_IMPORT_TMP" &&
        tt_validate "$1" "$TT_IMPORT_TMP" && tt_backup_private "$TT_DEST" && tt_revision_advance && mv -f "$TT_IMPORT_TMP" "$TT_DEST"; then
        return 0
    fi
    rm -f "$TT_IMPORT_TMP"
    return 1
}
tt_apply_request() {
    tt_id_valid "$1" || return 1
    TT_REQUEST_ID=$1; TT_REQUEST_FILE=$2
    [ -f "$TT_REQUEST_FILE" ] && [ ! -L "$TT_REQUEST_FILE" ] && [ "$(wc -c <"$TT_REQUEST_FILE")" -le 65536 ] || return 1
    if ! jq -e -s 'length==1 and (.[0] | type=="object" and
        ((keys-["version","revision","kind","data"])|length)==0 and .version==1 and
        (.kind as $kind | ["endpoint","policy","exclusions","endpoint_settings","profile_add","profile_replace",
          "profile_rename","profile_delete","profile_switch","profile_settings","profile_check","profile_failover"] | index($kind)!=null) and
        (.revision|type=="string") and
        (.data|type=="object"))' "$TT_REQUEST_FILE" >/dev/null 2>&1; then
        tt_error 'invalid save request'; return 1
    fi
    TT_REQUEST_KIND=$(jq -r .kind "$TT_REQUEST_FILE")
    tt_operation_begin "$TT_REQUEST_ID" "$TT_REQUEST_KIND"
    TT_BEGIN_RESULT=$?
    [ "$TT_BEGIN_RESULT" -ne 2 ] || return 0
    [ "$TT_BEGIN_RESULT" -eq 0 ] || return 1
    if ! tt_revision_check "$(jq -r .revision "$TT_REQUEST_FILE")"; then
        tt_operation_write failed revision_conflict; return 1
    fi
    if [ -e "$TT_CONFIG/transaction" ] && [ "$TT_REQUEST_KIND" != profile_check ]; then tt_operation_write failed transaction_pending; return 1; fi
    if [ -e "$TT_CONFIG/client-update-journal.json" ]; then tt_operation_write failed update_pending; return 1; fi
    TT_REQUEST_TMP=$(mktemp "$TT_RUN/request-data.XXXXXX") || return 1
    TT_SAVE_KIND=$TT_REQUEST_KIND
    if [ "$TT_REQUEST_KIND" = exclusions ] || [ "$TT_REQUEST_KIND" = endpoint_settings ]; then
        # The caller holds the controller lock. Merge only this allowlisted field
        # into the private endpoint; credentials never travel back to the browser.
        TT_SAVE_KIND=endpoint
        if [ "$TT_REQUEST_KIND" = exclusions ]; then
            TT_PATCH_KEYS='["exclusions"]'
        else TT_PATCH_KEYS='["anti_dpi","mtu","protocol"]'; fi
        if ! tt_validate endpoint "$TT_ENDPOINT" ||
            ! jq -e --argjson allowed "$TT_PATCH_KEYS" '.data | (keys==$allowed)' "$TT_REQUEST_FILE" >/dev/null 2>&1 ||
            ! jq --slurpfile request "$TT_REQUEST_FILE" '. + $request[0].data' "$TT_ENDPOINT" >"$TT_REQUEST_TMP"; then
            rm -f "$TT_REQUEST_TMP"; tt_operation_write failed invalid_configuration; return 1
        fi
    else
        jq .data "$TT_REQUEST_FILE" >"$TT_REQUEST_TMP" || { rm -f "$TT_REQUEST_TMP"; tt_operation_write failed invalid_configuration; return 1; }
    fi
    TT_REQUEST_RESULT=1; TT_REQUEST_ERROR=apply_failed
    if [ "${TT_SAVE_KIND#profile_}" != "$TT_SAVE_KIND" ]; then
        tt_profile_apply "$TT_SAVE_KIND" "$TT_REQUEST_TMP"
        TT_REQUEST_RESULT=$?
        case "$TT_REQUEST_RESULT" in
            4) TT_REQUEST_ERROR=invalid_profile;;
            5) TT_REQUEST_ERROR=dns_missing;;
            6) TT_REQUEST_ERROR=probe_unavailable;;
        esac
    elif ! tt_validate "$TT_SAVE_KIND" "$TT_REQUEST_TMP"; then
        rm -f "$TT_REQUEST_TMP"; tt_operation_write failed invalid_configuration; return 1
    elif [ -f "$TT_ENABLED" ]; then
        tt_transaction_apply "$TT_SAVE_KIND" "$TT_REQUEST_TMP" && TT_REQUEST_RESULT=0
    else
        tt_import "$TT_SAVE_KIND" "$TT_REQUEST_TMP" && TT_REQUEST_RESULT=0
    fi
    rm -f "$TT_REQUEST_TMP"
    if [ "$TT_REQUEST_RESULT" -eq 0 ]; then
        if [ "$TT_REQUEST_KIND" = profile_check ]; then tt_operation_write succeeded completed
        elif [ -f "$TT_CONFIG/transaction/manifest.json" ]; then tt_operation_write succeeded confirmation_required
        else tt_operation_write succeeded saved; fi
    else tt_operation_write failed "$TT_REQUEST_ERROR"; fi
    return "$TT_REQUEST_RESULT"
}
tt_render() {
    tt_validate endpoint "$1" || return 1
    jq -r -f "$TT_BASE/share/render.jq" "$1"
}
tt_require_dns() {
    # No substitute resolver: v1.1.5 without configured DNS forwards port 53 to
    # the original destination, which is unsafe with this addon's transit DNAT.
    jq -e '.dns_upstreams | type=="array" and length>0' "$TT_ENDPOINT" >/dev/null 2>&1 || {
        tt_error 'connection configuration has no DNS upstreams; import a configuration with DNS before starting'; return 1;
    }
}
tt_render_runtime() {
    tt_validate endpoint "$TT_ENDPOINT" || return 1
    tt_require_dns || return 1
    TT_RENDER_TMP=$(mktemp "$TT_RUN/client.toml.XXXXXX") || return 1
    # A previous router guard can still block DNS while changing policy.
    if tt_router_selected "$TT_POLICY" || tt_router_selected "$TT_CONFIG/transaction/old-policy.json" ||
        tt_router_selected "$TT_CONFIG/transaction/new-policy.json"; then
        TT_PEER=$(tt_router_peer "$TT_ENDPOINT") || { rm -f "$TT_RENDER_TMP"; return 1; }
        jq -e --argjson peer "$TT_PEER" '.addresses=[$peer.ip+":"+($peer.port|tostring)]' "$TT_ENDPOINT" |
            jq -er -f "$TT_BASE/share/render.jq" >"$TT_RENDER_TMP"
    else tt_render "$TT_ENDPOINT" >"$TT_RENDER_TMP"; fi
    if [ "$?" = 0 ] && [ -s "$TT_RENDER_TMP" ] && chmod 600 "$TT_RENDER_TMP" && mv -f "$TT_RENDER_TMP" "$TT_RUN/client.toml"; then
        return 0
    fi
    rm -f "$TT_RENDER_TMP"
    return 1
}
tt_plan() {
    tt_validate policy "$2" || return 1
    TT_PLAN_PEER=null
    TT_PLAN_BOOTSTRAP=null
    if [ "$1" = guard ] && tt_router_selected "$2" && [ "${3:-}" = runtime ]; then
        TT_PLAN_PEER=$(tt_router_peer "$TT_ENDPOINT") || TT_PLAN_PEER=null
        TT_PLAN_BOOTSTRAP=$(tt_router_bootstrap "$TT_PLAN_PEER") || return 1
    fi
    jq -L "$TT_BASE/share" --argjson peer "$TT_PLAN_PEER" --argjson bootstrap "$TT_PLAN_BOOTSTRAP" \
        --arg action "$1" -f "$TT_BASE/share/network.jq" "$2"
}
tt_apply_web_policy() {
    # Only a non-secret, bounded policy is accepted through amng_custom.
    [ -f "$TT_CUSTOM" ] || return 1
    TT_PAYLOAD=$(awk '$1=="ttm_policy" {sub(/^[^ ]+ /,"");print;exit}' "$TT_CUSTOM")
    [ "${#TT_PAYLOAD}" -le 2999 ] && [ -n "$TT_PAYLOAD" ] || { tt_error 'missing or oversized WebUI payload'; return 1; }
    TT_WEB_TMP=$(mktemp "$TT_RUN/web-policy.XXXXXX") || return 1
    if printf '%s' "$TT_PAYLOAD" | base64 -d >"$TT_WEB_TMP" 2>/dev/null && tt_import policy "$TT_WEB_TMP"; then
        rm -f "$TT_WEB_TMP"
        return 0
    fi
    rm -f "$TT_WEB_TMP"
    return 1
}
