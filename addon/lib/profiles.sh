#!/bin/sh
# Called under control.lock, except for read-only status. Only a public projection
# can leave the private directory. Never pass the book or an endpoint via argv.
TT_PROFILES="$TT_CONFIG/profiles.json"
TT_PROFILE_PENDING="$TT_CONFIG/profile-commit.json"
tt_profiles_read() (
    saved=/dev/null; current=/dev/null
    for file in "$TT_PROFILES" "$TT_ENDPOINT"; do
        [ ! -L "$file" ] || return 1
        if [ -e "$file" ]; then [ -f "$file" ] && [ -s "$file" ] || return 1; fi
    done
    if [ -e "$TT_PROFILES" ]; then
        [ "$(wc -c <"$TT_PROFILES")" -le 1100000 ] || return 1
        saved=$TT_PROFILES
    fi
    if [ -e "$TT_ENDPOINT" ]; then
        [ "$(wc -c <"$TT_ENDPOINT")" -le 65536 ] || return 1
        current=$TT_ENDPOINT
    fi
    jq -L "$TT_BASE/share" -nec --slurpfile saved "$saved" --slurpfile current "$current" \
        --arg path "$saved" 'include "profiles";
        select($path=="/dev/null" or ($saved|length==1 and (.[0]|type=="object"))) |
        profile_book($saved;$current)' 2>/dev/null
)
tt_profiles_status() (
    [ ! -e "$TT_PROFILE_PENDING" ] || return 1
    tt_profiles_read | jq -L "$TT_BASE/share" -ec 'include "profiles"; profile_public' 2>/dev/null
)
# A disabled switch (including a named first import) needs two atomic renames.
# Replay the prepared pair before the next locked action if power was lost.
tt_profile_recover() (
    [ ! -L "$TT_PROFILE_PENDING" ] || return 1
    [ -e "$TT_PROFILE_PENDING" ] || return 0
    [ -f "$TT_PROFILE_PENDING" ] && [ ! -e "$TT_ENABLED" ] && [ ! -e "$TT_CONFIG/transaction" ] &&
        [ ! -L "$TT_ENDPOINT" ] && [ ! -L "$TT_PROFILES" ] || return 1
    work=$(mktemp -d "$TT_RUN/.commit.XXXXXX") || return 1
    trap 'rm -f "$work/current" "$work/saved"; rmdir "$work"' EXIT
    jq -L "$TT_BASE/share" -se 'include "profiles"; select(length==1)|.[0]|checked_book|profile_endpoint(.active)' \
        "$TT_PROFILE_PENDING" >"$work/current" 2>/dev/null &&
        tt_validate endpoint "$work/current" &&
        jq -L "$TT_BASE/share" -ec 'include "profiles"; catalog' "$TT_PROFILE_PENDING" >"$work/saved" 2>/dev/null &&
        tt_atomic_json "$work/current" "$TT_ENDPOINT" &&
        tt_atomic_json "$work/saved" "$TT_PROFILES" && rm -f "$TT_PROFILE_PENDING"
)
tt_profile_apply() (
    [ ! -e "$TT_CONFIG/client-update-journal.json" ] &&
        [ ! -e "$TT_PROFILE_PENDING" ] && [ ! -L "$TT_PROFILE_PENDING" ] || return 1
    work=$(mktemp -d "$TT_RUN/.profiles.XXXXXX") || return 1
    trap 'rm -f "$work/book" "$work/next" "$work/catalog" "$work/endpoint"; rmdir "$work"' EXIT
    tt_profiles_read >"$work/book" || return 4
    old=$(jq -r '.active//empty' "$work/book") || return 4
    id=$(jq -r '.id//empty' "$2" 2>/dev/null) || return 4
    if [ -e "$TT_CONFIG/transaction" ]; then
        # A manual, read-only exit check cannot commit or extend a trial.
        journal="$TT_CONFIG/transaction/manifest.json"
        [ "$1" = profile_check ] && [ "$id" = "$old" ] && [ ! -f "$TT_PAUSED" ] &&
            [ -f "$TT_ENABLED" ] && [ -f "$journal" ] &&
            jq -e --arg id "$id" '.phase=="trial" and .profile.automatic==false and .profile.after==$id' "$journal" >/dev/null &&
            [ "$(tt_timer_remaining "$journal")" -gt 15 ] || return 1
    fi
    case "$1" in
        profile_add)
            id=$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')
            tt_id_valid "$id" || return 1;;
        profile_failover) id=;;
        *) tt_id_valid "$id" || return 4;;
    esac
    if [ "$1" = profile_check ]; then
        jq -L "$TT_BASE/share" -e 'include "profiles"; keys==["id"] and (.id|profile_id)' "$2" >/dev/null &&
        jq -L "$TT_BASE/share" -e --arg id "$id" 'include "profiles"; profile_endpoint($id)' \
            "$work/book" >"$work/endpoint" && tt_validate endpoint "$work/endpoint" || return 4
        tt_publish_lookup_started || :
        tt_profile_check "$id" "$old" "$work/endpoint"
        return $?
    fi
    jq -L "$TT_BASE/share" -ec --arg action "$1" --arg id "$id" --slurpfile data "$2" \
        'include "profiles"; modify_profile($action;$data[0];$id)' "$work/book" >"$work/next" 2>/dev/null || return 4
    if [ "$1" = profile_failover ] || [ "$1" = profile_replace ]; then
        jq -L "$TT_BASE/share" -e 'include "profiles"; group as $group |
          (.failover.enabled|not) or all(.items[]; .id as $id |
            ($group|index($id))==null or (.endpoint.dns_upstreams|type=="array" and length>0))' \
            "$work/next" >/dev/null 2>&1 || return 5
    fi
    case "$1" in
        profile_add|profile_replace|profile_settings|profile_switch)
            jq -L "$TT_BASE/share" -e --arg id "$id" 'include "profiles"; profile_endpoint($id)' \
                "$work/next" >"$work/endpoint" 2>/dev/null && tt_validate endpoint "$work/endpoint" || return 4
            if [ "$1" = profile_switch ]; then
                jq -e '.dns_upstreams|length>0' "$work/endpoint" >/dev/null || return 5
            fi;;
    esac
    jq -L "$TT_BASE/share" -ec 'include "profiles"; catalog' "$work/next" >"$work/catalog" || return 1
    case "$1:$id" in
        profile_replace:"$old"|profile_settings:"$old")
            if [ -f "$TT_ENABLED" ]; then tt_transaction_apply endpoint "$work/endpoint"
            else tt_import endpoint "$work/endpoint"; fi
            return $?;;
    esac
    if [ "$1" = profile_switch ] || [ -z "$old" ]; then
        if [ -f "$TT_ENABLED" ]; then
            [ -n "$old" ] && [ -f "$TT_PROFILES" ] || return 1
            tt_transaction_apply endpoint "$work/endpoint" "$work/catalog" "${3:-manual}"
        else
            tt_backup_private "$TT_ENDPOINT" && tt_revision_advance &&
                tt_atomic_json "$work/next" "$TT_PROFILE_PENDING" && tt_profile_recover
        fi
    else
        # Inactive edits, labels and priority changes never touch a running client.
        tt_revision_advance && tt_atomic_json "$work/catalog" "$TT_PROFILES"
    fi
)
