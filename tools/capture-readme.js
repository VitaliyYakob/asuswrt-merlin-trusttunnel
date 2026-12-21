#!/usr/bin/env node
'use strict';
// Public screenshots rendered from the actual UI, with offline demonstration data.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
const target = path.join(root, 'docs', 'images');
(async () => {
    fs.mkdirSync(target, {recursive: true});
    const browser = await chromium.launch({headless: true});
    const context = await browser.newContext({viewport: {width: 1280, height: 1200}, offline: true, locale: 'ru-RU', timezoneId:'UTC', reducedMotion: 'reduce'});
    await context.route('**/*', route => route.abort());
    const page = await context.newPage(), errors = [], requests = [];
    async function capture(name) {
        await page.mouse.move(1,1);
        const panel = page.locator('#ttm-app');
        assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        assert.ok(await panel.locator('input[type="password"], #ttm-link').evaluateAll(fields => fields.every(field => !field.value)));
        await panel.screenshot({animations:'disabled', caret:'hide', path:path.join(target,name+'.png')});
    }
    page.on('pageerror', error => errors.push(String(error)));
    page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
    try {
        const html = fs.readFileSync(path.join(root, 'preview/index.html'), 'utf8');
        await page.setContent(html, {waitUntil: 'load'});
        await page.evaluate(() => {
            const demo = window.TTM_PREVIEW;
            demo.client_updates.installed.version='1.3.0';
            demo.diagnostics.guard='installed_unverified';
            demo.operations=['profile_check','profile_add','start'].map((action,i) => ({
                action, state:'succeeded', code:'completed', updated_at:demo.timestamp-[60,600,2655][i]
            }));
            Object.assign(demo, {
                state: 'tun_ready_unverified', enabled: true, process_running: true, interface_up: true,
                rx_bytes: 1331439862, tx_bytes: 90701824, client_uptime_seconds: 2655,
                traffic_observation: {state: 'traffic_observed', rules_checked: true, interval_seconds: 60,
                    checked_at: demo.timestamp, received_packets: 218, sent_packets: 165}
            });
            demo.clients.push({name: 'Планшет', ip: '192.168.51.12', wireless: [{lan_if: 'br1', ssid: 'Guest 1'}]});
            demo.policy.schema=4;
            demo.policy.networks[0].sources=['192.168.51.10/32','192.168.51.12/32'];
            demo.policy.ports=[demo.ports[3]];
            demo.endpoint.exclusions=['example.org','198.51.100.0/24'];
            demo.revision='1111111111111111';
            window.done_validating();
        });
        const demo=await page.evaluate(() => window.TTM_PREVIEW);
        assert.deepEqual(demo.profiles.items.map(p=>p.hostname),['vpn.example.com','de.example.com','fi.example.com']);
        assert.deepEqual(demo.discovered_networks.flatMap(n=>n.ssids),['Home','Guest 1','Guest 2','Guest 3']);
        assert.deepEqual(demo.clients.map(c=>c.name),['Ноутбук','Телефон','Планшет']);
        await capture('overview');
        await page.getByRole('tab', {name: 'Подключение', exact: true}).click();
        await page.locator('#ttm-profile-editor > summary').click();
        await capture('connection');
        await page.locator('#ttm-profile-editor > summary').click();
        await page.evaluate(() => {
            const demo = window.TTM_PREVIEW, book = demo.profiles;
            book.failover.enabled = true;
            book.failover.backups = book.items.slice(1).map(profile => profile.id);
            book.monitor = {state:'ok',checked_at:demo.timestamp};
            window.done_validating();
        });
        await page.locator('#ttm-failover > summary').click();
        await capture('failover');
        await page.locator('#ttm-failover > summary').click();
        await page.getByRole('tab', {name:/^Сети/}).click();
        await capture('networks');
        await page.getByRole('tab', {name:'Диагностика'}).click();
        await capture('diagnostics');
        await page.getByRole('tab', {name:'Обзор'}).click();
        await page.evaluate(state => {
            const book=state.profiles, [from,to]=book.items;
            book.active=to.id;
            state.hostname=to.hostname;
            state.endpoint.settings.protocol=to.protocol;
            state.transaction={phase:'trial',id:'4444444444444444',remaining_seconds:165,
                profile:{before:from.id,after:to.id,automatic:false}};
            window.TTM_PREVIEW=state;
            window.done_validating();
        }, demo);
        await page.locator('#ttm-confirm').waitFor();
        await capture('switch');
        await page.evaluate(state => {
            state.profiles.items=state.profiles.items.slice(0,1);
            state.profiles.failover.backups=[];
            state.revision='2222222222222222';
            window.TTM_PREVIEW=state;
            window.done_validating();
        },demo);
        await page.getByRole('tab', {name:'Подключение',exact:true}).click();
        await page.getByRole('button', {name:'Добавить профиль'}).click();
        await page.locator('#ttm-new-name').fill('Франкфурт');
        await page.locator('#ttm-tab-link').click();
        await capture('add-profile');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
        assert.deepEqual(errors, []);
        assert.deepEqual(requests, []);
        console.log('Public UI screenshots: actual offline UI, synthetic data only, no HTTP requests/errors.');
    } finally {
        await context.close();
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
