'use strict';
// Browser -> native encrypted events -> BusyBox/OpenSSL/jq. Synthetic HTTPS,
// process and firewall. Never sends a packet or runs a real VPN client.
const assert=require('node:assert/strict'), fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {spawnSync}=require('node:child_process'), {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'), tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ttm-profiles-'));
const html=fs.readFileSync(path.join(root,'preview/index.html'),'utf8').replace(/window\.TTM_PREVIEW=.*?;<\/script>/s,'</script>');
const run=path.join(tmp,'tmp/trusttunnel');
const shell=[
    '. "$TT_BASE/lib/common.sh"', '. "$TT_BASE/lib/config.sh"', '. "$TT_BASE/lib/service.sh"',
    '. "$TT_BASE/lib/transaction.sh"', '. "$TT_BASE/lib/transfer.sh"',
    'tt_lock || exit 90',
    'tt_live() { return 0; }; tt_preflight() { :; }; tt_claim_resources() { :; }',
    'tt_run_plan() { :; }; tt_transaction_guard() { :; }; tt_rpf_loose() { :; }; tt_rpf_prune() { :; }',
    'tt_spawn() { :; }; tt_stop_process() { :; }; tt_pid_matches() { return 1; }',
    'iptables() { return 1; }; ip6tables() { return 1; }; ip() { return 1; }; curl() { exit 91; }',
    'tt_probe_exit() { return 0; }; tt_probe_server() { return 1; }',
    'tt_read_status_details() { echo \'{"available":true}\'; }',
    'if [ "$1" = init ]; then',
    '  mkdir -p "$TT_PROC/sys/kernel/random"; echo test-boot >"$TT_PROC/sys/kernel/random/boot_id"; echo "100.0 0" >"$TT_PROC/uptime"',
    '  tt_import endpoint "$TT_BASE/../examples/endpoint.example.json" && tt_import policy "$TT_BASE/../examples/policy.example.json" || exit 92',
    '  touch "$TT_ENABLED"',
    'else tt_wire_dispatch "$1" || exit 93; fi',
    'case "$1" in ttm_begin_*|ttm_part_*) :;; *) tt_status >"$TT_RUN/status.json";; esac'
].join('\n');
function event(cmd) {
    const r=spawnSync('busybox',['ash','-c',shell,'mock',cmd],{env:{...process.env,TT_BASE:path.join(root,'addon'),TT_ROOT:tmp},encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);
}
function getStatus() {
    const state=JSON.parse(fs.readFileSync(path.join(run,'status.json')));
    Object.assign(state,{state:'tun_ready_unverified',process_running:true,interface_up:true,timestamp:Math.floor(Date.now()/1000)});
    return state;
}
(async()=>{
    let browser;
    try {
        event('init');
        browser=await chromium.launch({headless:true,...(process.env.TTM_CHROMIUM_PATH?{executablePath:process.env.TTM_CHROMIUM_PATH}:{})});
        const context=await browser.newContext(), page=await context.newPage(), requests=[], errors=[];
        page.on('pageerror',e=>errors.push(String(e)));
        page.on('dialog',d=>d.accept());
        await page.addInitScript(()=>{
            const timer=window.setTimeout.bind(window);
            window.setTimeout=(fn,ms,...rest)=>timer(fn,ms===1000?20:ms,...rest);
        });
        const endpoint={...JSON.parse(fs.readFileSync(path.join(root,'examples/endpoint.example.json'))),
            hostname:'second.example',password:'SYNTHETIC-only-private',username:'SYNTHETIC-account',
            dns_upstreams:['tls://resolver.example'],exclusions:['ignored.example']};
        await context.route('**/*',async route=>{
            const req=route.request(), url=new URL(req.url());
            if(url.origin!=='https://router.invalid') return route.abort();
            if(url.pathname==='/user1.asp') return route.fulfill({contentType:'text/html',body:html});
            if(url.pathname.endsWith('/status.json')) return route.fulfill({json:getStatus()});
            if(url.pathname.endsWith('/transfer.json')) return route.fulfill({json:JSON.parse(fs.readFileSync(path.join(run,'transfer.json')))});
            if(url.pathname!=='/start_apply.htm') return route.abort();
            const form=new URLSearchParams(req.postData()), cmd=form.get('action_script');
            assert.ok(!form.has('amng_custom') && /^start_ttm_[a-z0-9_]+$/.test(cmd) && cmd.length<=127);
            requests.push(req.postData());
            event(cmd.slice(6));
            return route.fulfill({body:'queued'});
        });
        const field=id=>page.locator('#ttm-'+id);
        const tab=name=>page.getByRole('tab',{name,exact:true}).click();
        const done=async()=>page.waitForFunction(()=>document.getElementById('ttm-operation-progress').hidden &&
            document.getElementById('ttm-check-operation').hidden && !document.getElementById('ttm-profile-add').disabled);
        await page.goto('https://router.invalid/user1.asp');
        await tab('Подключение');
        await field('profile-add').click();
        await field('new-name').fill('Хельсинки');
        await field('file').setInputFiles({name:'demo.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(endpoint))});
        await page.waitForFunction(()=>document.getElementById('ttm-password').value.length>0);
        await field('replace-connection').locator('summary').first().click();
        await field('replace-connection').locator('summary').first().click();
        assert.equal(await field('new-name').inputValue(),'Хельсинки');
        await field('save-endpoint').click();
        await field('profile-list').getByText('Хельсинки').waitFor();
        await done();
        assert.equal(await field('password').inputValue(),'');
        const initial=getStatus(), [old,peer]=initial.profiles.items;
        assert.equal(initial.profiles.active,old.id);
        assert.deepEqual(initial.endpoint.exclusions,[]);
        assert.equal(initial.transaction,null);
        const n=requests.length;
        await page.getByRole('radio',{name:'Хельсинки'}).check();
        await tab('Обзор');
        assert.equal(await field('quick-profile').inputValue(),peer.id);
        assert.equal(requests.length,n);
        await field('quick-switch').click();
        await field('confirm').waitFor();
        assert.equal(getStatus().profiles.active,peer.id);
        assert.deepEqual(getStatus().policy,initial.policy);
        assert.match(await field('trial-title').innerText(),/Профиль 1 → Хельсинки/);
        assert.equal(await field('quick-switch').isDisabled(),true);
        await field('trial-check').click();
        await page.waitForFunction(()=>document.getElementById('ttm-message').innerText.includes('HTTPS через VPN работает'));
        assert.equal(getStatus().transaction.profile.after,peer.id);
        await field('rollback').click();
        await field('transaction').waitFor({state:'hidden'});
        await done();
        assert.equal(getStatus().profiles.active,old.id);
        await tab('Подключение');
        await field('profile-check').click(); await done();
        assert.match(await field('probe-result').innerText(),/HTTPS через VPN работает/);
        await page.getByRole('radio',{name:'Хельсинки'}).check();
        await field('profile-check').click(); await done();
        assert.match(await field('probe-result').innerText(),/Нет ответа HTTPS/);
        await field('profile-editor').locator('summary').click();
        await field('profile-name').fill('Отмена');
        await field('profile-undo').click();
        assert.equal(await field('profile-name').inputValue(),'Хельсинки');
        await field('profile-name').fill('Резерв');
        await field('profile-rename').click(); await done();
        assert.equal(getStatus().profiles.items[1].name,'Резерв');
        await field('setting-mtu').fill('1410');
        await field('save-settings').click(); await done();
        assert.equal(getStatus().profiles.items[1].mtu,1410);
        assert.equal(getStatus().endpoint.settings.mtu,1350);
        await field('failover').locator('summary').click();
        await field('auto-enabled').check();
        await field('order-1').selectOption(old.id);
        await field('save-failover').click();
        assert.match(await field('message').innerText(),/разные профили/);
        await field('order-1').selectOption(peer.id);
        await field('save-failover').click(); await done();
        assert.deepEqual(getStatus().profiles.failover,{primary:old.id,backups:[peer.id],enabled:true});
        assert.equal(await field('profile-delete').isDisabled(),true);
        await field('profile-switch').click(); await field('confirm').waitFor();
        await field('confirm').click(); await field('transaction').waitFor({state:'hidden'}); await done();
        assert.equal(getStatus().profiles.active,peer.id);
        assert.equal(getStatus().endpoint.settings.mtu,1410);
        assert.equal(getStatus().profiles.failover.primary,old.id);
        await page.setViewportSize({width:390,height:900});
        for (const name of ['Подключение','Обзор']) {
            await tab(name);
            assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        }
        assert.deepEqual(errors,[]);
        const exposed=JSON.stringify([requests,getStatus()]);
        for (const secret of [endpoint.username,endpoint.password,endpoint.dns_upstreams[0]]) assert.ok(!exposed.includes(secret));
        console.log('PASS: encrypted profile add, selection, quick trial, rollback, scoped probes, inactive settings, backup order, confirm, mobile layout. Offline shell, simulated network.');
    } finally {
        if (browser) await browser.close();
        fs.rmSync(tmp,{recursive:true,force:true});
    }
})().catch(e=>{console.error(e);process.exitCode=1;});
