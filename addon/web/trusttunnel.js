/* Native Merlin control. Secrets leave memory only on explicit encrypted save/export. */
(function (root) {
    'use strict';
    var api = {}, latest = null, initialized = false, lastSeen = 0, rowIndex = 0, pending = false, statusNotice = false;
    var networkModels = new WeakMap(), importedDns = null, dirty = {}, editRevision = null, policyRevision = null;
    var activeAction = null, unresolvedOperation = null, profileConfigured = null, lastMetrics = null, lastCpu = '—', routerTime = null, routerTimeSeen = 0;
    var statusRequest=null, statusReachable=true;
    function queueBlocked() {
        return !!latest && statusFresh(latest) && (latest.diagnostics||{}).firmware_queue==='samba_wait';
    }
    function isLookup(op) { return !!op && (op.action==='check_updates' || op.action==='profile_check'); }
    function stopRefresh() {
        if (!statusRequest) return;
        var request=statusRequest;
        statusRequest=null;
        request.abort();
    }
    function ipv4(s) {
        if (typeof s !== 'string' || !/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(s)) return null;
        var a = s.split('.').map(Number);
        return a.every(function (x) { return x <= 255; }) ? a : null;
    }
    function validCidr(s) {
        var parts = s.split('/'), a = ipv4(parts[0]);
        if (!a || parts.length !== 2 || !/^(0|[1-9]\d?)$/.test(parts[1])) return false;
        var n = Number(parts[1]), size = Math.pow(2, 32 - n);
        return n <= 32 && ((a[0] === 10 && n >= 8) || (a[0] === 172 && a[1] >= 16 && a[1] <= 31 && n >= 12) ||
            (a[0] === 192 && a[1] === 168 && n >= 16)) &&
            (a[0] * 16777216 + a[1] * 65536 + a[2] * 256 + a[3]) % size === 0;
    }
    function contains(cidr,address) {
        if (!validCidr(cidr)||!ipv4(address)) return false;
        function number(s) { return ipv4(s).reduce(function (a,n) { return a*256+n; },0); }
        var parts=cidr.split('/'), start=number(parts[0]); return number(address)>=start && number(address)<start+Math.pow(2,32-Number(parts[1]));
    }
    function clientsForSsid(clients, network, ssid) {
        return (clients||[]).filter(function (client) {
            if (!(network.sources||[]).some(function (source) { return contains(source,client.ip); })) return false;
            if (!ssid) return true;
            var associations=Array.isArray(client.wireless)?client.wireless:[];
            var bindings=new Set(associations.map(function (w) { return JSON.stringify([w.lan_if,w.ssid]); }));
            return bindings.size===1 && associations.some(function (w) { return w.lan_if===network.lan_if && w.ssid===ssid; });
        });
    }
    function policyFromNetworks(rows, acknowledge, ports) {
        var total = 0, seen = [], networks = rows.filter(function (row) { return row.selected !== false; }).map(function (row) {
            var lan = row.lan_if.trim(), cidrs = Array.isArray(row.sources) ? row.sources : row.sources.trim().split(/[\s,;]+/).filter(Boolean);
            if (!/^br[0-9]+(?:\.[0-9]+)?$/.test(lan) || lan.length > 15) throw new Error('Не удалось определить сетевой интерфейс. Обновите страницу.');
            if (seen.indexOf(lan) >= 0) throw new Error('Одна сеть указана несколько раз. Объедините её подсети.');
            seen.push(lan);
            if (!cidrs.length || cidrs.some(function (s) { return !validCidr(s); })) throw new Error('Укажите корректные частные IPv4-подсети, например 192.168.50.0/24, или адреса /32.');
            if (new Set(cidrs).size !== cidrs.length) throw new Error('В сети есть повторяющиеся подсети.');
            total += cidrs.length;
            return {lan_if: lan, sources: cidrs};
        });
        if ((!networks.length && !(ports||[]).length) || networks.length > 16 || total > 32) throw new Error('Выберите роутер, сеть, устройство или LAN-порт. Допустимо до 16 сетей и 32 адресов или подсетей.');
        if (!acknowledge) throw new Error('Подтвердите блокировку IPv6 в выбранных сетях.');
        return {schema: 3, networks: networks, block_ipv6_bridge: true, table: 871, priority: 17100};
    }
    function makeEnvelope(settings, policy) {
        // Only construct an allowlisted non-secret policy; never serialize arbitrary input.
        if ([1,2,3].indexOf(policy.schema) < 0) throw new Error('Неподдерживаемая версия политики.');
        var checked = policyFromNetworks(policy.schema === 1 ? [{lan_if:policy.lan_if,sources:policy.sources}] : policy.networks, policy.block_ipv6_bridge);
        var clone = Object.assign({}, settings || {}), encoded = root.btoa(JSON.stringify(checked));
        if (encoded.length > 2999) throw new Error('Политика превышает лимит Merlin. Скачайте её и импортируйте по SSH.');
        clone.ttm_policy = encoded;
        var serialized = JSON.stringify(clone);
        if (new TextEncoder().encode(serialized).length > 7600) throw new Error('Недостаточно места в хранилище аддонов. Используйте импорт политики по SSH.');
        return serialized;
    }
    function publicDiagnostics(status) {
        var diag=status.diagnostics||{}, report={schema:1,version:status.version,state:status.state,
            process_running:!!status.process_running,interface_up:!!status.interface_up,network_count:(status.policy && status.policy.networks||[]).length};
        report.tools=(diag.tools||[]).filter(function (tool) { return /^[a-z0-9-]{1,32}$/.test(tool.name); }).map(function (tool) { return {name:tool.name,available:!!tool.available}; });
        report.operations=(status.operations||[]).map(function (op) { return {action:/^[a-z_-]{1,32}$/.test(op.action)?op.action:'unknown',state:/^(running|failed|succeeded)$/.test(op.state)?op.state:'unknown',code:/^[a-z_]{1,48}$/.test(op.code)?op.code:'unknown'}; });
        report.model=/^[A-Za-z0-9_-]{1,32}$/.test(diag.model)?diag.model:'unknown';
        report.architecture=/^(aarch64|armv7l|offline)$/.test(diag.architecture)?diag.architecture:'unknown';
        report.firmware=/^[0-9._]{1,32}$/.test(diag.firmware)?diag.firmware:'unknown';
        return report;
    }
    api.publicDiagnostics=publicDiagnostics;
    function connectionAction(status) { return status && status.process_running ? 'disable' : 'start'; }
    api.connectionAction = connectionAction;
    api.policyFromNetworks = policyFromNetworks; api.makeEnvelope = makeEnvelope; api.contains=contains; api.clientsForSsid=clientsForSsid;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (!root.document) return;
    function monotonicNow() { return root.performance ? root.performance.now() : Date.now(); }
    function observeServerTime(value) { var time=Date.parse(value||''); if (Number.isFinite(time)) { routerTime=time/1000; routerTimeSeen=monotonicNow(); } }
    function routerNow() { return routerTime===null?Date.now()/1000:routerTime+(monotonicNow()-routerTimeSeen)/1000; }
    function statusFresh(status) { var now=routerNow(); return !!root.TTM_PREVIEW || !!status && Math.abs(now-status.timestamp)<150; }
    function el(id) { return document.getElementById(id); }
    function updateDirty() {
        var connection=Object.keys(dirty).some(function (kind) {return kind!=='policy';});
        el('ttm-connection-dirty').hidden=!connection;
        el('ttm-replace-connection').classList.toggle('edited',!!dirty.endpoint);
        el('ttm-policy-bar').hidden=!dirty.policy || !!(latest && latest.transaction);
        el('ttm-rule-actions').hidden=!dirty.exclusions || (!!dirty.endpoint && !profileConfigured);
        document.querySelector('[data-view-button="connection"]').dataset.edited=String(connection);
        document.querySelector('[data-view-button="networks"]').dataset.edited=String(!!dirty.policy);
    }
    function markDirty(kind) { if (!Object.keys(dirty).length) editRevision=latest ? latest.revision||'0' : '0'; dirty[kind]=true; updateDirty(); controls(true); }
    root.ttmView=function (name) {
        document.querySelectorAll('[data-view]').forEach(function (section) { section.hidden=section.dataset.view!==name; });
        document.querySelectorAll('[data-view-button]').forEach(function (button) { button.setAttribute('aria-selected',String(button.dataset.viewButton===name)); button.tabIndex=button.dataset.viewButton===name?0:-1; });
    };
    root.ttmReload=async function () {
        if (pending) return;
        if (unresolvedOperation) { await root.ttmCheckOperation(); return; }
        if (queueBlocked() || !statusReachable) { refresh(); return; }
        if (Object.keys(dirty).length && !root.confirm('Сбросить несохранённые изменения?')) return;
        initialized=false; dirty={}; editRevision=null; profileSignature=''; pickedId=null; root.ttmClearConnection(); updateDirty();
        if (root.TTM_PREVIEW) { refresh(); return; }
        stopRefresh(); pending=true; controls(false);
        try {
            var id=root.TTMTransfer.id(root.crypto);
            message('Запрашивается новый статус контроллера…',false);
            await submitOperation('start_ttm_do_'+id+'_status',id,'status');
        } catch(e) { message(e.message,true); }
        finally { pending=false; controls(true); refresh(); }
    };
    function text(id, value) { el(id).textContent = String(value); }
    function dateLabel(value, fallback) {
        if (typeof value!=='number' || !Number.isFinite(value) || value<=0) return fallback;
        var date=new Date(value*1000);
        return Number.isNaN(date.getTime()) ? fallback : date.toLocaleString('ru-RU');
    }
    var startErrors={router_unavailable:'Проверьте IPv4 VPN-сервера, отсутствие исключений и конфликтов маршрутизации роутера.',update_pending:'Сначала подтвердите новую версию CLI или верните предыдущую.',update_check_failed:'Не удалось получить официальный список релизов. Проверьте доступ к GitHub и повторите поиск.',update_failed:'Обновление не завершилось. Обновите статус; при незавершённом восстановлении потребуется recover-client по SSH.',endpoint_missing:'Сначала сохраните корректное подключение.',policy_missing:'Выберите сети, устройства или сам роутер и нажмите «Применить».',client_missing:'Не установлен проверенный клиент TrustTunnel.',forwarding_disabled:'На роутере отключена пересылка IPv4.',dns_missing:'В подключении не задан DNS.',dns_conflict:'Не удалось проверить внутренний адрес DNS.',ports_unavailable:'Проверьте доступность LAN-портов, WAN/IPTV/агрегацию и конфликтующие правила других VPN. Снимите недоступные порты во вкладке «Сети».',network_changed:'Состав выбранных сетей изменился. Проверьте вкладку «Сети».',offload_unavailable:'Прошивка не предоставляет SKIPLOG или выборочное управление кешем потоков. Запуск заблокирован для защиты выбранных сетей.',offload_flush_failed:'Не удалось очистить ускоренные потоки выбранной сети. Защитные правила сохранены.',tun_unavailable:'Не удалось загрузить штатный TUN-модуль роутера.',missing_dependency:'На роутере отсутствует необходимая утилита.'};
    startErrors.invalid_profile='Проверьте название, параметры профиля и состав резервной группы.';
    startErrors.probe_unavailable='Не удалось выполнить проверку на роутере.';
    function operationLabel(op) {
        var actions={status:'Обновление статуса',start:'Запуск',pause:'Пауза',restart:'Перезапуск',disable:'Отключение',endpoint:'Подключение',exclusions:'Исключения',policy:'Маршрутизация',endpoint_settings:'Параметры подключения',downgrade_client:'Переход на предыдущую сборку',confirm_client:'Подтверждение CLI',rollback_client:'Возврат предыдущего CLI',diagnostics:'Диагностика',check_updates:'Поиск обновлений',update_client:'Обновление CLI',channel_stable:'Стабильный канал',channel_nightly:'Ночной канал'};
        Object.assign(actions,{profile_add:'Добавление профиля',profile_delete:'Удаление профиля',profile_rename:'Название профиля',
            profile_switch:'Переключение сервера',profile_settings:'Параметры профиля',profile_replace:'Замена подключения',
            profile_check:'Проверка соединения',profile_failover:'Автоматическое переключение'});
        var states={running:'выполняется',succeeded:'выполнено',failed:'ошибка'};
        var codes={confirmation_required:'нужно подтверждение',revision_conflict:'настройки изменены в другой вкладке',transaction_pending:'сначала завершите пробное применение',invalid_configuration:'некорректная конфигурация',apply_failed:'не удалось применить',action_failed:'не удалось выполнить'};
        return (actions[op.action]||'Операция')+' · '+(startErrors[op.code]||codes[op.code]||states[op.state]||'результат неизвестен');
    }
    function message(value, error, target) {
        target=target||'ttm-message';
        var field=el(target), changed=field.textContent!==value;
        text(target,value); field.className=error?'ttm-error':'ttm-note';
        if (error && changed && field.getBoundingClientRect().bottom<0) field.scrollIntoView({block:'center'});
    }
    function controls(ok) {
        var disconnect=connectionAction(latest)==='disable';
        el('ttm-toggle').querySelector('span').textContent=pending && activeAction==='start'?'Подключение…':pending && activeAction==='disable'?'Отключение…':disconnect?'Отключить VPN':latest && latest.state==='paused_protected'?'Возобновить':'Подключить';
        el('ttm-pause').hidden=!disconnect;
        el('ttm-toggle').classList.toggle('main',!disconnect);
        el('ttm-toggle').classList.toggle('soft',!!disconnect);
        updateDirty();
        // A paused or failed client can resume without releasing its guards.
        // Explicit release remains reachable under advanced actions.
        el('ttm-release-guards').hidden=!(latest && latest.enabled && !latest.process_running);
        var blocked=queueBlocked();
        el('ttm-queue-warning').hidden=!blocked;
        ok=ok && statusReachable && !!latest && statusFresh(latest) && !unresolvedOperation;
        document.querySelectorAll('[data-runtime]').forEach(function (button) { button.disabled = !ok || pending || !!unresolvedOperation || !!latest.transaction; });
        document.querySelectorAll('[data-view="connection"] input,[data-view="connection"] textarea,[data-view="connection"] select,[data-view="connection"] button').forEach(function (field) { field.disabled=pending; });
        el('ttm-policy-fields').disabled = !ok || pending || !!unresolvedOperation || !!(latest && latest.transaction) || !!(latest && latest.health && !latest.health.details_ready);
        el('ttm-save').disabled = el('ttm-export-policy').disabled = el('ttm-policy-fields').disabled;
        el('ttm-save-endpoint').disabled = !ok || pending || !!unresolvedOperation || !!(latest && latest.transaction) || !!((latest||{}).client_updates||{}).recovery_pending;
        el('ttm-nightly').disabled=!ok || pending || !!latest.transaction || !!((latest||{}).client_updates||{}).recovery_pending;
        var updates=(latest||{}).client_updates||{}, check=updates.check;
        el('ttm-update-client').disabled=!ok || pending || !!latest.transaction || !updates.dependencies_ready || updates.recovery_pending || !check || ['available','older'].indexOf(check.state)<0 || !check.candidate || check.channel!==updates.channel || (!root.TTM_PREVIEW && (routerNow()-check.checked_at>3600 || check.checked_at>routerNow()));
        text('ttm-update-client',check && check.state==='older'?'Перейти на предыдущую сборку':'Обновить клиент');
        el('ttm-confirm-client').disabled=!ok || pending || !updates.trial || updates.trial.remaining_seconds<=0 || !latest.process_running;
        el('ttm-rollback-client').disabled=!ok || pending || !!latest.transaction || !(updates.rollback_available || updates.recovery_pending);
        el('ttm-policy-fields').disabled=el('ttm-policy-fields').disabled || !!updates.recovery_pending;
        el('ttm-save').disabled=el('ttm-export-policy').disabled=el('ttm-policy-fields').disabled;
        var conflict=!!latest && Object.keys(dirty).length>0 && editRevision!==(latest.revision||'0');
        el('ttm-conflict').hidden=!conflict || !!latest.transaction;
        el('ttm-rollback').disabled=!ok || pending || !latest.transaction;
        el('ttm-local-access').disabled=el('ttm-policy-fields').disabled;
        el('ttm-cancel-policy').disabled=pending || !!unresolvedOperation;
        document.querySelectorAll('#ttm-app [data-policy]').forEach(function (b) { b.disabled=el('ttm-policy-fields').disabled; });
        if (el('ttm-policy-fields').disabled && el('ttm-picker').open) el('ttm-picker').close();
        if (!ok || pending) el('ttm-confirm').disabled=el('ttm-trial-check').disabled=true;
        else tickTrial();
        el('ttm-save').disabled=el('ttm-save').disabled || conflict;
        el('ttm-save-endpoint').disabled=el('ttm-save-endpoint').disabled || conflict;
        el('ttm-save-exclusions').disabled = el('ttm-save-endpoint').disabled || !(latest && latest.endpoint && latest.endpoint.configured) || !!dirty.endpoint;
        el('ttm-save-settings').disabled=el('ttm-save-exclusions').disabled;
        var lookup=!!unresolvedOperation && unresolvedOperation.action==='check_updates';
        var probing=!!unresolvedOperation && unresolvedOperation.action==='profile_check';
        var searching=pending && (lookup || activeAction==='check_updates');
        el('ttm-operation-progress').hidden=!pending || searching;
        text('ttm-operation-progress',probing?'Проверяем соединение…':activeAction==='start'?'Подключение клиента…':activeAction==='disable'?'Отключение клиента…':'Ожидание подтверждения от роутера…');
        el('ttm-check-operation').hidden=pending || !unresolvedOperation;
        el('ttm-check-operation').disabled=pending;
        el('ttm-stop-wait').hidden=!lookup && !probing;
        if (lookup && !el('ttm-stop-wait').closest('#ttm-updates')) {
            el('ttm-lookup-info').after(el('ttm-check-operation'),el('ttm-stop-wait'));
        } else if (!lookup && el('ttm-stop-wait').closest('#ttm-updates')) {
            el('ttm-operation-progress').after(el('ttm-check-operation'),el('ttm-stop-wait'));
        }
        el('ttm-check-updates').setAttribute('aria-busy',String(searching));
        el('ttm-lookup-info').hidden=!searching && !blocked;
        text('ttm-lookup-info',blocked?'Поиск обновлений недоступен, пока ASUSWRT ожидает запуска Samba.':
            lookup && unresolvedOperation.accepted?'Проверяем доступные версии клиента…':'Ждём приёма команды ASUSWRT…');
        if (blocked) {
            document.querySelectorAll('#ttm-app [data-runtime]').forEach(function (b) { b.disabled=true; });
            ['ttm-save','ttm-save-settings','ttm-save-endpoint','ttm-save-exclusions','ttm-nightly',
             'ttm-update-client','ttm-confirm-client','ttm-rollback-client','ttm-rollback'].forEach(function (id) { el(id).disabled=true; });
        }
        profileControls(el('ttm-save-endpoint').disabled || !!updates.trial || !!(latest && latest.profiles===null));
    }
    // Firmware names and address data are always text, never HTML or event code.
    function node(tag, cls, value) {
        var item=document.createElement(tag);
        if (cls) item.className=cls;
        if (value!==undefined) item.textContent=value;
        return item;
    }
    function icon(name) {
        var ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg'), use=document.createElementNS(ns,'use');
        svg.setAttribute('class','ttm-ico'); svg.setAttribute('aria-hidden','true');
        use.setAttribute('href','#ttm-i-'+name); svg.appendChild(use);
        return svg;
    }
    function rowIcon(name,active) {
        var box=node('span','rowicon'+(active?' on':''));
        box.appendChild(icon(name)); return box;
    }
    function iconButton(cls, name, title, action) {
        var button=node('button',cls);
        button.type='button'; button.title=title; button.setAttribute('aria-label',title);
        button.appendChild(icon(name)); button.addEventListener('click',action); return button;
    }
    function networkTitle(network) {
        if ((network.ssids||[]).length>1) return network.ssids.join(' + ');
        return network.display_name || (network.ssids||[])[0] || (network.sources||[]).join(', ') || 'Локальная сеть';
    }
    function sameScope(a,b) { return a.slice().sort().join()===b.slice().sort().join(); }
    function modeFor(sources,original) {
        if (sameScope(sources,original)) return 'whole';
        return sources.length && sources.every(function (s) { return /\/32$/.test(s); })?'devices':'custom';
    }
    function clientName(ip) {
        var client=(latest.clients||[]).find(function (c) { return c.ip===ip; });
        return client && client.name || ip;
    }
    function clientIcon(name) {
        if (/phone|pixel|samsung|телефон|android/i.test(name)) return 'Smartphone';
        if (/pad|tablet|планшет/i.test(name)) return 'Tablet';
        return /laptop|book|ноутбук/i.test(name)?'Laptop':'Monitor';
    }
    function addNetwork(network,selected,available,allSources) {
        var row=node('div','ttm-network entry'), top=node('div','row'), info=node('div','fill');
        var current=(network.sources||[]).slice(), original=(allSources||current).slice(), mode=modeFor(current,original);
        var model={identity:Object.freeze({lan_if:network.lan_if,token:network.identity}),available:available,selected:selected,
            network:network,original:original,mode:mode,drafts:{whole:original.join('\n'),devices:mode==='devices'?current.join('\n'):'',custom:current.join('\n')}};
        networkModels.set(row,model);
        var id='ttm-network-'+(++rowIndex), label=node('label','ttm-caption'), title=node('h4');
        label.htmlFor=id; title.appendChild(label); info.append(title,node('p','ttm-network-hint small'));
        var select=node('select','ttm-network-mode'), picker=node('div','selector');
        select.id=id;
        [['off','Не выбрана'],['devices','Устройства'],['whole','Вся сеть'],['custom','По IP или подсети']].forEach(function (choice) {
            select.add(new Option(choice[1],choice[0]));
        });
        select.addEventListener('change',function () {
            var next=select.value;
            if (next==='off') model.selected=false;
            else {
                if (!model.available) return drawNetwork(row);
                if (next==='whole' && !root.confirm((network.ssids||[]).length>1?
                    'Выбрать всю общую подсеть, включая все эти сети Wi-Fi и проводные устройства?':'Применить VPN ко всей этой сети?')) return drawNetwork(row);
                if (next==='devices' && model.selected && model.mode!=='devices' && !root.confirm('Перейти к отдельным устройствам? Подсети останутся в черновике.')) return drawNetwork(row);
                if (next==='devices' && !model.drafts.devices) {
                    select.value=model.selected?model.mode:'off';
                    openPicker(row); return;
                }
                chooseMode(row,next);
            }
            policyChanged(row);
        });
        picker.append(select,icon('ChevronDown'));
        var quick=iconButton('iconbtn quickAdd','Plus','Добавить устройство',function () { openPicker(row); });
        top.append(rowIcon('Wifi'),info,quick,picker);
        var list=node('div','list'), sources=node('textarea','ttm-cidrs');
        sources.id=id+'-sources'; sources.spellcheck=false; sources.value=current.join('\n');
        sources.placeholder='IPv4 с маской, по одному в строке';
        sources.addEventListener('input',function () { model.drafts[model.mode]=sources.value; updateCount(); });
        var add=iconButton('link add','Plus','Добавить устройство',function () { openPicker(row); });
        add.append('Добавить устройство');
        list.append(sources,node('div','ttm-chosen'),add);
        row.append(top,list); el('ttm-networks').appendChild(row);
        return row;
    }
    function chooseMode(row,next) {
        var model=networkModels.get(row), input=row.querySelector('.ttm-cidrs');
        model.drafts[model.mode]=input.value;
        model.mode=next; model.selected=true; input.value=model.drafts[next];
    }
    function policyChanged(row) {
        if (row) drawNetwork(row);
        markDirty('policy'); updateCount();
    }
    function drawNetwork(row) {
        var model=networkModels.get(row), network=model.network, available=model.available;
        var active=model.selected, mode=active?model.mode:'off', select=row.querySelector('select');
        var title=available?networkTitle(network):'Сохранённая сеть недоступна';
        var input=row.querySelector('.ttm-cidrs'), chosen=row.querySelector('.ttm-chosen'), hint=row.querySelector('.ttm-network-hint');
        row.classList.toggle('active',active);
        row.querySelector('.rowicon').classList.toggle('on',active);
        row.querySelector('.selector').classList.toggle('chosen',active);
        row.querySelector('.ttm-caption').textContent=title;
        hint.textContent=!available?'Снимите выбор или обновите список сетей.':(network.ssids||[]).length>1?
            (mode==='whole'?'Включены все эти сети Wi-Fi и проводные устройства.':'Общая подсеть с проводными устройствами'):'';
        hint.hidden=!hint.textContent;
        select.value=mode; select.disabled=!available && !active;
        Array.from(select.options).forEach(function (opt) { opt.disabled=!available && opt.value!=='off'; });
        var quick=row.querySelector('.quickAdd');
        quick.hidden=!available || mode==='devices';
        quick.title='Добавить устройство в сеть «'+title+'»'; quick.setAttribute('aria-label',quick.title);
        row.querySelector('.list').hidden=mode!=='custom' && mode!=='devices';
        input.disabled=!available; input.hidden=mode!=='custom'; input.readOnly=input.hidden;
        input.setAttribute('aria-label','Подсети и адреса IPv4 для сети '+title);
        row.querySelector('.add').hidden=mode!=='devices' || !available;
        chosen.hidden=mode!=='devices';
        var list=mode==='devices'?input.value.split('\n').filter(Boolean):[];
        var signature=JSON.stringify([available,list.map(function (s) { return [s,clientName(s.split('/')[0])]; })]);
        if (signature===model.signature) return;
        model.signature=signature; chosen.textContent='';
        list.forEach(function (cidr) {
            var ip=cidr.split('/')[0], name=clientName(ip), item=node('div','person');
            item.append(icon(clientIcon(name)),node('span','fill',name===ip?'Устройство':name),node('span','ip',ip));
            if (available) item.appendChild(iconButton('iconbtn','X','Удалить '+ip,function () {
                input.value=list.filter(function (s) { return s!==cidr; }).join('\n');
                model.drafts.devices=input.value;
                if (!input.value) model.selected=false;
                policyChanged(row);
            }));
            chosen.appendChild(item);
        });
    }
    var picking=null;
    function candidates(model) {
        var network=model.network, ssids=network.ssids||[], items=[];
        (ssids.length?ssids:[null]).forEach(function (ssid) {
            clientsForSsid(latest.clients,network,ssid).forEach(function (c) {
                if (!ipv4(c.ip) || items.some(function (item) {return item.ip===c.ip;})) return;
                items.push({ip:c.ip,name:c.name||c.ip,ssid:ssids.length>1?ssid:''});
            });
        });
        return items;
    }
    function filterPicker() {
        var query=el('ttm-search').value.toLowerCase().trim(), visible=0, total=0;
        el('ttm-candidates').querySelectorAll('label').forEach(function (label) {
            label.hidden=label.textContent.toLowerCase().indexOf(query)<0;
            if (!label.hidden) visible++;
            if (label.querySelector('input').checked) total++;
        });
        if (el('ttm-ip').value.trim()) total++;
        el('ttm-no-results').hidden=visible>0;
        el('ttm-add-picked').disabled=!total || el('ttm-policy-fields').disabled;
        text('ttm-add-picked',total?'Добавить ('+total+')':'Добавить');
    }
    function openPicker(row) {
        var model=networkModels.get(row);
        if (!model.available || el('ttm-policy-fields').disabled) return;
        var assigned=model.drafts.devices.split('\n'), box=el('ttm-candidates');
        picking=row; box.textContent='';
        text('ttm-picker-name','Сеть «'+networkTitle(model.network)+'»');
        text('ttm-picker-error','');
        el('ttm-search').value=''; el('ttm-ip').value=''; el('ttm-manual-ip').open=false;
        el('ttm-ip').placeholder='Адрес в '+model.original.join(', ');
        candidates(model).forEach(function (c) {
            if (assigned.includes(c.ip+'/32')) return;
            var label=node('label','picker'), info=node('span','fill'), check=node('input');
            check.type='checkbox'; check.value=c.ip;
            info.append(node('b','',c.name),node('small','',c.ip+(c.ssid?' · '+c.ssid:'')));
            label.append(rowIcon(clientIcon(c.name)),info,check); box.appendChild(label);
        });
        if (!model.selected || model.mode!=='devices') {
            var previous=assigned.filter(Boolean).map(function (cidr) { return clientName(cidr.split('/')[0]); });
            text('ttm-picker-hint',(model.selected?'Режим сети изменится на «Устройства». ':'')+
                (previous.length?'В выбор также войдут '+previous.join(', ')+'.':''));
        } else text('ttm-picker-hint','');
        filterPicker(); el('ttm-picker').showModal();
    }
    function addPicked() {
        if (!picking || !picking.isConnected || el('ttm-policy-fields').disabled) return;
        var model=networkModels.get(picking), manual=el('ttm-ip').value.trim(), list=model.drafts.devices.split('\n').filter(Boolean);
        var ips=Array.from(el('ttm-candidates').querySelectorAll('input:checked')).map(function (c) { return c.value; });
        var known=candidates(model);
        if (!model.available || ips.some(function (ip) { return !known.some(function (c) {return c.ip===ip;}); })) {
            text('ttm-picker-error','Список устройств изменился. Откройте выбор заново.'); return;
        }
        if (manual) {
            if (!ipv4(manual) || !model.original.some(function (cidr) { return contains(cidr,manual); })) {
                text('ttm-picker-error','Укажите IPv4 из выбранной сети.'); return;
            }
            ips.push(manual);
        }
        if (!ips.length) return;
        chooseMode(picking,'devices');
        model.drafts.devices=Array.from(new Set(list.concat(ips.map(function (ip) {return ip+'/32';})))).join('\n');
        picking.querySelector('.ttm-cidrs').value=model.drafts.devices;
        policyChanged(picking); el('ttm-picker').close();
        picking.querySelector('.add').focus({preventScroll:true});
    }
    function routerSelected(policy) {
        return !!(policy && (policy.include_router || policy.router_only));
    }
    function countLabel(n,forms) {
        return n+' '+forms[n%100>=11 && n%100<=14?2:n%10===1?0:n%10>=2 && n%10<=4?1:2];
    }
    function portLabel(label) { return label.replace(/^LAN(\d+)$/,'LAN $1'); }
    function summary(networks,ports,router) {
        var devices=0,whole=0,custom=0,parts=[];
        networks.forEach(function (n) {
            if (n.mode==='devices') devices+=n.sources.length;
            else if (n.mode==='whole') whole++;
            else custom++;
        });
        if (devices) parts.push(countLabel(devices,['устройство','устройства','устройств']));
        if (whole) parts.push(countLabel(whole,['сеть целиком','сети целиком','сетей целиком']));
        if (custom) parts.push(countLabel(custom,['сеть по IP','сети по IP','сетей по IP']));
        parts=parts.concat(ports);
        if (router) parts.push(parts.length?'роутер':'Только роутер');
        return parts.join(' · ')||'Ничего не выбрано';
    }
    function updateCount() {
        var router=el('ttm-include-router').checked;
        var networks=rows().filter(function (r) {return r.selected;}).map(function (r) {
            return {mode:r.mode,sources:r.sources.split('\n').filter(Boolean),title:r.title};
        });
        var ports=[];
        el('ttm-ports').querySelectorAll('input').forEach(function (input) {
            input.parentNode.classList.toggle('active',input.checked);
            if (input.checked) ports.push(input.parentNode.textContent);
        });
        var only=router && !networks.length && !ports.length;
        el('ttm-client-options').hidden=only;
        el('ttm-local-access').parentNode.hidden=only;
        el('ttm-router-warning').hidden=!router;
        var scopes=[];
        if (networks.length) scopes.push(networks.length===1?'во всей сети «'+networks[0].title+'»':'во всех выбранных сетях целиком');
        if (ports.length) scopes.push(ports.length===1?'на порту '+ports[0]:'на выбранных портах');
        text('ttm-ipv6-help','Блокировать IPv6 '+(scopes.join(' и ')||'во всех выбранных сетях и на выбранных портах'));
        text('ttm-network-count',summary(networks,ports,router));
        el('ttm-include-router').closest('.row').querySelector('.rowicon').classList.toggle('on',router);
        el('ttm-ports').closest('.row').querySelector('.rowicon').classList.toggle('on',!!ports.length);
    }
    function rows() { return Array.from(document.querySelectorAll('#ttm-networks .ttm-network')).map(function (row) {
        var model=networkModels.get(row);
        return {selected:model.selected,mode:model.mode,title:networkTitle(model.network),available:model.available,identity:model.identity.token,lan_if:model.identity.lan_if,sources:row.querySelector('.ttm-cidrs').value};
    }); }
    function policy() {
        var router=el('ttm-include-router').checked;
        if (router && ((latest.endpoint||{}).exclusions||[]).length) throw new Error('Для VPN на самом роутере сначала уберите исключения в настройках подключения.');
        if (rows().some(function (row) { return row.selected && !row.sources.trim(); })) throw new Error('Добавьте устройство или укажите IPv4 для отмеченной сети.');
        if (rows().some(function (row) { return row.selected && !row.available; })) throw new Error('Выбранная сеть больше не обнаружена. Снимите её выбор и проверьте настройки Wi-Fi роутера.');
        var ports=Array.from(document.querySelectorAll('#ttm-ports input:checked')).map(function (input) {
            var port=(latest.ports||[]).find(function (p) { return p.interface===input.value && p.available; });
            if (!port || !/^[0-9a-f]{64}$/.test(port.identity||'')) throw new Error('Выбранный порт недоступен. Обновите список или снимите выбор.');
            return {interface:port.interface,lan_if:port.lan_if,identity:port.identity};
        });
        if (router && !ports.length && !rows().some(function (row) { return row.selected; })) {
            return {schema:4,include_router:true,networks:[],local_access:[],block_ipv6_bridge:false,table:871,priority:17100};
        }
        var p=policyFromNetworks(rows(),el('ttm-v6ack').checked,ports);
        if (router) p.include_router=true;
        if (ports.length) p.ports=ports;
        p.schema=4; p.local_access=[];
        p.networks.forEach(function (network) {
            network.identity=rows().find(function (row) { return row.lan_if===network.lan_if; }).identity;
            if (!/^[0-9a-f]{64}$/.test(network.identity||'')) throw new Error('Обновите список сетей: не получена привязка от роутера.');
        });
        document.querySelectorAll('#ttm-local-access input:checked').forEach(function (input) {
            var network=(latest.discovered_networks||[]).find(function (n) { return n.identity===input.value; });
            if (!network) throw new Error('Локальная сеть изменилась. Обновите список.');
            network.sources.forEach(function (source) { p.local_access.push({lan_if:network.lan_if,destination:source,identity:network.identity}); });
        }); return p;
    }
    root.ttmSelectNetworks=function (value) {
        if (el('ttm-policy-fields').disabled) return;
        document.querySelectorAll('#ttm-networks .ttm-network').forEach(function (row) {
            var model=networkModels.get(row);
            if (!model.available && value) return;
            if (value && model.mode==='devices' && !model.drafts.devices) return;
            model.selected=value; drawNetwork(row);
        });
        policyChanged();
    };
    root.ttmDiscardPolicy=function () {
        if (!latest || pending || unresolvedOperation || latest.transaction) return;
        delete dirty.policy; initialized=false;
        if (!Object.keys(dirty).length) editRevision=latest.revision||'0';
        reconcileNetworks(latest); updateDirty(); controls(true);
        message('Изменения выбора отменены.',false);
    };
    function reconcileNetworks(status) {
        var inventory = Array.isArray(status.discovered_networks) ? status.discovered_networks : [];
        var selected = status.policy ? (status.policy.schema === 1 ? [{lan_if:status.policy.lan_if,sources:status.policy.sources}] : status.policy.networks) : [];
        if (!initialized || (!dirty.policy && policyRevision!==(status.revision||'0'))) {
            el('ttm-ports').textContent='';
            var ports=(status.ports||[]).slice(), savedPorts=(status.policy||{}).ports||[];
            savedPorts.forEach(function (saved) { if (!ports.some(function (p) { return p.interface===saved.interface; })) ports.push(Object.assign({},saved,{label:saved.interface,available:false,reason:'Сохранённый порт недоступен'})); });
            ports.forEach(function (port) {
                var label=node('label','port ttm-port'), checkbox=node('input'); checkbox.type='checkbox'; checkbox.value=port.interface;
                checkbox.checked=savedPorts.some(function (p) { return p.interface===port.interface; });
                checkbox.disabled=!port.available && !checkbox.checked;
                checkbox.addEventListener('change',function () { if (!port.available && !checkbox.checked) checkbox.disabled=true; markDirty('policy'); updateCount(); });
                label.append(checkbox,icon('Check'),portLabel(port.label));
                el('ttm-ports').appendChild(label);
            });
            el('ttm-ports-empty').hidden=!!ports.length;
            el('ttm-networks').textContent=''; rowIndex=0;
            inventory.forEach(function (network) {
                var saved=selected.find(function (n) { return n.lan_if===network.lan_if; });
                addNetwork(Object.assign({},network,{sources:saved?saved.sources:network.sources}),!!saved,true,network.sources);
            });
            selected.forEach(function (network) {
                if (!inventory.some(function (n) { return n.lan_if===network.lan_if; })) addNetwork(network,true,false);
            });
            el('ttm-include-router').checked=routerSelected(status.policy);
            el('ttm-v6ack').checked=!!(status.policy && status.policy.block_ipv6_bridge);
            el('ttm-local-access').textContent='';
            inventory.forEach(function (network) {
                var label=document.createElement('label'), checkbox=document.createElement('input'); label.className='ttm-check';
                checkbox.type='checkbox'; checkbox.value=network.identity||'';
                checkbox.checked=!!(status.policy && (status.policy.local_access||[]).some(function (n) { return n.identity===network.identity; }));
                label.appendChild(checkbox); label.appendChild(document.createTextNode(networkTitle(network)+(network.ssids && network.ssids.length>1?'':' · '+network.sources.join(', '))));
                el('ttm-local-access').appendChild(label);
            });
            initialized=true; policyRevision=status.revision||'0';
        } else {
            inventory.forEach(function (network) {
                if (!rows().some(function (r) { return r.lan_if===network.lan_if; })) addNetwork(network,false,true);
            });
        }
        var problems=[];
        el('ttm-ports').querySelectorAll('input').forEach(function (input) {
            var port=(status.ports||[]).find(function (p) {return p.interface===input.value;});
            var label=input.parentNode, available=!!port && port.available;
            input.disabled=!available && !input.checked;
            label.classList.toggle('unavailable',!available);
            label.title=!port?'Порт больше не обнаружен':!available?port.reason:port.link_up?'Кабель подключён':'Нет соединения по кабелю';
            if (!available) problems.push(label.textContent+' — '+label.title);
        });
        text('ttm-port-warnings',problems.join(' · ')); el('ttm-port-warnings').hidden=!problems.length;
        document.querySelectorAll('#ttm-networks .ttm-network').forEach(function (row) {
            var model=networkModels.get(row), network=inventory.find(function (n) { return n.lan_if===model.identity.lan_if; });
            model.available=!!network && model.identity.token===network.identity;
            if (model.available) model.network=network;
            drawNetwork(row);
        });
        if (el('ttm-picker').open && (!picking || !picking.isConnected || !networkModels.get(picking).available || el('ttm-policy-fields').disabled)) el('ttm-picker').close();
        el('ttm-networks-empty').hidden=el('ttm-networks').childElementCount>0;
        updateCount();
    }
    function inventoryOrEmpty(status) { return Array.isArray(status.discovered_networks)?status.discovered_networks:[]; }
    function renderWifiInventory(inventory) {
        var box=el('ttm-wifi-inventory'); box.textContent='';
        inventory.forEach(function (network) {
            var wireless=Array.isArray(network.wireless)?network.wireless:[], names=network.ssids||[];
            names.forEach(function (name) {
                var row=document.createElement('div'); row.className='ttm-wifi-row';
                var title=document.createElement('strong'); title.textContent=name; row.appendChild(title);
                var detail=document.createElement('span'); detail.textContent=(network.sources||[]).join(', ')+(names.length>1?' · общая подсеть с другими SSID':' · отдельный сегмент'); row.appendChild(detail);
                var interfaces=document.createElement('small'); interfaces.textContent='Интерфейсы: '+(wireless.filter(function (w) {return w.ssid===name;}).map(function (w) {return w.nvif+' → '+w.ifname;}).join(', ')||'нет подробных данных')+' · '+network.lan_if; row.appendChild(interfaces);
                box.appendChild(row);
            });
        });
        if (!box.children.length) box.textContent='Имена Wi-Fi пока не определены.';
    }
    function compactBytes(bytes) {
        if (!Number.isFinite(bytes) || bytes<0) return '—';
        var units=['Б','КБ','МБ','ГБ','ТБ'], i=0;
        while (bytes>=1024 && i<units.length-1) {bytes/=1024; i++;}
        return bytes.toLocaleString('ru-RU',{maximumFractionDigits:2})+' '+units[i];
    }
    function clockLabel(time) {
        return Number.isFinite(time) && time>0?new Date(time*1000).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}):'—';
    }
    function describePolicy(policy) {
        var p=policy||{};
        var networks=(p.schema===1?[p]:p.networks||[]).map(function (n) {
            var known=inventoryOrEmpty(latest).find(function (x) {return x.lan_if===n.lan_if;});
            var sources=n.sources||[], mode=modeFor(sources,(known||{}).sources||[]);
            var desc=mode==='devices'?sources.map(function (s) {return clientName(s.split('/')[0]);}).join(', '):
                mode==='whole'?'Вся сеть':sources.join(', ');
            return {key:n.lan_if,mode:mode,sources:sources,title:known?networkTitle(known):'Недоступная сеть',desc:desc};
        });
        var ports=(p.ports||[]).map(function (port) {
            var current=(latest.ports||[]).find(function (x) {return x.interface===port.interface;});
            return current?portLabel(current.label):'Недоступный порт';
        });
        return {networks:networks,ports:ports,router:routerSelected(p),summary:summary(networks,ports,routerSelected(p))};
    }
    function renderUsage(status,observed) {
        var usage=el('ttm-usage'), p=describePolicy(status.policy);
        usage.textContent='';
        function add(symbol,title,description,selected) {
            var item=node('div','row'), state='Напрямую';
            if (selected && status.enabled) state=status.process_running?'Через VPN':'Блокировка запрошена';
            if (status.transaction && status.transaction.phase!=='trial') state='Уточняется';
            if (!statusFresh(status)) state='Нет свежих данных';
            var badge=node('span','status'+(state==='Через VPN' && observed?'':' direct'));
            badge.append(node('i','dot'),state);
            item.append(rowIcon(symbol),node('span','name',title),node('span','desc',description),badge);
            usage.appendChild(item);
        }
        p.networks.forEach(function (n) { add('Wifi',n.title,n.desc,true); });
        if (p.ports.length) add('EthernetPort',p.ports.join(', '),p.ports.length===1?'Все устройства на порту':'Все устройства на этих портах',true);
        add('Router','Сам роутер','Службы роутера',p.router);
    }
    function diagnostic(id,value,success) {
        var box=el(id); box.textContent=''; box.classList.toggle('direct',!success);
        if (success) box.appendChild(icon('Check'));
        box.append(value);
    }
    function renderSummary(status,observation) {
        var running=status.enabled && status.process_running && status.interface_up, fresh=statusFresh(status);
        var guard=(status.diagnostics||{}).guard, issue=guard==='incomplete'||observation && observation.state==='incomplete';
        var observed=running && fresh && !issue && observation && observation.state==='traffic_observed';
        var checked=!!(fresh && !issue && observation && observation.rules_checked);
        var activity=!fresh?'Данные устарели':issue?'Часть защитных правил отсутствует':
            !status.enabled?'Обычное подключение к интернету':!status.process_running?'Прямой выход для выбранных устройств ограничен':
            !status.interface_up?'Ожидаем запуска туннеля':observed?'Есть входящий и исходящий трафик':
            observation && observation.state==='idle'?'За последний интервал обмена в обе стороны не было':'Свежих данных о трафике пока нет';
        if (observed) text('ttm-state','VPN включён');
        if (!fresh) text('ttm-state','Нет свежих данных');
        text('ttm-activity',activity);
        el('ttm-hero').classList.toggle('muted',!observed);
        el('ttm-emblem').classList.toggle('neutral',!observed);
        el('ttm-emblem').replaceChildren(icon(observed?'ShieldCheck':status.state==='paused_protected'?'CirclePause':status.enabled?'Shield':'ShieldOff'));
        text('ttm-rx',compactBytes(status.rx_bytes)); text('ttm-tx',compactBytes(status.tx_bytes));
        text('ttm-clock',clockLabel(status.timestamp)); el('ttm-clock').title=el('ttm-age').textContent;
        text('ttm-protection',!fresh?'Нет данных':issue?'Неполная':checked?'Правила проверены':guard==='disabled'?'Выключена':guard==='installed_unverified'?'Настроена':'Нет данных');
        renderUsage(status,observed);
        diagnostic('ttm-diag-traffic',observed?'В обе стороны':running?'Нет подтверждения':'Нет данных',observed);
        diagnostic('ttm-diag-guard',issue?'Есть ошибки':checked?'Проверены':'Не проверены',checked);
        diagnostic('ttm-diag-start',!fresh?'Нет данных':running?'Клиент запущен':el('ttm-state').textContent,running && fresh);
        var history=el('ttm-operation-list'); history.textContent='';
        (status.operations||[]).slice(0,8).forEach(function (op) {
            var item=node('div','row'), symbol=node('span',op.state==='failed'?'bad':'');
            var date=node('time','',clockLabel(op.updated_at)); date.title=dateLabel(op.updated_at,'—');
            symbol.appendChild(icon(op.state==='failed'?'CircleAlert':op.state==='succeeded'?'Check':'Timer'));
            item.append(date,symbol,node('span','fill',operationLabel(op)));
            history.appendChild(item);
        });
        if (!history.childElementCount) history.appendChild(node('div','row dim','Операций пока нет'));
    }

    // Only the tab that issued this policy change knows both choices. Do not
    // retain the connection form or infer a previous policy after a reload.
    var policyTrial=null, trialClock=null;
    function comparison(tx) {
        var box=el('ttm-changes');
        box.hidden=!tx; el('ttm-editor').hidden=!!tx;
        if (!tx) return;
        box.textContent='';
        if (tx.kind!=='policy' || !policyTrial || tx.id!==policyTrial.id) {
            if (tx.kind==='policy' && tx.phase==='trial') box.appendChild(node('div','sub','Пробный выбор — '+describePolicy(latest.policy).summary));
            return;
        }
        var a=describePolicy(policyTrial.before), b=describePolicy(policyTrial.after), changes=node('div','panel comparison');
        function change(sym,label,oldValue,newValue) {
            if (oldValue===newValue) return;
            var row=node('div','row'), values=node('div','flex wrap');
            values.append(node('span','sub',oldValue||'Не выбрано'),icon('ArrowRight'),node('strong','blue',newValue||'Не выбрано'));
            row.append(rowIcon(sym,true),node('strong','fill',label),values); changes.appendChild(row);
        }
        change('Router','Сам роутер',a.router?'Через VPN':'Напрямую',b.router?'Через VPN':'Напрямую');
        change('EthernetPort','LAN-порты',a.ports.join(', '),b.ports.join(', '));
        var keys=new Set(a.networks.concat(b.networks).map(function (n) {return n.key;}));
        keys.forEach(function (key) {
            var left=a.networks.find(function (n) {return n.key===key;});
            var right=b.networks.find(function (n) {return n.key===key;});
            change('Wifi',(left||right).title,left&&left.desc,right&&right.desc);
        });
        if (changes.childElementCount) box.append(node('h3','title',tx.phase==='trial'?'Что изменилось':'Запрошенные изменения'),changes);
        var choices=node('div','panel comparison');
        [a,b].forEach(function (p,i) {
            var row=node('div','row'), info=node('div','fill');
            info.append(node('b','',i?'Новые настройки':'Прежние настройки'),node('p','small',p.networks.map(function (n) {return n.desc;}).join(', ')));
            row.append(rowIcon(i?'Route':'History'),info,node('span','sub',p.summary)); choices.appendChild(row);
        });
        box.append(node('h3','title','Через VPN'),choices);
    }
    function tickTrial() {
        var remaining=trialClock?Math.max(0,Math.ceil((trialClock.end-monotonicNow())/1000)):0;
        text('ttm-time-left',trialClock?String(Math.floor(remaining/60)).padStart(2,'0')+':'+String(remaining%60).padStart(2,'0'):'');
        el('ttm-confirm').disabled=!statusReachable || queueBlocked() || !remaining || pending || !!unresolvedOperation || !latest || !statusFresh(latest) || monotonicNow()-lastSeen>15000;
        el('ttm-trial-check').disabled=el('ttm-confirm').disabled || remaining<=30;
        if (trialClock && !remaining) {
            text('ttm-trial-title','Время подтверждения истекло');
            text('ttm-transaction-state','Ожидаем результат возврата настроек от роутера.');
            el('ttm-confirm').hidden=true;
        }
    }
    function renderTransaction(status) {
        var tx=status.transaction, trial=tx && tx.phase==='trial', recovering=tx && tx.phase==='recovering';
        var panel=el('ttm-transaction'), newlyVisible=panel.hidden && !!tx;
        panel.hidden=!tx; comparison(tx);
        if (!trial) trialClock=null;
        if (!tx) return;
        panel.classList.toggle('error',recovering);
        el('ttm-transaction-icon').replaceChildren(icon(recovering?'CircleAlert':'Timer'));
        var switching=tx.profile;
        text('ttm-trial-title',trial && switching?profileLabel(switching.before)+' → '+profileLabel(switching.after):
            trial?'Проверьте доступ в интернет':recovering?'Восстановление не завершено':'Применяем настройки');
        var instruction=routerSelected(status.policy)?'Проверьте связь на роутере и на выбранных устройствах.':'Откройте сайт на выбранном устройстве.';
        if (routerSelected(status.policy) && !(status.policy.networks||[]).length && !(status.policy.ports||[]).length) instruction='Проверьте доступ в интернет с самого роутера.';
        if (switching && tx.paused) instruction='VPN остаётся на паузе. Профиль будет использован при возобновлении.';
        text('ttm-transaction-state',trial?instruction+' Подтвердите изменения до конца отсчёта, иначе роутер начнёт возврат прежних настроек.'+(switching?'':' До подтверждения для исключённых устройств сохраняется блокировка.'):
            recovering?'Не удалось завершить восстановление. Блокировки сохранены. Повторите возврат прежних настроек.':'Дождитесь ответа роутера. Блокировки сохранены.');
        el('ttm-confirm').hidden=!trial || !!(switching && switching.automatic);
        el('ttm-trial-check').hidden=!trial || !switching || switching.automatic || tx.paused;
        el('ttm-confirm').querySelector('span').textContent=switching?'Оставить профиль':'Оставить настройки';
        el('ttm-rollback').classList.toggle('main',!trial);
        el('ttm-rollback').classList.toggle('soft',!!trial);
        el('ttm-rollback').querySelector('span').textContent=switching?'Вернуть прежний профиль':trial?'Вернуть прежние':'Вернуть прежние настройки';
        el('ttm-recovery-details').hidden=!recovering;
        if (trial) {
            var age=root.TTM_PREVIEW?0:Math.max(0,routerNow()-status.timestamp);
            var seconds=Number.isFinite(tx.remaining_seconds)?tx.remaining_seconds-age:tx.deadline-routerNow();
            var until=monotonicNow()+1000*(Number.isFinite(seconds)?Math.max(0,seconds):0);
            if (trialClock && tx.id===trialClock.id) until=Math.min(until,trialClock.end);
            trialClock={id:tx.id,end:until};
        }
        tickTrial();
        if (newlyVisible && pending) panel.scrollIntoView({block:'nearest'});
    }
    // Selecting a row only changes the draft. The switch is always explicit.
    var pickedId=null, previousActive=null, replacingId=null, profileSignature='';
    function profiles() {
        return latest && (latest.endpoint||{}).configured && latest.profiles ||
            {active:null,items:[],failover:{enabled:false,primary:null,backups:[]}};
    }
    function byId(id) { return profiles().items.find(function (p) {return p.id===id;}); }
    function profileLabel(id) { return (byId(id)||{}).name || '—'; }
    function transportName(profile) { return profile.protocol==='http3'?'HTTP/3':'HTTP/2'; }
    function groupHas(f,id) { return id===f.primary || f.backups.includes(id); }
    function options(select,profiles,value,optional) {
        select.replaceChildren();
        if (optional) select.add(new Option('Не выбран',''));
        profiles.forEach(function (p) {select.add(new Option(p.name+' · '+transportName(p),p.id));});
        select.value=value||'';
    }
    function fillFailover(book) {
        var order=el('ttm-failover-order'), f=book.failover;
        el('ttm-auto-enabled').checked=f.enabled;
        order.replaceChildren();
        ['Основной','Резервный 1','Резервный 2','Резервный 3'].slice(0,book.items.length).forEach(function (label,i) {
            var row=node('div','ttm-row'), key=node('label','ttm-label',label), value=node('div','ttm-value'), sel=node('select');
            key.htmlFor=sel.id='ttm-order-'+i;
            options(sel,book.items,i?f.backups[i-1]:f.primary,!!i);
            value.append(sel); row.append(key,value); order.append(row);
        });
    }
    function monitorLabel(m) {
        if (!m) return '';
        var state={ok:'HTTPS через VPN работает', switched:'Резервное переключение выполнено',
            failing:'Нет ответа через VPN ('+m.failures+' из 3)', retry:'Сервер недоступен. Следующий по очереди будет проверен через минуту',
            exhausted:'Ни один сервер не ответил. Повтор через 15 минут', cooldown:'Нет ответа. Действует пауза между переключениями',
            waiting:'Ожидание интернета и синхронизации времени', unavailable:'Проверка недоступна. Проверьте правила, исключения и curl'};
        return (state[m.state]||'Нет данных')+' · '+dateLabel(m.checked_at,'')+
            (m.last_switch?' · Последний переход '+dateLabel(m.last_switch,''):'');
    }
    function probeLabel(check) {
        if (!check) return '';
        var tunnel=check.kind==='tunnel';
        var result=check.state==='ok'?(tunnel?'HTTPS через VPN работает':'Первый адрес сервера отвечает по HTTPS. Вход в VPN не проверялся'):
            check.state==='failed'?(tunnel?'Нет ответа через VPN':'Нет ответа HTTPS с первого адреса сервера'):
            tunnel?'Проверка недоступна. Проверьте правила, исключения и curl':'Проверка недоступна. Для HTTP/3 нужен curl с поддержкой QUIC';
        return profileLabel(check.id)+' · '+result+' · '+dateLabel(check.checked_at,'');
    }
    function renderProfiles() {
        var book=profiles(), items=book.items, f=book.failover, trial=latest.transaction && latest.transaction.profile;
        var broken=!latest.profiles && profileConfigured;
        el('ttm-profile-error').hidden=!broken;
        el('ttm-profile').hidden=!items.length;
        el('ttm-quick').hidden=el('ttm-failover').hidden=items.length<2;
        text('ttm-profile-count',items.length+' из 16');
        var signature=JSON.stringify([book.active,items,f]);
        if (signature!==profileSignature) {
            profileSignature=signature;
            if (!byId(pickedId) || book.active!==previousActive) pickedId=book.active;
            previousActive=book.active;
            options(el('ttm-quick-profile'),items,pickedId,false);
            var list=el('ttm-profile-list');
            list.replaceChildren();
            items.forEach(function (p) {
                var label=node('label','profile-choice'), input=node('input'), name=node('span','',p.name);
                input.type='radio'; input.name='ttm-profile-choice'; input.value=p.id;
                input.setAttribute('aria-label',p.name);
                name.prepend(input);
                label.append(name,node('span','small',p.hostname),node('span','small',transportName(p)),node('span','profile-badge'));
                list.append(label);
            });
            if (!dirty.profile_failover) fillFailover(book);
        }
        var selected=byId(pickedId);
        el('ttm-quick-profile').value=pickedId||'';
        el('ttm-profile-list').querySelectorAll('input').forEach(function (input) {
            var row=input.closest('label'), current=input.value===book.active, badge=row.lastChild;
            input.checked=input.value===pickedId; row.classList.toggle('selected',input.checked);
            badge.classList.toggle('profile-current',current);
            badge.textContent=current?(trial?'Пробный':latest.enabled && latest.process_running?'Активный':'Текущий'):
                trial && trial.before===input.value?'Прежний':input.checked?'Выбран':
                f.enabled && f.primary===input.value?'Основной':f.enabled && f.backups.includes(input.value)?'Резерв '+(1+f.backups.indexOf(input.value)):'Сохранён';
        });
        text('ttm-form-title',replacingId?'Замена подключения · '+profileLabel(replacingId):'Новый профиль');
        el('ttm-new-name-row').hidden=!!replacingId;
        text('ttm-saved-connection',replacingId?'Введите все параметры заново. Общие исключения сохранятся.':
            items.length?'Сохранение не переключит VPN. Исключения общие для всех профилей.':'Введите параметры, вставьте ссылку или выберите файл.');
        text('ttm-save-endpoint',replacingId?'Заменить подключение':items.length?'Сохранить профиль':'Сохранить подключение');
        if (!selected) return;
        var isCurrent=pickedId===book.active;
        var active='Текущий профиль · '+profileLabel(book.active);
        var note=isCurrent?'Сети и устройства общие для всех профилей.':
            f.enabled && !groupHas(f,pickedId)?'Выбор вне группы отключит автоматическое переключение.':
            !latest.enabled?'VPN останется выключенным.':latest.state==='paused_protected'?'Пауза и блокировка сохранятся.':
            'После переключения будет 3 минуты на проверку связи.';
        text('ttm-profile-note',note);
        var quick=isCurrent?' · '+selected.hostname:' → '+selected.name+' · '+note;
        if (f.enabled && book.active!==f.primary) quick+=' · На резервном сервере';
        text('ttm-quick-state',active+quick);
        text('ttm-profile-check',isCurrent && latest.enabled && latest.state!=='paused_protected'?'Проверить VPN':'Проверить сервер');
        text('ttm-profile-server',selected.name);
        text('ttm-profile-summary',selected.hostname+' · '+transportName(selected)+' · MTU '+selected.mtu+' · Anti-DPI '+(selected.anti_dpi?'включён':'выключен'));
        if (!dirty.profile_rename) el('ttm-profile-name').value=selected.name;
        if (!dirty.endpoint_settings && !dirty.profile_settings) {
            el('ttm-setting-protocol').value=selected.protocol;
            el('ttm-setting-mtu').value=selected.mtu;
            el('ttm-setting-anti-dpi').checked=!!selected.anti_dpi;
        }
        el('ttm-probe-result').hidden=!book.check;
        text('ttm-probe-result',probeLabel(book.check));
        text('ttm-failover-summary',f.enabled?(book.active===f.primary?'Включено':'На резервном'):'Выключено');
        text('ttm-monitor',f.enabled?monitorLabel(book.monitor):'');
    }
    function profileControls(locked) {
        var book=profiles(), f=book.failover, current=pickedId===book.active, drafts=Object.keys(dirty).length>0;
        var editing=!!(dirty.endpoint || dirty.profile_rename || dirty.endpoint_settings || dirty.profile_settings);
        var disabled=locked || drafts || !byId(pickedId);
        el('ttm-profile-switch').disabled=el('ttm-quick-switch').disabled=disabled || current;
        el('ttm-profile-delete').disabled=disabled || current || (f.enabled && groupHas(f,pickedId));
        el('ttm-profile-check').disabled=disabled;
        el('ttm-quick-profile').disabled=editing || locked;
        el('ttm-profile-list').querySelectorAll('input').forEach(function (radio) {radio.disabled=editing || locked;});
        el('ttm-profile-add').disabled=locked || editing || book.items.length>=16;
        el('ttm-replace').disabled=locked || editing;
        el('ttm-profile-undo').hidden=!(dirty.profile_rename || dirty.endpoint_settings);
        el('ttm-profile-rename').disabled=locked || !dirty.profile_rename;
        el('ttm-save-failover').disabled=locked || !dirty.profile_failover;
        el('ttm-cancel-failover').disabled=pending || !dirty.profile_failover;
        el('ttm-save-endpoint').disabled=locked || (!replacingId && book.items.length>=16);
    }
    function pickProfile(id) {
        if (!byId(id)) return;
        pickedId=id;
        if (!dirty.endpoint) { replacingId=null; el('ttm-replace-connection').open=false; }
        renderProfiles(); controls(true);
    }
    function profileForm(replace) {
        replacingId=replace?pickedId:null;
        renderProfiles();
        el('ttm-profile-editor').open=false;
        el('ttm-replace-connection').open=true;
        el(replace?'ttm-hostname':'ttm-new-name').focus();
    }
    function profileName(value,id) {
        var name=value.trim();
        if (!name || name.length>48 || /[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name)) throw new Error('Укажите название до 48 знаков без угловых скобок.');
        if (profiles().items.some(function (p) {return p.id!==id && p.name.toLowerCase()===name.toLowerCase();})) throw new Error('Такое название уже есть. Укажите другое.');
        return name;
    }
    async function profileAction(action) {
        try {
            var book=profiles(), data={id:pickedId};
            if (action==='profile_switch' && book.failover.enabled && !groupHas(book.failover,pickedId) &&
                !root.confirm('Профиль вне группы. Переключить VPN и отключить автоматический переход на резерв?')) return;
            if (action==='profile_delete' && !root.confirm('Удалить профиль «'+profileLabel(pickedId)+'» и его данные подключения?')) return;
            if (action==='profile_rename') data.name=profileName(el('ttm-profile-name').value,pickedId);
            if (action==='profile_failover') {
                var order=Array.from(el('ttm-failover-order').querySelectorAll('select')).map(function (s) {return s.value;}).filter(Boolean);
                if (new Set(order).size!==order.length) throw new Error('Выберите разные профили для основного и резервных серверов.');
                data={enabled:el('ttm-auto-enabled').checked,primary:order[0],backups:order.slice(1)};
                if (data.enabled && !data.backups.length) throw new Error('Выберите хотя бы один резервный сервер.');
                if (data.enabled && !groupHas(data,book.active)) throw new Error('Включите текущий профиль в группу или сначала переключите VPN.');
            }
            await save(action,data);
        } catch(e) {message(e.message,true);}
    }
    function initProfiles() {
        el('ttm-profile-list').addEventListener('change',function (e) {pickProfile(e.target.value);});
        el('ttm-quick-profile').addEventListener('change',function () {pickProfile(this.value);});
        ['profile-switch','quick-switch','profile-delete','profile-check','profile-rename','save-failover'].forEach(function (id) {
            el('ttm-'+id).addEventListener('click',function () {
                profileAction(id==='quick-switch'?'profile_switch':id==='save-failover'?'profile_failover':id.replace('-','_'));
            });
        });
        el('ttm-profile-add').addEventListener('click',function () {profileForm(false);});
        el('ttm-trial-check').addEventListener('click',async function () {
            try { await save('profile_check',{id:profiles().active}); } catch(e) {message(e.message,true);}
        });
        el('ttm-profile-undo').addEventListener('click',function () {
            delete dirty.endpoint_settings; delete dirty.profile_rename; renderProfiles(); controls(true);
        });
        el('ttm-replace').addEventListener('click',function () {profileForm(true);});
        el('ttm-new-name').addEventListener('input',function () {markDirty('endpoint');});
        el('ttm-profile-name').addEventListener('input',function () {markDirty('profile_rename');});
        el('ttm-failover').addEventListener('change',function () {markDirty('profile_failover');});
        el('ttm-cancel-failover').addEventListener('click',function () {
            delete dirty.profile_failover; fillFailover(profiles()); controls(true);
        });
    }
    function render(status) {
        if (!status || typeof status.enabled !== 'boolean' || typeof status.timestamp !== 'number') throw new Error('Invalid status');
        latest = status; lastSeen = monotonicNow(); statusReachable=true;
        if (!Object.keys(dirty).length && !pending) editRevision=status.revision||'0';
        if (!dirty.endpoint && !dirty.exclusions && !pending) fillExclusions((status.endpoint||{}).exclusions||[]);
        var endpoint=status.endpoint||{}, configured=!!endpoint.configured;
        if (profileConfigured!==configured) { el('ttm-replace-connection').open=!configured; profileConfigured=configured; }
        el('ttm-setup').hidden=configured && !!status.policy;
        text('ttm-setup-state',!configured?'Шаг 1 из 3: сохраните подключение.':!status.policy?'Шаг 2 из 3: выберите сети или сам роутер для VPN.':routerSelected(status.policy)?'Подключите VPN и проверьте доступ с роутера и выбранных устройств.':'Шаг 3 из 3: подключите VPN и проверьте сайты из выбранной сети.');
        renderProfiles();
        text('ttm-protection-note',status.enabled && !status.process_running?'Интернет выбранных сетей заблокирован до запуска клиента или явного отключения VPN.':
            status.enabled?'Отключение вернёт трафик выбранных сетей провайдеру без VPN.':'Выбранные сети используют обычное подключение к Интернету.');
        text('ttm-trial-hint',status.enabled?'На проверку будет 3 минуты':'VPN выключен');
        var labels={disabled:'VPN выключен',paused_protected:'VPN на паузе',blocked_or_start_failed:'Клиент остановлен',tun_ready_unverified:'Клиент запущен'};
        text('ttm-state',labels[status.state] || 'Неизвестное состояние'); el('ttm-state').dataset.state=status.state; text('ttm-version',status.version);
        text('ttm-host',status.hostname || 'Подключение ещё не импортировано');
        text('ttm-process',status.process_running ? 'Запущен' : 'Не запущен'); text('ttm-tun',status.interface_up ? 'tt0' : 'Нет TUN');
        text('ttm-counter',(status.rx_bytes/1048576).toFixed(2) + ' / ' + (status.tx_bytes/1048576).toFixed(2) + ' MiB');
        text('ttm-age',dateLabel(status.timestamp,'Дата неизвестна')); text('ttm-last',(status.operations||[]).length?operationLabel(status.operations[0]):'Нет записей');
        var fresh = statusFresh(status);
        controls(fresh);
        if (!pending && !fresh) {
            message('Статус не обновляется. Последнее обновление: '+dateLabel(status.timestamp,'дата неизвестна')+'. Нажмите «Обновить данные», чтобы запросить новый статус контроллера.',true);
            statusNotice=true;
        } else if (!pending && status.health && !status.health.details_ready) {
            message(status.health.error==='nvram_unavailable'?'Не удалось получить сведения о Wi-Fi от роутера. Состояние клиента обновлено; редактирование маршрутизации временно недоступно.':'Сбор сведений о сетях не завершился вовремя. Состояние клиента обновлено; редактирование маршрутизации временно недоступно.',true);
            statusNotice=true;
        } else if (statusNotice && !pending) { message('Статус обновлён.',false); statusNotice=false; }
        reconcileNetworks(status);
        text('ttm-network-warnings',(status.network_warnings||[]).join('\n'));
        el('ttm-network-warnings').hidden=!(status.network_warnings||[]).length;
        renderWifiInventory(inventoryOrEmpty(status));
        text('ttm-tun-address',(status.tunnel_addresses||[]).join(', ')||'Не назначен');
        var elapsed=status.client_uptime_seconds;
        text('ttm-client-uptime',status.process_running && Number.isFinite(elapsed)?Math.floor(elapsed/86400)+' сут. '+Math.floor(elapsed%86400/3600)+' ч '+Math.floor(elapsed%3600/60)+' мин':'Клиент остановлен / нет данных');
        var observation=status.traffic_observation;
        if (!fresh || observation && !root.TTM_PREVIEW && (!Number.isFinite(observation.checked_at) || Math.abs(routerNow()-observation.checked_at)>150)) observation=null;
        renderSummary(status,observation);
        var observationLabels={sampling:'Первый снимок получен; ожидание следующего',traffic_observed:'Пакеты прошли через TUN в обе стороны',idle:'Двусторонний трафик за интервал не наблюдался — возможен простой',counters_reset:'Счётчики сброшены; ожидание нового интервала',incomplete:'Часть правил или маршрутов отсутствует'};
        text('ttm-auto-traffic',observation?dateLabel(observation.checked_at,'Дата неизвестна')+' · '+(observationLabels[observation.state]||'Результат неизвестен')+(observation.interval_seconds?' · за '+observation.interval_seconds+' с: отправлено '+observation.sent_packets+', получено '+observation.received_packets:''):'Нет свежего наблюдения. При работающем клиенте снимки обновляются примерно раз в минуту.');
        var updates=status.client_updates||{}, check=updates.check;
        text('ttm-client-version',(updates.installed||{}).version||(check||{}).installed_version||'Нажмите «Проверить обновления»');
        text('ttm-client-installed-at',dateLabel((updates.installed||{}).installed_at,'Дата неизвестна'));
        var history=updates.last_check||check;
        text('ttm-client-checked-at',dateLabel((history||{}).checked_at,'Ещё не выполнялась')+(history&&history.channel!==updates.channel?' · '+history.channel:''));
        el('ttm-nightly').checked=updates.channel==='nightly';
        text('ttm-client-update',!check?(updates.installed?'После установки или смены канала повторите проверку':'Проверьте доступные сборки'):check.state==='not_published'?(updates.channel==='nightly'?'Официальная nightly для ARM64 не опубликована':'Подходящий официальный релиз не найден'):check.state==='current'?'Установлен актуальный релиз':check.candidate?check.candidate.tag+' · '+check.candidate.channel+(check.state==='older'?' · старее установленной':check.state==='incompatible'?' · версия не распознана, установка заблокирована':''):'Результат неизвестен');
        text('ttm-update-summary',updates.recovery_pending?'Нужно восстановление':updates.trial?'Нужно подтверждение':
            check && check.state==='available'?'Есть обновление':updates.installed?'Версия '+updates.installed.version:'Проверить');
        if (updates.recovery_pending || updates.trial) el('ttm-updates').open=true;
        el('ttm-client-trial').hidden=!updates.trial;
        text('ttm-client-trial-state',updates.trial?'Обновление применено временно. Проверьте сайты из выбранной сети и подтвердите в течение '+updates.trial.remaining_seconds+' с. Без подтверждения контроллер вернёт предыдущую версию.':'');
        el('ttm-rollback-client').hidden=!(updates.rollback_available || updates.recovery_pending);
        var metrics=status.metrics;
        if (!metrics || !lastMetrics || metrics.process_start!==lastMetrics.process_start) lastCpu='—';
        if (metrics && lastMetrics && metrics.process_start===lastMetrics.process_start && metrics.system_ticks>lastMetrics.system_ticks && metrics.cpu_ticks>=lastMetrics.cpu_ticks)
            lastCpu=((metrics.cpu_ticks-lastMetrics.cpu_ticks)/(metrics.system_ticks-lastMetrics.system_ticks)*metrics.cpu_count*100).toFixed(1)+'% одного ядра';
        text('ttm-resources',metrics?'Память '+(metrics.rss_kib/1024).toFixed(1)+' MiB · CPU '+lastCpu:'Нет данных процесса');
        if (metrics && (!lastMetrics || metrics.system_ticks!==lastMetrics.system_ticks)) lastMetrics=metrics;
        if (!metrics) lastMetrics=null;
        text('ttm-update-requirements',updates.recovery_pending?'Незавершённое обновление: требуется восстановление предыдущего клиента.':updates.dependencies_ready?'':'Для установки нужны curl, GnuPG, tar, timeout и od из Entware. Поиск обновлений требует curl.');
        text('ttm-guard',({disabled:'Отключена',unverified:'Проверка недоступна',installed_unverified:'Блокировка настроена; тест обрыва ещё не выполнен',incomplete:'Часть защитных правил отсутствует'})[(status.diagnostics||{}).guard]||'Нет данных');
        if (observation && observation.rules_checked) text('ttm-guard','Правила и маршрут проверены; тест обрыва ещё не выполнен');
        var startup=(status.diagnostics||{}).startup;
        text('ttm-startup',startup ? (startup.blockers||[]).map(function (code) { return startErrors[code]||code; }).concat((startup.notes||[]).includes('tun_load_on_start')?['TUN будет загружен автоматически при запуске.']:[]).join(' ') : '');
        el('ttm-startup').hidden=!el('ttm-startup').textContent;
        text('ttm-diagnostics',JSON.stringify({diagnostics:status.diagnostics||{},operations:publicDiagnostics(status).operations},null,2));
        renderTransaction(status);
    }

    var merlinAccessMessage='Сессия Merlin завершена или доступ отклонён. Войдите в панель роутера снова.';
    function merlinAccessDenied(status, url, body) {
        if (status===401 || status===403) return true;
        if (url) {
            var target=new URL(url,location.href);
            if (target.origin===location.origin && target.pathname==='/Main_Login.asp') return true;
        }
        // Merlin can return HTTP 200 with a standalone login redirect inside
        // an HTML/head wrapper. Normal start_apply.htm only mentions that path
        // inside a conditional check. Never parse or execute the returned HTML.
        var wrapper=body.match(/^\s*<html>\s*<head>([\s\S]*?)<\/head>\s*<\/html>\s*$/i);
        return /^\s*<script>\s*(?:window\.)?top\.location\.href\s*=\s*(["'])\/Main_Login\.asp\1\s*;?\s*<\/script>\s*$/i.test(wrapper?wrapper[1]:body);
    }
    function refresh() {
        if (root.TTM_PREVIEW) { render(root.TTM_PREVIEW); return; }
        if (pending || statusRequest) return;
        var request=statusRequest=new XMLHttpRequest();
        request.open('GET','/user/trusttunnel/status.json?t='+Date.now(),true); request.timeout=5000;
        function unavailable(reason) {
            statusReachable=false; controls(false);
            if (!unresolvedOperation) { statusNotice=true; message(reason,true); }
        }
        request.onload=function () {
            if (request!==statusRequest) return;
            statusRequest=null;
            try {
                if (request.status!==200) throw new Error('Unavailable');
                observeServerTime(request.getResponseHeader('Date')); render(JSON.parse(request.responseText));
            } catch (_) {
                unavailable(merlinAccessDenied(request.status,request.responseURL,request.responseText)?
                    merlinAccessMessage:'Не удалось прочитать статус. Нажмите «Обновить данные».');
            }
        };
        request.onerror=request.ontimeout=function () {
            if (request!==statusRequest) return;
            statusRequest=null;
            unavailable('Нет связи с панелью ASUSWRT. Повторяем запрос статуса.');
        };
        request.send();
    }
    async function wire(command,expected) {
        if (!/^start_ttm_[a-z0-9_]+$/.test(command)||command.length>127) throw new Error('Некорректная команда.');
        var form = document.forms.ttm_form;
        form.elements.amng_custom.disabled=true; form.elements.amng_custom.value='';
        form.elements.action_script.value=command;
        form.elements.current_page.value = form.elements.next_page.value = location.pathname.substring(1);
        // start_apply.htm contains parent-navigation scripts. Consume its HTML
        // as inert data, never load it in an iframe during a multipart transfer.
        var controller=new AbortController(), lookup=isLookup(expected);
        if (lookup) expected.controller=controller;
        var timer=root.setTimeout(function () { controller.abort(); },lookup?6000:15000);
        try {
            var response=await root.fetch(form.getAttribute('action'),{method:'POST',
                credentials:'same-origin',body:new URLSearchParams(new FormData(form)),signal:controller.signal});
            if (merlinAccessDenied(response.status,response.url,'') ||
                (response.ok && merlinAccessDenied(response.status,response.url,await response.text()))) {
                var denied=new Error(merlinAccessMessage); denied.rejected=true; throw denied;
            }
            if (!response.ok) throw new Error('Приём команды не подтверждён (HTTP '+response.status+'). Проверьте результат перед повтором.');
        } finally { root.clearTimeout(timer); }
    }
    function delay(ms) { return new Promise(function (resolve) { root.setTimeout(resolve,ms); }); }
    async function poll(file,check,timeout,lookup) {
        var deadline=monotonicNow()+timeout, failures=0;
        function cancelled() { if (lookup && lookup.cancelled) throw new Error('Ожидание завершено. Результат проверки появится в истории, если роутер получит команду.'); }
        while (monotonicNow()<deadline) {
            await delay(1000);
            cancelled();
            var received=false, controller=new AbortController(), denied=false;
            if (lookup) lookup.controller=controller;
            var timer=root.setTimeout(function () { controller.abort(); },Math.min(5000,Math.max(1,deadline-monotonicNow())));
            try { var response=await root.fetch('/user/trusttunnel/'+file+'.json?t='+Date.now(),{cache:'no-store',credentials:'same-origin',signal:controller.signal});
                denied=merlinAccessDenied(response.status,response.url,'');
                if (response.ok && !denied) {
                    var body=await response.text();
                    denied=merlinAccessDenied(response.status,response.url,body);
                    if (!denied && !(lookup && lookup.cancelled)) {
                        observeServerTime(response.headers.get('Date'));
                        var value=JSON.parse(body);
                        if (file==='status') render(value);
                        received=true;
                        if (check(value)) return value;
                        if (lookup && !lookup.accepted && (value.operations||[]).some(function (op) {
                            return op.id===lookup.id && op.action===lookup.action && op.state==='running';
                        })) {
                            lookup.accepted=true;
                            deadline=monotonicNow()+45000;
                            controls(false);
                        }
                    }
                }
            } catch (_) { /* A timeout never means successful completion. */ }
            finally { root.clearTimeout(timer); }
            // A later denial while reading status says nothing about the
            // command already sent. Keep its ID for reconciliation after login.
            cancelled();
            if (denied) throw new Error(merlinAccessMessage);
            if (lookup) {
                failures=received?0:failures+1;
                if (failures>=2) throw new Error('Связь с ASUSWRT прервалась. Можно проверить результат без повторной отправки команды.');
            }
        }
        if (lookup) throw new Error(lookup.accepted?'Проверка ещё не завершена. Проверьте результат позже.':
            'ASUSWRT не подтвердил запуск проверки. Очередь команд может быть занята.');
        throw new Error('Подтверждение не получено. Результат неизвестен: обновите статус перед повторной операцией.');
    }
    function completedOperation(status, expected) {
        return (status.operations||[]).find(function (op) {
            return op.id===expected.id && op.action===expected.action && (op.state==='succeeded' || op.state==='failed');
        });
    }
    async function waitOperation(expected) {
        var lookup=isLookup(expected);
        var status=await poll('status',function (s) { return !!completedOperation(s,expected); },
            lookup?10000:360000,lookup?expected:null);
        var op=completedOperation(status,expected);
        unresolvedOperation=null;
        if (op.state!=='succeeded') {
            if (op.code==='apply_failed' && status.transaction && status.transaction.id===op.id) {
                // A failed migration can advance the revision before recovery.
                // Discard only the submitted policy, never unrelated form drafts.
                if (op.action==='policy' && policyTrial && policyTrial.id===op.id) {
                    delete dirty.policy;
                    initialized=false;
                }
                message('',false); return;
            }
            if (op.code==='revision_conflict' && !el('ttm-conflict').hidden) { message('',false); return; }
            throw new Error(op.code==='revision_conflict'?'Настройки изменены в другой вкладке. Обновите данные перед сохранением.':
                startErrors[op.code] || (op.code==='apply_failed'?'Не удалось применить настройки. Проверьте диагностику.':'Операция завершилась ошибкой. Подробности в диагностике.'));
        }
        if (expected.onSuccess) expected.onSuccess(op,status);
        if (op.action==='status') { statusNotice=false; message('Статус обновлён.',false); }
        else if (op.action==='profile_check') {
            var checkResult=(status.profiles||{}).check;
            if (checkResult && checkResult.operation!==op.id) checkResult=null;
            message(probeLabel(checkResult)||'Результат проверки устарел.',!checkResult || checkResult.state!=='ok');
        } else if (lookup) {
            var result=(status.client_updates||{}).check, version=result && result.candidate && result.candidate.tag;
            message(result && result.state==='current'?'Установлена актуальная версия клиента.':
                result && result.state==='available' && version?'Доступна версия '+version+'.':'Проверка обновлений завершена.',false);
        } else message(op.code==='confirmation_required'?'':'Операция выполнена.',false);
    }
    async function submitOperation(command,id,action,onSuccess) {
        var expected={id:id,action:action,onSuccess:onSuccess};
        unresolvedOperation=expected;
        if (isLookup(expected)) { message('',false); controls(false); }
        try { await wire(command,expected); }
        catch(e) {
            if (expected.cancelled) throw new Error('Ожидание завершено. Повторная команда не отправлена.');
            if (e.rejected) { unresolvedOperation=null; throw e; }
            throw new Error('Роутер не подтвердил приём команды. Нажмите «Проверить результат» перед повтором.');
        }
        await waitOperation(expected);
    }
    async function busy(task) {
        if (!latest||monotonicNow()-lastSeen>15000||pending||unresolvedOperation) throw new Error('Дождитесь актуального статуса и проверьте результат предыдущей операции.');
        if (queueBlocked()) throw new Error('Команда не отправлена. ASUSWRT ожидает запуска Samba.');
        stopRefresh(); pending=true; controls(false);
        try { return await task(); }
        finally { pending=false; controls(true); refresh(); }
    }
    async function save(kind,data) {
        if (root.TTM_PREVIEW) { message('Демонстрация: конфигурация проверена; сохранение на роутер не выполнялось.',false); return; }
        if (!root.isSecureContext||location.protocol!=='https:'||!root.crypto.subtle) throw new Error('Для приватного сохранения откройте WebUI роутера по HTTPS.');
        await busy(async function () {
            var id=root.TTMTransfer.id(root.crypto), envelope={version:1,revision:editRevision,kind:kind,data:data};
            try {
            if (kind==='policy') policyTrial={id:id,before:latest.policy,after:data};
            var count=root.TTMTransfer.count(envelope); await wire('start_ttm_begin_'+id+'_'+count);
            var state=await poll('transfer',function (s) { return s.id===id&&s.state==='receiving'; },30000);
            var parts=await root.TTMTransfer.encrypt(envelope,id,state.public_key,root.crypto);
            for (var i=0;i<parts.length;i++) {
                message('Передача конфигурации: '+Math.round(i/parts.length*100)+'%.',false);
                await wire(root.TTMTransfer.event(id,i,parts[i]));
                await poll('transfer',function (s) { return s.id===id && s.next===i+1; },20000);
            }
            await submitOperation('start_ttm_commit_'+id,id,kind,function (op,status) {
                delete dirty[kind]; editRevision=op.revision||status.revision; updateDirty();
                if (kind==='endpoint' || kind==='profile_add' || kind==='profile_replace') {
                    root.ttmClearConnection(); el('ttm-replace-connection').open=false;
                }
                if (kind==='profile_settings') delete dirty.endpoint_settings;
                if (kind==='profile_failover') fillFailover(profiles());
                renderProfiles();
            });
            } catch(e) {
                // After a lost commit reply, an abort could cancel a command
                // that is still being applied. Check the original result first.
                if (!unresolvedOperation) try { await wire('start_ttm_abort_'+id); } catch (_) { /* Preserve the original error. */ }
                throw e;
            }
        });
    }
    root.ttmSaveExclusions=async function () { try {
        if (dirty.endpoint) throw new Error('Сначала сохраните или очистите изменения подключения.');
        if (!(latest && latest.endpoint && latest.endpoint.configured)) throw new Error('Сначала сохраните подключение.');
        await save('exclusions',{exclusions:root.TTMConnection.exclusionsFromFields([el('ttm-exclusion-domains').value,el('ttm-exclusion-networks').value].join('\n'))});
    } catch(e) { message(e.message,true); } };
    root.ttmSetup=function () { root.ttmView(latest && latest.endpoint && latest.endpoint.configured?'networks':'connection'); };
    root.ttmSaveSettings=async function () { try {
        if (dirty.endpoint) throw new Error('Сначала сохраните или очистите новое подключение.');
        if (!(latest && latest.endpoint && latest.endpoint.configured)) throw new Error('Сначала сохраните подключение.');
        var mtu=Number(el('ttm-setting-mtu').value);
        if (!Number.isInteger(mtu) || mtu<1280 || mtu>1500) throw new Error('MTU должен быть целым числом от 1280 до 1500.');
        var settings={protocol:el('ttm-setting-protocol').value,anti_dpi:el('ttm-setting-anti-dpi').checked,mtu:mtu};
        if (pickedId===profiles().active) await save('endpoint_settings',settings);
        else await save('profile_settings',{id:pickedId,settings:settings});
    } catch(e) { message(e.message,true); } };
    root.ttmSaveEndpoint=async function () { try {
        var endpoint=readEndpoint(), name=el('ttm-new-name').value.trim(), book=profiles();
        if (!profileConfigured && !name) { await save('endpoint',endpoint); return; }
        if (profileConfigured) delete endpoint.exclusions;
        if (replacingId) { await save('profile_replace',{id:replacingId,endpoint:endpoint}); return; }
        await save('profile_add',{name:profileName(name || 'Профиль '+(book.items.length+1)),endpoint:endpoint});
    } catch(e) { message(e.message,true); } };
    root.ttmToggle = function () {
        if (!latest || el('ttm-toggle').disabled) return;
        return root.ttmAction(connectionAction(latest));
    };
    root.ttmAction = async function (action) { try {
        if (action==='pause' && !root.confirm('Приостановить VPN? Выбранные устройства потеряют доступ в интернет. Блокировка сохранится.')) return;
        if (action==='disable' && !root.confirm('Отключить VPN? Трафик выбранных сетей пойдёт через провайдера без VPN.')) return;
        if (action==='rollback_client' && !root.confirm('Вернуть предыдущую проверенную версию CLI? VPN будет перезапущен; блокировка обхода сохранится.')) return;
        if (action==='confirm_client' && !root.confirm('Подтвердить новую версию CLI? Проверьте сайты и внешний IP с устройства выбранной сети.')) return;
        if (action==='policy') { await save('policy',policy()); return; }
        if (['start','pause','restart','disable','diagnostics','check_updates','channel_stable','channel_nightly','confirm_client','rollback_client'].indexOf(action)<0) throw new Error('Неизвестное действие');
        if (root.TTM_PREVIEW) { message('Демонстрация: команда не отправлена на роутер.',false); return; }
        activeAction=action;
        await busy(async function () { var id=root.TTMTransfer.id(root.crypto); await submitOperation('start_ttm_do_'+id+'_'+action,id,action); });
    } catch(e) { message(e.message,true); } finally { activeAction=null; controls(true); } };
    // Only read-only checks may be dismissed. A lost write still requires
    // reconciliation by its original ID, as before. No POST is replayed.
    root.ttmStopLookup=function () {
        if (!isLookup(unresolvedOperation)) return;
        unresolvedOperation.cancelled=true;
        if (unresolvedOperation.controller) unresolvedOperation.controller.abort();
        unresolvedOperation=null;
        controls(true);
        message('Ожидание завершено. Повторная команда не отправлена.',false);
    };
    root.ttmCheckOperation=async function () {
        if (!unresolvedOperation || pending) return;
        stopRefresh(); pending=true; message('',false); controls(false);
        try { await waitOperation(unresolvedOperation); }
        catch(e) { message(e.message,true); }
        finally { pending=false; controls(true); }
    };
    root.ttmUpdateClient=async function () { try {
        var update=(latest.client_updates||{}).check;
        if (!update || ['available','older'].indexOf(update.state)<0 || !update.candidate) throw new Error('Сначала проверьте обновления.');
        if (!root.confirm((update.state==='older'?'Перейти с '+update.installed_version+' на более старую сборку ':'Установить ')+update.candidate.tag+'? Работающий VPN будет перезапущен. При ошибке запуска будет выполнен откат. Для работающего VPN подтвердите новую версию в течение 5 минут после проверки сайтов, иначе вернётся предыдущая.')) return;
        if (root.TTM_PREVIEW) { message('Демонстрация: обновление не устанавливается.',false); return; }
        await busy(async function () {
            var id=root.TTMTransfer.id(root.crypto), action=update.state==='older'?'downgrade_client':'update_client';
            await submitOperation('start_ttm_do_'+id+'_'+action+'_'+update.id,id,action);
        });
    } catch(e) { message(e.message,true); } };
    root.ttmTransaction=async function (action) { try {
        if (['confirm','rollback'].indexOf(action)<0||!latest.transaction || el('ttm-'+action).disabled) return;
        if (root.TTM_PREVIEW) { message('Демонстрация: подтверждение не отправлено.',false); return; }
        await busy(async function () { await wire('start_ttm_'+action+'_'+latest.transaction.id);
            await poll('status',function (s) { return !s.transaction; },90000); message('Пробное применение завершено.',false);
        });
    } catch(e) { message(e.message,true); } };
    function download(value,name) {
        var url = URL.createObjectURL(new Blob([JSON.stringify(value,null,2)+'\n'],{type:'application/json'})), a=document.createElement('a');
        a.href=url; a.download=name; document.body.appendChild(a); a.click(); a.remove(); root.setTimeout(function () { URL.revokeObjectURL(url); },1000);
    }
    root.ttmExportPolicy = function () { try { download(policy(),'trusttunnel-policy.json'); message('Политика скачана. Импорт по SSH: trusttunnel.sh import-policy /tmp/trusttunnel-policy.json',false); } catch(e) { message(e.message,true); } };
    root.ttmConnectionMode = function (mode) {
        el('ttm-manual').hidden=mode!=='manual'; el('ttm-link-panel').hidden=mode!=='link';
        el('ttm-tab-manual').setAttribute('aria-selected',String(mode==='manual')); el('ttm-tab-link').setAttribute('aria-selected',String(mode==='link'));
    };
    var fields = {hostname:'hostname',addresses:'addresses',username:'username',password:'password',protocol:'protocol',certificate:'certificate',anti_dpi:'anti-dpi',mtu:'mtu',wan_if:'wan'};
    function readEndpoint() {
        var result={}; Object.keys(fields).forEach(function (key) { var field=el('ttm-'+fields[key]); result[key]=key==='anti_dpi'?field.checked:field.value; });
        result.dns_upstreams=importedDns===null?el('ttm-upstreams').value:importedDns.slice();
        result.exclusions=[el('ttm-exclusion-domains').value,el('ttm-exclusion-networks').value].filter(Boolean).join('\n');
        return root.TTMConnection.endpointFromFields(result);
    }
    function fillExclusions(values) {
        var exclusions=root.TTMConnection.splitExclusions(values);
        el('ttm-exclusion-domains').value=exclusions.domains.join('\n'); el('ttm-exclusion-networks').value=exclusions.networks.join('\n'); renderExclusionList();
    }
    function exclusionValues() { return root.TTMConnection.exclusionsFromFields([el('ttm-exclusion-domains').value,el('ttm-exclusion-networks').value].join('\n')); }
    function renderExclusionList() {
        var box=el('ttm-exclusion-list'); box.textContent='';
        var warning=el('ttm-exclusion-warning');
        warning.hidden=true; text('ttm-exclusion-title','Проверьте исключения');
        try {
            var values=exclusionValues();
            text('ttm-exclusion-title',values.length?countLabel(values.length,['исключение','исключения','исключений']):'Исключений нет');
            if (values.length && routerSelected(latest && latest.policy)) {
                warning.hidden=false; warning.textContent='Исключения несовместимы с VPN на самом роутере.';
            } else if (values.some(function (v) {return v==='0.0.0.0/0'||v.startsWith('*:');})) {
                warning.hidden=false; warning.textContent='Это правило может вывести большой объём трафика или DNS в обход VPN.';
            }
            values.forEach(function (rule) {
            var row=document.createElement('div'), label=document.createElement('span'), remove=document.createElement('button'); row.className='ttm-exclusion-item';
            label.textContent=rule; remove.type='button'; remove.className='iconbtn'; remove.appendChild(icon('X')); remove.setAttribute('aria-label','Удалить исключение '+rule);
            remove.addEventListener('click',function () { try { fillExclusions(exclusionValues().filter(function (item) { return item!==rule; })); markDirty('exclusions'); } catch(e) { message(e.message,true); } });
            row.appendChild(label); row.appendChild(remove); box.appendChild(row);
        }); } catch (_) { box.textContent='Исправьте формат в режиме «Списком».'; }
    }
    root.ttmAddExclusion=function () { try {
        var value=el('ttm-new-exclusion').value.trim();
        if (/^https?:\/\//i.test(value)) {
            var url=new URL(value);
            if (url.username || url.password) throw new Error('URL с учётными данными не принимается. Введите только домен.');
            value=url.hostname;
            if (!root.confirm('Добавить исключение для всего домена '+value+' и его поддоменов? Путь, порт и параметры ссылки не ограничивают это правило. Трафик пойдёт без VPN.')) return;
        }
        var next=exclusionValues().concat([value]);
        fillExclusions(root.TTMConnection.exclusionsFromFields(next)); markDirty('exclusions'); el('ttm-new-exclusion').value='';
    } catch(e) { message(e.message,true); } };
    function fillEndpoint(endpoint) { Object.keys(fields).forEach(function (key) { var field=el('ttm-'+fields[key]), value=endpoint[key];
        if (key==='anti_dpi') field.checked=value; else field.value=Array.isArray(value)?value.join('\n'):value;
    });
        importedDns=endpoint.dns_upstreams.slice();
        el('ttm-upstreams').value=importedDns.join('\n'); el('ttm-upstreams').readOnly=true;
        if (!profileConfigured) fillExclusions(endpoint.exclusions||[]);
        text('ttm-dns-hint',importedDns.length?'DNS из конфигурации tt://. Значение сохраняется без изменений.':'В конфигурации tt:// DNS не задан. Для запуска нужна конфигурация с DNS.');
    }
    root.ttmParseLink = function () { try {
        var result=root.TTMConnection.parseLink(el('ttm-link').value.trim()); fillEndpoint(result.endpoint); el('ttm-link').value='';
        markDirty('endpoint'); root.ttmConnectionMode('manual'); message('Ссылка разобрана.'+(result.name?' Профиль: '+result.name+'.':'')+' Проверьте параметры перед сохранением.'+(result.warnings.length?' '+result.warnings.join(' '):''),false,'ttm-connection-message');
    } catch(e) { message(e.message,true,'ttm-connection-message'); } };
    root.ttmExportEndpoint = function () { try { var endpoint=readEndpoint(); download(endpoint,'trusttunnel-endpoint.json');
        message('Конфигурация проверена и скачана. Примените её по SSH по инструкции ниже. На роутере пока ничего не изменено.',false,'ttm-connection-message');
    } catch(e) { message(e.message,true,'ttm-connection-message'); } };
    root.ttmShowPassword = function (show) { el('ttm-password').type=show?'text':'password'; };
    root.ttmClearConnection = function () {
        el('ttm-endpoint-form').reset(); importedDns=null; el('ttm-upstreams').readOnly=false;
        text('ttm-dns-hint','Для ручного подключения укажите DNS здесь.');
        el('ttm-new-name').value=''; el('ttm-link').value=''; el('ttm-show-password').checked=false;
        root.ttmShowPassword(false); replacingId=null; delete dirty.endpoint;
        if (!profileConfigured || !dirty.exclusions) {
            delete dirty.exclusions; fillExclusions((latest && latest.endpoint||{}).exclusions||[]);
        }
        if (latest) renderProfiles();
        updateDirty(); controls(true); message('Данные подключения очищены из формы.',false,'ttm-connection-message');
    };
    root.ttmImportFile=async function (input) { try {
        var file=input.files[0]; if (!file) return; if (file.size>65536) throw new Error('Файл превышает 64 КиБ.');
        var source=await file.text(), endpoint=source.trim().startsWith('tt://')?root.TTMConnection.parseLink(source.trim()).endpoint:root.TTMConnection.endpointFromFields(JSON.parse(source));
        fillEndpoint(endpoint); markDirty('endpoint'); root.ttmConnectionMode('manual'); message('Файл загружен в форму. Проверьте данные перед сохранением.',false,'ttm-connection-message');
    } catch(e) { message('Не удалось импортировать конфигурацию. '+(e instanceof SyntaxError?'Некорректный JSON.':e.message),true,'ttm-connection-message'); } finally { input.value=''; } };
    root.ttmDownloadDiagnostics=function () { download(publicDiagnostics(latest),'trusttunnel-diagnostics.json'); };
    root.done_validating = function () { refresh(); };
    root.ttmInitial = function () {
        if (typeof root.show_menu==='function') root.show_menu();
        function disclosure(buttonId,panelId) {
            var button=el(buttonId), panel=el(panelId);
            button.addEventListener('click',function () {
                panel.hidden=!panel.hidden; button.setAttribute('aria-expanded',String(!panel.hidden));
                if (!panel.hidden && panel.querySelector('input,textarea')) panel.querySelector('input,textarea').focus();
            });
        }
        var menu=el('ttm-advanced-actions');
        document.addEventListener('click',function (event) {
            if (menu.open && (!menu.contains(event.target) || event.target.closest('button'))) menu.open=false;
        });
        document.addEventListener('keydown',function (event) {
            if (menu.open && event.key==='Escape') { menu.open=false; menu.querySelector('summary').focus(); }
        });
        disclosure('ttm-alpha','ttm-alpha-info');
        disclosure('ttm-new-rule','ttm-one');
        disclosure('ttm-bulk-toggle','ttm-bulk');
        initProfiles();
        el('ttm-replace-connection').addEventListener('toggle',function () {
            if (!this.open && !profileConfigured) this.open=true;
        });
        el('ttm-new-exclusion').addEventListener('keydown',function (e) {if (e.key==='Enter') {e.preventDefault();root.ttmAddExclusion();}});
        el('ttm-picker').addEventListener('input',filterPicker);
        el('ttm-add-picked').addEventListener('click',addPicked);
        el('ttm-picker').querySelectorAll('[data-close]').forEach(function (button) {
            button.addEventListener('click',function () { el('ttm-picker').close(); });
        });
        el('ttm-include-router').addEventListener('change',updateCount);
        root.setInterval(function () { if (trialClock) tickTrial(); },1000);
        var tabs=Array.from(document.querySelectorAll('[data-view-button]'));
        tabs.forEach(function (button,index) {
            var name=button.dataset.viewButton, panel=document.querySelector('[data-view="'+name+'"]');
            button.id='ttm-nav-'+name; panel.id='ttm-view-'+name; button.setAttribute('aria-controls',panel.id);
            panel.setAttribute('role','tabpanel'); panel.setAttribute('aria-labelledby',button.id);
            button.addEventListener('keydown',function (event) {
                var next=event.key==='ArrowRight'?(index+1)%tabs.length:event.key==='ArrowLeft'?(index+tabs.length-1)%tabs.length:event.key==='Home'?0:event.key==='End'?tabs.length-1:null;
                if (next!==null) { event.preventDefault(); root.ttmView(tabs[next].dataset.viewButton); tabs[next].focus(); }
            });
        });
        ['ttm-endpoint-form','ttm-link-panel','ttm-policy-fields','ttm-local-access','ttm-settings-form','ttm-exclusions'].forEach(function (id) {
            el(id).addEventListener('input',function (event) {
                if (event.target.id==='ttm-new-exclusion' || event.target.id==='ttm-show-password' || event.target.classList.contains('ttm-network-mode')) return;
                if (/^ttm-exclusion-/.test(event.target.id)) renderExclusionList();
                markDirty(id==='ttm-settings-form'?'endpoint_settings':(id==='ttm-policy-fields'||id==='ttm-local-access')?'policy':/^ttm-exclusion-/.test(event.target.id)?'exclusions':'endpoint');
            });
        });
        root.addEventListener('beforeunload',function (event) { if (pending||unresolvedOperation||Object.keys(dirty).length) { event.preventDefault(); event.returnValue=''; } });
        root.ttmView('overview'); updateDirty();
        refresh(); if (!root.TTM_PREVIEW) root.setInterval(refresh,5000);
    };
    root.TTM=api;
}(typeof window!=='undefined'?window:globalThis));
