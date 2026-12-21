"""Offline OUTPUT policy tests. No kernel, DNS, or external traffic."""
import json
import unittest
import test_network_executor as net
import test_transactions as txn

POLICY = dict(schema=4, router_only=True, networks=[], local_access=[],
              block_ipv6_bridge=False, table=871, priority=17100)
MARK = '0x08000000/0x08000000'


class RouterOnlyTests(unittest.TestCase):
    def setUp(self):
        net.ExecutorTests.setUp(self)
        save=self.path/'fakebin/iptables-save'
        save.write_text('#!/bin/sh\necho "*mangle"\necho COMMIT\n')
        save.chmod(0o755)

    execute = net.ExecutorTests.execute
    state = net.ExecutorTests.state
    run_case = txn.TransactionTests.run_case

    def router(self, body):
        return self.execute(f"""echo '{json.dumps(POLICY)}' >"$TT_POLICY"
cp "$TT_BASE/../examples/endpoint.example.json" "$TT_ENDPOINT"
{body}""")

    def test_legacy_exclusive_schema(self):
        for changes in (dict(router_only=False), dict(router_only=1), dict(schema=3),
                        dict(block_ipv6_bridge=True), dict(ports=[dict(interface='eth1',lan_if='br0',identity='a'*64)]),
                        dict(networks=[dict(lan_if='br0',identity='a'*64,sources=['10.0.0.0/8'])]),
                        dict(local_access=[dict(lan_if='br0',identity='a'*64,destination='10.0.0.0/8')])):
            r=self.execute(f"""echo '{json.dumps(POLICY|changes)}' >"$TT_POLICY"
tt_validate policy "$TT_POLICY" """)
            self.assertNotEqual(r.returncode,0,changes)

    def test_shared_schema_requires_explicit_client_ipv6_ack(self):
        for changes in (dict(include_router=False),dict(include_router=1),dict(router_only=True),
                        dict(block_ipv6_bridge=True),dict(networks=[dict(lan_if='br1',
                             identity='a'*64,sources=['192.168.50.0/24'])]),
                        dict(ports=[dict(interface='eth1',lan_if='br0',identity='a'*64)])):
            policy=dict(POLICY,include_router=True)
            del policy['router_only']
            r=self.execute(f"""echo '{json.dumps(policy|changes)}' >"$TT_POLICY"
tt_validate policy "$TT_POLICY" """)
            self.assertNotEqual(r.returncode,0,changes)

    def test_router_and_all_32_client_addresses_have_separate_slots(self):
        sources=[f'192.168.50.{i}/32' for i in range(1,33)]
        policy=dict(schema=4,include_router=True,networks=[
            dict(lan_if="br1",sources=sources,identity="a"*64)],local_access=[],
            block_ipv6_bridge=True,table=871,priority=17100)
        r=self.execute(f"""echo '{json.dumps(policy)}' >"$TT_POLICY"
tt_plan guard "$TT_POLICY" """)
        self.assertEqual(r.returncode,0,r.stderr)
        plan=json.loads(r.stdout)
        self.assertEqual([op['priority'] for op in plan if op['op']=='rule'],list(range(17100,17132)))
        self.assertEqual(sum(op['op']=='router-rule' for op in plan),1)
        self.assertEqual(sum('prohibit' in op.get('argv',[]) for op in plan),1)

    def test_router_priority_reserved_before_claim(self):
        r=self.router('ip -4 rule add pref 17133 from 10.1.0.0/16 iif br0 lookup 200 && tt_claim_resources')
        self.assertNotEqual(r.returncode,0)
        self.assertFalse((self.path/'sandbox/tmp/trusttunnel/resources-owned').exists())
        self.assertEqual(self.state()['rules'],[['17133','10.1.0.0/16','br0','200']])

    def test_add_and_remove_router_keeps_forwarding_policy(self):
        r=self.run_case("""jq '.schema=4 | .networks[0].identity=("a"*64) | .include_router=true | .local_access=[]' "$TT_POLICY" >"$TT_RUN/mixed.json"
tt_router_prepare "$TT_ENDPOINT" && tt_transaction_apply policy "$TT_RUN/mixed.json" &&
iptables -t filter -C OUTPUT -j TTM4_OUT && iptables -t filter -C FORWARD -j TTM4_FWD &&
iptables -t filter -C TTM4_TXN -i br1 -s 192.168.50.0/24 -j RETURN &&
! iptables -t filter -C OUTPUT -j TTM4_TXNO &&
tt_transaction_rollback""")
        self.assertEqual(r.returncode,0,r.stderr)
        state=self.state()
        self.assertEqual(len(state['rules']),1)
        self.assertEqual(state['rules'][0][2],'br1')
        self.assertFalse(any('TXN' in k or 'TTM4_OUT' in k for k in state['chains']))

    def test_router_only_pause_refresh_and_disable(self):
        r=self.router('''tt_router_prepare "$TT_ENDPOINT" && tt_render_runtime &&
tt_claim_resources && tt_run_plan guard "$TT_POLICY" && tt_run_plan up "$TT_POLICY" &&
tt_run_plan guard "$TT_POLICY" && tt_run_plan down "$TT_POLICY"''')
        self.assertEqual(r.returncode,0,r.stderr)
        state=self.state()
        self.assertEqual(set(state['routes']),{'871:32760'})
        self.assertEqual(state['rules'],[['17133','fwmark=0x08000000/0x08000000','lo','871']])
        calls=[json.loads(line) for line in (self.path/'net/calls.jsonl').read_text().splitlines()]
        edits=[call['argv'][2] for call in calls if call['program']=='ip' and
               call['argv'][:2]==['-4','rule'] and call['argv'][2] in ('add','del')]
        self.assertEqual(edits,['add'], 'a periodic refresh must not temporarily remove the route')
        chains=state['chains']
        self.assertFalse(any('FORWARD' in key or 'PREROUTING' in key for key in chains))
        self.assertEqual(chains['iptables:mangle:OUTPUT'],[['-j','TTM4_RMARK']])
        self.assertEqual(chains['iptables:mangle:POSTROUTING'],[['-j','TTM4_RPOST']])
        self.assertEqual(chains['iptables:mangle:TTM4_RPOST'],
                         [['-m','mark','--mark',MARK,'-m','conntrack','--ctdir','REPLY','-j','RETURN'],
                          ['-m','mark','--mark',MARK,'-m','addrtype','--src-type','LOCAL','!','-o','tt0','-j','DROP']])
        self.assertEqual(chains['ip6tables:filter:TTM6_OUT'][-1],['-j','REJECT'])
        self.assertEqual(chains['iptables:filter:TTM4_OUT'][-1],['-j','REJECT'])
        for key in ('iptables:mangle:TTM4_RMARK','iptables:filter:TTM4_OUT'):
            self.assertIn(['-d','203.0.113.10/32','-p','tcp','--dport','443','-j','RETURN'],chains[key])
            self.assertIn(['-o','br+','-j','RETURN'],chains[key])
        r=self.router('tt_disarm')
        self.assertEqual(r.returncode,0,r.stderr)
        self.assertEqual(self.state()['rules'],[])
        self.assertFalse(any('TTM' in key for key in self.state()['chains']))

    def test_output_uses_mark_before_final_interface_is_known(self):
        # On Merlin 4.1 filter OUTPUT still sees the initial WAN device.
        # Requiring -o tt0 here blocked the marked SYN and DNS in alpha.20.
        r=self.router('tt_plan guard "$TT_POLICY"')
        self.assertEqual(r.returncode,0,r.stderr)
        plan=json.loads(r.stdout)
        rules=[line.split() for op in plan for line in op.get('stdin','').splitlines() if line.startswith('-A ')]
        out=[line[2:] for line in rules if line[1]=='TTM4_OUT']
        self.assertEqual(out[-2:], [['-m','mark','--mark',MARK,'-j','RETURN'],['-j','REJECT']])
        self.assertIn(['-A','TTM4_RMARK','-j','MARK','--set-xmark',MARK],rules)
        self.assertIn(['-A','TTM4_RPOST','-m','mark','--mark',MARK,'-m','addrtype','--src-type','LOCAL','!','-o','tt0','-j','DROP'],rules)
        jumps=[op['chain'] for op in plan if op['op']=='jump']
        self.assertLess(jumps.index('TTM4_RPOST'),jumps.index('TTM4_OUT'))
        self.assertLess(jumps.index('TTM4_RPOST'),jumps.index('TTM4_RMARK'))
        r=self.router('tt_plan disarm "$TT_POLICY"')
        self.assertEqual(r.returncode,0,r.stderr)
        detach=[op['chain'] for op in json.loads(r.stdout) if op['op']=='detach']
        self.assertEqual(detach[-1],'TTM4_RPOST')

    def test_forwarded_reply_with_same_mark_cannot_hit_router_drop_or_nat(self):
        # The firmware also sets this bit on forwarded WAN responses.
        mixed=dict(schema=4,include_router=True,networks=[
            dict(lan_if='br1',identity='a'*64,sources=['192.168.50.2/32'])],
            local_access=[],block_ipv6_bridge=True,table=871,priority=17100)
        for policy in (POLICY,mixed):
            r=self.execute(f"""echo '{json.dumps(policy)}' >"$TT_POLICY"
tt_plan guard "$TT_POLICY" """)
            self.assertEqual(r.returncode,0,r.stderr)
            rules=[line.split() for op in json.loads(r.stdout) for line in op.get('stdin','').splitlines()
                   if line.startswith(('-A TTM4_RPOST ','-A TTM4_RNAT '))]
            self.assertEqual([rule[-1] for rule in rules],['RETURN','DROP','MASQUERADE'])
            self.assertIn('--ctdir REPLY',' '.join(rules[0]))
            for rule in rules[1:]:
                self.assertIn('-m addrtype --src-type LOCAL',' '.join(rule))
                self.assertIn(MARK,rule)

    def test_bootstrap_scope_and_removal_after_sync_and_peer_resolution(self):
        r=self.router('''tt_nvram_get() { printf '%s\\n' "$ready"; }
tt_router_wan_resolvers() { printf '%s\\n' '["192.0.2.53"]'; }
ip() { printf '%s\\n' "$routes"; }
routes='default via 192.0.2.1 dev eth0'
ready=0; TT_ROOT= tt_router_bootstrap null
ready=1; TT_ROOT= tt_router_bootstrap null
TT_ROOT= tt_router_bootstrap '{"ip":"203.0.113.10"}'
ready=0; routes=$(printf '%s\\n' "$routes" 'default via 192.0.2.2 dev eth5')
TT_ROOT= tt_router_bootstrap null
tt_router_bootstrap null''')
        self.assertEqual(r.returncode,0,r.stderr)
        cold=dict(wan='eth0',dns=['192.0.2.53'],ntp=True)
        self.assertEqual([json.loads(line) for line in r.stdout.splitlines()],
                         [cold,cold|{'ntp':False},None,None,None])

    def test_bootstrap_keeps_dns_and_time_out_of_router_mark_only_while_needed(self):
        r=self.router('''tt_router_bootstrap() { printf '%s\\n' "$boot"; }
boot='{"wan":"eth0","dns":["192.0.2.53"],"ntp":true}'
tt_claim_resources && tt_run_plan guard "$TT_POLICY" || exit 1
for slot in 'filter TTM4_OUT' 'mangle TTM4_RMARK'; do
    set -- $slot
    iptables -t "$1" -C "$2" -o eth0 -d 192.0.2.53/32 -p udp --dport 53 -j RETURN &&
    iptables -t "$1" -C "$2" -o eth0 -d 192.0.2.53/32 -p tcp --dport 53 -j RETURN &&
    iptables -t "$1" -C "$2" -o eth0 -p udp --dport 123 -j RETURN &&
    ! iptables -t "$1" -C "$2" -o eth0 -p udp --dport 53 -j RETURN || exit 2
done
boot=null
tt_router_prepare "$TT_ENDPOINT" && tt_run_plan guard "$TT_POLICY" &&
! iptables -t filter -C TTM4_OUT -o eth0 -p udp --dport 123 -j RETURN &&
! iptables -t mangle -C TTM4_RMARK -o eth0 -d 192.0.2.53/32 -p udp --dport 53 -j RETURN &&
iptables -t filter -C TTM4_OUT -j REJECT''')
        self.assertEqual(r.returncode,0,r.stderr)

    def test_retry_installs_newly_resolved_peer_before_spawn(self):
        r=self.router('''. "$TT_BASE/lib/service.sh"
tt_preflight() { tt_router_prepare "$TT_ENDPOINT"; }
tt_spawn() {
    iptables -t filter -C TTM4_OUT -d 203.0.113.10/32 -p tcp --dport 443 -j RETURN
}
tt_claim_resources && tt_run_plan guard "$TT_POLICY" &&
! iptables -t filter -C TTM4_OUT -d 203.0.113.10/32 -p tcp --dport 443 -j RETURN &&
tt_retry_client''')
        self.assertEqual(r.returncode,0,r.stderr)

    def test_recover_after_boot_resolves_old_peer_inside_quarantine(self):
        r=self.run_case(f"""echo '{json.dumps(POLICY)}' >"$TT_RUN/router.json"
tt_router_prepare "$TT_ENDPOINT" && tt_transaction_apply policy "$TT_RUN/router.json" &&
tt_transaction_confirm "$TT_OP_ID" && tt_transaction_apply policy "$TT_RUN/candidate.json" || exit 2
rm -f "$TT_OWNED" "$TT_RUNTIME_POLICY" "$TT_RUN/transaction-owned" \\
    "$(tt_router_cache "$TT_ENDPOINT")" "$TT_MOCK_NET/state.json"
tt_router_bootstrap() {{ printf '%s\\n' '{{"wan":"eth0","dns":["192.0.2.53"],"ntp":true}}'; }}
tt_router_prepare() (
    iptables -t filter -C TTM4_TXNO -o eth0 -d 192.0.2.53/32 -p udp --dport 53 -j RETURN &&
    iptables -t filter -C TTM4_TXNO -o eth0 -p udp --dport 123 -j RETURN &&
    . "$TT_BASE/lib/router.sh" && tt_router_prepare "$1"
)
tt_spawn() {{
    iptables -t filter -C TTM4_TXNO -d 203.0.113.10/32 -p tcp --dport 443 -j RETURN &&
    iptables -t filter -C TTM4_OUT -d 203.0.113.10/32 -p tcp --dport 443 -j RETURN
}}
tt_transaction_rollback && tt_router_selected "$TT_POLICY" &&
test ! -e "$TT_CONFIG/transaction" &&
! iptables -t filter -C OUTPUT -j TTM4_TXNO &&
iptables -t filter -C OUTPUT -j TTM4_OUT""")
        self.assertEqual(r.returncode,0,r.stderr)

    def test_egress_guard_is_owned_and_required(self):
        r=self.router('iptables -t mangle -N TTM4_RPOST && tt_claim_resources')
        self.assertNotEqual(r.returncode,0)
        self.assertFalse((self.path/'sandbox/tmp/trusttunnel/resources-owned').exists())

    def test_egress_hook_failure_stops_before_marking(self):
        r=self.router('''tt_claim_resources || exit 2
export TT_MOCK_FAIL="-I POSTROUTING 1 -j TTM4_RPOST"
tt_run_plan guard "$TT_POLICY"''')
        self.assertEqual(r.returncode,1)
        self.assertIn('iptables:mangle:TTM4_RPOST',self.state()['chains'])
        self.assertNotIn('iptables:mangle:TTM4_RMARK',self.state()['chains'])
        self.assertNotIn('iptables:filter:TTM4_OUT',self.state()['chains'])

    def test_missing_egress_drop_is_reported_and_repaired(self):
        r=self.router('''. "$TT_BASE/lib/diagnostics.sh"
: >"$TT_ENABLED"
tt_router_prepare "$TT_ENDPOINT" && tt_claim_resources && tt_run_plan guard "$TT_POLICY" &&
TT_ROOT= tt_guard_state &&
iptables -t mangle -F TTM4_RPOST && TT_ROOT= tt_guard_state &&
tt_run_plan guard "$TT_POLICY" && TT_ROOT= tt_guard_state &&
iptables -t mangle -D POSTROUTING -j TTM4_RPOST && TT_ROOT= tt_guard_state''')
        self.assertEqual(r.returncode,0,r.stderr)
        self.assertEqual(r.stdout.splitlines(), ['installed_unverified','incomplete','installed_unverified','incomplete'])

    def test_foreign_priority_on_refresh_is_preserved(self):
        r=self.router('''tt_claim_resources &&
ip -4 rule add pref 17133 from 10.1.0.0/16 iif br0 lookup 200 &&
tt_run_plan guard "$TT_POLICY"''')
        self.assertNotEqual(r.returncode,0)
        self.assertIn('priority conflict',r.stderr)
        self.assertEqual(self.state()['rules'],[['17133','10.1.0.0/16','br0','200']])

    def test_conflicting_output_chain_never_adopted(self):
        r=self.router('iptables -t mangle -N TTM4_RMARK && tt_claim_resources')
        self.assertNotEqual(r.returncode,0)
        self.assertFalse((self.path/'sandbox/tmp/trusttunnel/resources-owned').exists())

    def test_unresolved_host_and_direct_exclusions_refused(self):
        for change in ('.addresses=["vpn.example.com:443"]','.exclusions=["example.org"]'):
            r=self.router(f"""jq '{change}' "$TT_ENDPOINT" >"$TT_RUN/test.json"
tt_router_prepare "$TT_RUN/test.json" """)
            self.assertNotEqual(r.returncode,0)

    def test_hostname_pin_matches_private_render_and_http3_guard(self):
        r=self.router('''jq '.addresses=["vpn.example.com:8443"] | .protocol="http3"' "$TT_ENDPOINT" >"$TT_RUN/profile"
TT_ENDPOINT=$TT_RUN/profile
timeout() { printf '%s\\n' 'Server: resolver' 'Address 1: 192.0.2.1' 'Name: vpn.example.com' 'Address 1: 203.0.113.70'; }
TT_ROOT= tt_router_check || exit 1
tt_render_runtime && grep -Fq 'addresses = ["203.0.113.70:8443"]' "$TT_RUN/client.toml" &&
jq -e '.addresses==["vpn.example.com:8443"]' "$TT_ENDPOINT" >/dev/null &&
tt_plan guard "$TT_POLICY" runtime | grep -q '203.0.113.70/32 -p udp --dport 8443' &&
tt_plan guard "$TT_POLICY" ''')
        self.assertEqual(r.returncode,0,r.stderr)
        self.assertNotIn('203.0.113.70',r.stdout)

    def test_foreign_fwmark_refused(self):
        r=self.router('''ip -4 rule add pref 17132 fwmark 0x08000000/0x08000000 iif lo lookup 100 && tt_router_check''')
        self.assertNotEqual(r.returncode,0)

    def test_router_trial_and_rollback(self):
        r=self.run_case(f"""echo '{json.dumps(POLICY)}' >"$TT_RUN/candidate.json"
tt_router_prepare "$TT_ENDPOINT" && tt_transaction_apply policy "$TT_RUN/candidate.json" &&
iptables -t filter -C OUTPUT -j TTM4_OUT &&
iptables -t filter -C TTM4_TXN -i br1 -s 192.168.50.0/24 -j REJECT &&
tt_transaction_rollback""")
        self.assertEqual(r.returncode,0,r.stderr)
        self.assertEqual(self.state()['rules'][0][2],'br1')
        self.assertFalse(any('TXN' in k or 'TTM4_OUT' in k for k in self.state()['chains']))

    def test_router_removed_only_on_confirmation(self):
        r=self.run_case(f"""echo '{json.dumps(POLICY)}' >"$TT_RUN/router.json"
tt_router_prepare "$TT_ENDPOINT" && tt_transaction_apply policy "$TT_RUN/router.json" &&
tt_transaction_confirm "$TT_OP_ID" && tt_transaction_apply policy "$TT_RUN/candidate.json" &&
iptables -t filter -C OUTPUT -j TTM4_TXNO &&
! iptables -t filter -C TTM4_TXNO -m mark --mark 0x08000000/0x08000000 -j RETURN &&
iptables -t filter -C TTM4_TXNO -j REJECT &&
ip6tables -t filter -C OUTPUT -j TTM6_TXNO &&
tt_transaction_confirm "$TT_OP_ID" """)
        self.assertEqual(r.returncode,0,r.stderr)
        self.assertEqual(self.state()['rules'][0][2],'br2')
        self.assertFalse(any('TXN' in k for k in self.state()['chains']))
