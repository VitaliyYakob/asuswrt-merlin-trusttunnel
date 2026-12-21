"""Private profile files, mock-only probes and journalled server switches."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

import test_transactions as txn

ROOT = Path(__file__).resolve().parents[1]
PRIMARY = "0000000000000001"


class ProfileTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.config = self.root / 'jffs/addons/trusttunnel/config'
        self.config.mkdir(parents=True)
        self.run_dir = self.root / 'tmp/trusttunnel'
        self.endpoint = self.config / 'endpoint.json'
        self.catalog = self.config / 'profiles.json'
        self.original = json.loads((ROOT / 'examples/endpoint.example.json').read_text())
        self.original.update(exclusions=['example.net'], password='SYNTHETIC-main')
        self.endpoint.write_text(json.dumps(self.original))
        self.peer = dict(self.original, hostname='second.example', protocol='http3',
                         addresses=['203.0.113.11:443'], username='SYNTHETIC-user',
                         password='SYNTHETIC-backup', dns_upstreams=['tls://dns.example'],
                         certificate=(ROOT / 'tests/fixtures/test-cert.crt').read_text(), exclusions=['example.org'])
        self.seq = 0

    def shell(self, body, success=True):
        result = subprocess.run(['busybox', 'ash', '-c', '''
. "$TT_BASE/lib/common.sh"
. "$TT_BASE/lib/config.sh"
. "$TT_BASE/lib/service.sh"
. "$TT_BASE/lib/transaction.sh"
curl() { echo HOST_CALL >&2; return 99; }
tt_lock || exit 90
''' + body], env=os.environ | dict(TT_ROOT=str(self.root), TT_BASE=str(ROOT / 'addon')),
            text=True, capture_output=True)
        self.assertNotIn('HOST_CALL', result.stderr)
        self.assertNotIn('SYNTHETIC', result.stdout + result.stderr)
        self.assertEqual(result.returncode == 0, success, result.stderr)
        return result.stdout

    def request(self, kind, data, ok=True, revision=None, before=''):
        self.seq += 1
        rev = self.config / 'revision'
        if revision is None:
            revision = rev.read_text().strip() if rev.exists() else '0'
        (self.root / 'input').write_text(json.dumps(dict(version=1, revision=revision, kind=kind, data=data)))
        oid = f'{self.seq:016x}'
        self.shell(before + '\ntt_apply_request ' + oid + ' "$TT_ROOT/input"', ok)
        record = json.loads((self.run_dir / 'operations' / f'{oid}.json').read_text())
        self.assertEqual(record['state'], 'succeeded' if ok else 'failed')
        return record['code']

    def status(self):
        return json.loads(self.shell('tt_profiles_status'))

    def add(self):
        self.request('profile_add', dict(name='Резерв', endpoint=self.peer))
        return self.status()['items'][-1]['id']

    def test_virtual_migration_private_add_disabled_switch_and_shared_rules(self):
        before = self.endpoint.read_bytes()
        self.assertEqual(self.status()['active'], PRIMARY)
        self.assertFalse(self.catalog.exists())
        key = self.add()
        self.assertEqual(self.endpoint.read_bytes(), before)
        self.assertEqual(self.catalog.stat().st_mode & 0o777, 0o600)
        self.assertNotIn('endpoint', json.loads(self.catalog.read_text())['items'][0])
        public = self.shell('tt_status')
        for s in ['username', 'password', 'dns.example', 'BEGIN CERTIFICATE', '203.0.113.11', '"addresses"', 'wan_if']:
            self.assertNotIn(s, public)
        self.request('profile_switch', dict(id=key))
        self.assertEqual(self.status()['active'], key)
        self.assertEqual(json.loads(self.endpoint.read_text()), self.peer | dict(exclusions=['example.net']))
        self.assertFalse((self.config / 'enabled').exists())
        self.request('exclusions', dict(exclusions=['192.0.2.0/24']))
        self.request('endpoint_settings', dict(protocol='http2', mtu=1430, anti_dpi=True))
        self.request('profile_switch', dict(id=PRIMARY))
        self.assertEqual(json.loads(self.endpoint.read_text()), self.original | dict(exclusions=['192.0.2.0/24']))
        self.request('profile_switch', dict(id=key))
        self.assertEqual(json.loads(self.endpoint.read_text())['mtu'], 1430)

    def test_named_first_import_and_replay_disabled_commit(self):
        self.endpoint.unlink()
        self.request('profile_add', dict(name='Первый', endpoint=self.original))
        self.assertEqual(self.status()['items'][0]['name'], 'Первый')
        self.assertEqual(json.loads(self.endpoint.read_text()), self.original)
        key = self.add()
        self.request('profile_switch', dict(id=key), False, before='tt_profile_recover() { return 1; }')
        self.assertTrue((self.config / 'profile-commit.json').exists())
        self.assertEqual(self.status()['active'], key)
        self.assertFalse((self.config / 'profile-commit.json').exists())
        self.assertEqual(json.loads(self.endpoint.read_text())['hostname'], 'second.example')

    def test_enabled_inactive_edits_never_restart_or_replace_active(self):
        before = self.endpoint.read_bytes()
        (self.config / 'enabled').touch()
        key = self.add()
        self.request('profile_rename', dict(id=key, name='Второй'))
        self.request('profile_replace', dict(id=key, endpoint=self.peer | dict(hostname='new.example')))
        self.request('profile_settings', dict(id=key, settings=dict(protocol='http2', mtu=1420, anti_dpi=True)))
        item = self.status()['items'][1]
        self.assertEqual((item['name'], item['hostname'], item['mtu']), ('Второй', 'new.example', 1420))
        self.request('profile_delete', dict(id=PRIMARY), False)
        self.request('profile_delete', dict(id=key))
        self.assertEqual(self.endpoint.read_bytes(), before)
        self.assertNotIn('SYNTHETIC-backup', self.catalog.read_text())
        self.assertFalse((self.config / 'transaction').exists())

    def test_invalid_inputs_stale_revision_and_trial_interlocks(self):
        key = self.add()
        saved = self.catalog.read_bytes()
        for kind, data in [
            ('profile_add', dict(name='рЕзЕРв', endpoint=self.original)),
            ('profile_add', dict(name='bad', endpoint=dict(self.peer, certificate='not PEM'))),
            ('profile_rename', dict(id=key, name='A'*49)),
            ('profile_rename', dict(id=key, name='bad\nname')),
            ('profile_rename', dict(id=key, name=' ')),
            ('profile_switch', dict(id='../../x')),
            ('profile_switch', dict(id=PRIMARY)),
            ('profile_delete', dict(id=key, extra=True)),
            ('profile_settings', dict(id=key, settings=dict(password='x'))),
            ('profile_failover', dict(enabled=True, primary=PRIMARY, backups=[])),
            ('profile_failover', dict(enabled=True, primary=PRIMARY, backups=[PRIMARY])),
            ('profile_failover', dict(enabled=True, primary=PRIMARY, backups=[key, key])),
            ('profile_failover', dict(enabled=True, primary=PRIMARY, backups=['0'*16])),
            ('profile_failover', dict(enabled='yes', primary=PRIMARY, backups=[key])),
        ]:
            with self.subTest(kind=kind):
                self.assertEqual(self.request(kind, data, False), 'invalid_profile')
        self.assertEqual(self.request('profile_delete', dict(id=key), False, '0'), 'revision_conflict')
        for filename, code in [('client-update-journal.json', 'update_pending'), ('transaction', 'transaction_pending')]:
            (self.config / filename).touch()
            self.assertEqual(self.request('profile_switch', dict(id=key), False), code)
            (self.config / filename).unlink()
        self.assertEqual(self.catalog.read_bytes(), saved)

    def test_limit_order_delete_and_opt_out(self):
        for i in range(15):
            self.request('profile_add', dict(name=f'Partner {i}', endpoint=self.original))
        self.assertEqual(len(self.status()['items']), 16)
        self.request('profile_add', dict(name='17', endpoint=self.original), False)
        keys = [p['id'] for p in self.status()['items']][1:]
        self.request('profile_failover', dict(enabled=True, primary=PRIMARY, backups=keys[:4]), False)
        self.request('profile_failover', dict(enabled=True, primary=PRIMARY, backups=keys[:3]))
        self.request('profile_delete', dict(id=keys[1]), False)
        self.request('profile_switch', dict(id=keys[1]))
        self.assertEqual(self.status()['failover']['primary'], PRIMARY)
        self.request('profile_switch', dict(id=keys[5]))
        self.assertFalse(self.status()['failover']['enabled'])

    def test_symlink_or_malformed_catalog_never_reinitialized(self):
        self.catalog.symlink_to(self.endpoint)
        self.request('profile_add', dict(name='Резерв', endpoint=self.peer), False)
        self.catalog.unlink()
        for bad in ['null', '{}', '{}\n{}', '']:
            self.catalog.write_text(bad)
            self.request('profile_add', dict(name='Резерв', endpoint=self.peer), False)
            self.assertEqual(self.catalog.read_text(), bad)

    def test_probe_sandbox_and_excluded_targets(self):
        key = self.add()
        self.assertEqual(self.request('profile_check', dict(id=key), False), 'probe_unavailable')
        self.shell('tt_probe_exit || [ "$?" = 2 ]; tt_probe_server "$TT_ENDPOINT" || [ "$?" = 2 ]')
        for rules, count in [([], 2), (['*.google'], 1), (['8.8.8.8:443'], 1), (['*:443'], 0),
                             (['1.1.1.0/24', '8.8.8.8'], 0), (['0.0.0.0/0'], 0), (['*:80'], 2)]:
            self.endpoint.write_text(json.dumps(dict(self.original, exclusions=rules)))
            self.assertEqual(len(self.shell('tt_probe_targets "$TT_ENDPOINT"').splitlines()), count)

    def test_incomplete_profile_cannot_replace_the_active_connection(self):
        self.request('profile_add', dict(name='Без DNS', endpoint=self.original | dict(dns_upstreams=[])))
        key = self.status()['items'][1]['id']
        self.assertEqual(self.request('profile_switch', dict(id=key), False), 'dns_missing')
        self.assertEqual(self.request('profile_failover', dict(enabled=True, primary=PRIMARY, backups=[key]), False), 'dns_missing')
        self.assertEqual(self.status()['active'], PRIMARY)

    def test_only_current_profile_can_be_checked_during_manual_trial(self):
        other = self.add()
        (self.config / 'enabled').touch()
        trial = self.config / 'transaction'
        trial.mkdir()
        (trial / 'manifest.json').write_text(json.dumps(dict(phase='trial', profile=dict(after=PRIMARY, automatic=False))))
        setup = 'tt_live() { :; }; tt_probe_exit() { return 0; }; tt_timer_remaining() { echo 120; }'
        self.request('profile_check', dict(id=other), False, before=setup)
        self.assertEqual(self.request('profile_check', dict(id=PRIMARY), before=setup), 'completed')
        self.request('profile_check', dict(id=PRIMARY), False, before=setup+'; tt_timer_remaining() { echo 10; }')
        self.assertTrue((trial/'manifest.json').exists())

    def test_manual_check_reports_exact_scope_without_writing_configuration(self):
        key = self.add()
        revision = (self.config / 'revision').read_text()
        (self.config / 'enabled').touch()
        mocks = 'tt_live() { :; }; tt_probe_exit() { return 1; }; tt_probe_server() { return 0; }'
        for pid, scope, state in [(PRIMARY, 'tunnel', 'failed'), (key, 'server', 'ok')]:
            self.request('profile_check', dict(id=pid), before=mocks)
            check = json.loads(self.shell('tt_monitor_status'))['check']
            self.assertEqual((check['id'], check['kind'], check['state']), (pid, scope, state))
        self.assertEqual((self.config / 'revision').read_text(), revision)

    def test_mock_curl_binding_fallback_and_no_credentials(self):
        # Replace every networking command before exercising the guarded branch.
        self.shell('''
tt_pid_matches() { return 0; }
tt_check_guard_rules() { return 0; }
curl() {
    case "$*" in
        *'--config -'*) cat >"$TT_RUN/probe.conf"; return 0;;
        *'--interface if!tt0'*) echo "$*" >>"$TT_RUN/requests"; case "$*" in *8.8.8.8*) return 0;; *) return 28;; esac;;
        *) return 99;;
    esac
}
mkdir -p "$TT_SYS/class/net/tt0"
touch "$TT_ENABLED" "$TT_OWNED" "$TT_POLICY" "$TT_RUNTIME_POLICY"
TT_ROOT= tt_probe_exit && TT_ROOT= tt_probe_server "$TT_ENDPOINT"
''')
        args = (self.run_dir / 'requests').read_text().splitlines()
        self.assertEqual(len(args), 2)
        self.assertTrue(all('--noproxy *' in a and '--resolve' in a and '--insecure' not in a for a in args))
        request = (self.run_dir / 'probe.conf').read_text()
        self.assertIn('connect-to = "vpn.example.com:443:203.0.113.10:443"', request)
        self.assertNotIn('SYNTHETIC', request)


class SwitchingTests(unittest.TestCase):
    setUp = txn.TransactionTests.setUp
    execute = txn.TransactionTests.execute
    run_case = txn.TransactionTests.run_case
    state = txn.TransactionTests.state

    def scenario(self, body):
        result = self.run_case('''
tt_failover_ready() { return 0; }
curl() { echo HOST_CALL >&2; return 99; }
tt_spawn() { echo spawn >>"$TT_RUN/events"; return 0; }
jq '{name:"First backup",endpoint:(.hostname="b.example"|.addresses=["203.0.113.25:443"])}' "$TT_ENDPOINT" >"$TT_RUN/add"
tt_profile_apply profile_add "$TT_RUN/add" || exit 30
jq '{name:"Second backup",endpoint:(.hostname="c.example")}' "$TT_ENDPOINT" >"$TT_RUN/add"
tt_profile_apply profile_add "$TT_RUN/add" || exit 31
jq '{enabled:true,primary:.active,backups:[.items[1].id,.items[2].id]}' "$TT_PROFILES" >"$TT_RUN/group"
tt_profile_apply profile_failover "$TT_RUN/group" || exit 32
jq '{id:.items[1].id}' "$TT_PROFILES" >"$TT_RUN/pick"
cp "$TT_PROFILES" "$TT_RUN/original"
tick() { printf '%s.0 0\\n' "$1" >"$TT_PROC/uptime"; tt_failover_tick; }
''' + body)
        self.assertNotIn('HOST_CALL', result.stderr)
        self.assertEqual(result.returncode, 0, result.stderr)
        return self.path / 'sandbox/tmp/trusttunnel'

    def test_paused_trial_and_reboot_recovery_restore_pair(self):
        run = self.scenario('''
: >"$TT_PAUSED"
tt_profile_apply profile_switch "$TT_RUN/pick" &&
tt_transaction_state | jq -e '.profile.before=="0000000000000001" and .paused and .phase=="trial"' >/dev/null &&
jq -e '.hostname=="b.example"' "$TT_ENDPOINT" >/dev/null &&
echo second-boot >"$TT_PROC/sys/kernel/random/boot_id" && tt_transaction_reconcile &&
cmp -s "$TT_RUN/original" "$TT_PROFILES" && [ -f "$TT_PAUSED" ] &&
jq -e '.hostname=="vpn.example.com"' "$TT_ENDPOINT" >/dev/null
''')
        self.assertFalse((run / 'events').exists())
        self.assertFalse(any('TXN' in name for name in self.state()['chains']))

    def test_confirm_switch_keeps_policy_primary_and_endpoint(self):
        self.scenario('''
cp "$TT_POLICY" "$TT_RUN/was"
tt_profile_apply profile_switch "$TT_RUN/pick" && tt_transaction_confirm "$TT_OP_ID" &&
cmp -s "$TT_POLICY" "$TT_RUN/was" &&
jq -e '.hostname=="b.example"' "$TT_ENDPOINT" >/dev/null &&
jq -e '.active==.items[1].id and .failover.primary==.items[0].id' "$TT_PROFILES" >/dev/null
''')
        self.assertEqual(self.state()['rules'][0][2], 'br1')

    def test_skips_pause_unready_transfer_and_journals(self):
        run = self.scenario('''
tt_probe_exit() { echo bad >>"$TT_RUN/probes"; return 1; }
touch "$TT_PAUSED"; tick 1000; rm "$TT_PAUSED"
touch "$TT_CONFIG/client-update-journal.json"; tick 1060; rm "$TT_CONFIG/client-update-journal.json"
mkdir "$TT_CONFIG/transaction"; tick 1120; rmdir "$TT_CONFIG/transaction"
mkdir "$TT_RUN/transfer"; touch "$TT_RUN/transfer/meta.json"; tick 1180; rm "$TT_RUN/transfer/meta.json"
tt_failover_ready() { return 1; }; tick 1240
''')
        self.assertFalse((run / 'probes').exists())
        self.assertFalse((run / 'events').exists())

    def test_automatic_trial_cannot_be_confirmed_manually(self):
        self.scenario('''
tt_profile_apply profile_switch "$TT_RUN/pick" automatic &&
! tt_transaction_confirm "$TT_OP_ID" &&
tt_transaction_reconcile && cmp -s "$TT_RUN/original" "$TT_PROFILES"
''')

    def test_switch_and_rollback_preserve_mixed_router_and_lan_guards(self):
        self.scenario('''
tt_preflight() { tt_router_prepare "$TT_ENDPOINT"; }
jq '.schema=4 | .networks[0].identity=("a"*64) | .include_router=true | .local_access=[]' "$TT_POLICY" >"$TT_RUN/mixed"
tt_transaction_apply policy "$TT_RUN/mixed" && tt_transaction_confirm "$TT_OP_ID" &&
tt_profile_apply profile_switch "$TT_RUN/pick" &&
iptables -t filter -C TTM4_OUT -d 203.0.113.25/32 -p tcp --dport 443 -j RETURN &&
! iptables -t filter -C TTM4_OUT -d 203.0.113.10/32 -p tcp --dport 443 -j RETURN &&
iptables -t filter -C FORWARD -j TTM4_FWD && tt_transaction_rollback &&
iptables -t filter -C TTM4_OUT -d 203.0.113.10/32 -p tcp --dport 443 -j RETURN &&
! iptables -t filter -C TTM4_OUT -d 203.0.113.25/32 -p tcp --dport 443 -j RETURN &&
iptables -t filter -C FORWARD -j TTM4_FWD
''')

    def test_failed_candidate_rolls_back_next_succeeds_and_cooldown(self):
        run = self.scenario('''
tt_probe_exit() {
    jq -r .hostname "$TT_ENDPOINT" >>"$TT_RUN/probes"
    jq -e '.hostname=="c.example"' "$TT_ENDPOINT" >/dev/null
}
tick 1000 && tick 1001 && tick 1060 && [ ! -f "$TT_RUN/events" ] &&
tick 1120 && cmp -s "$TT_RUN/original" "$TT_PROFILES" &&
jq -e '.state=="retry" and .tried==1' "$TT_RUN/failover.json" >/dev/null &&
tick 1180 && jq -e '.hostname=="c.example"' "$TT_ENDPOINT" >/dev/null &&
jq -e '.state=="switched"' "$TT_RUN/failover.json" >/dev/null &&
[ ! -d "$TT_CONFIG/transaction" ] || exit 70
tt_probe_exit() { return 1; }
tick 1240 && tick 1300 && tick 1360 && jq -e '.state=="cooldown"' "$TT_RUN/failover.json" >/dev/null
''')
        self.assertEqual((run / 'probes').read_text().splitlines(),
                         ['vpn.example.com']*3 + ['b.example', 'vpn.example.com', 'c.example'])
        self.assertEqual(len((run / 'events').read_text().splitlines()), 3)
        self.assertFalse(any('TXN' in name for name in self.state()['chains']))

    def test_monitor_ignores_indeterminate_samples_and_gaps(self):
        run = self.scenario('''
tt_probe_exit() { return 1; }
tick 1000; tick 1060
tt_probe_exit() { return 2; }
tick 1120
tt_probe_exit() { return 1; }
tick 1180; tick 1240; tick 1610
jq -e '.failures==1' "$TT_RUN/failover.json" >/dev/null
''')
        self.assertFalse((run / 'events').exists())
