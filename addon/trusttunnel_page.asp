<!DOCTYPE html>
<!-- trusttunnel-merlin-page-v1 -->
<html lang="ru"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Cache-Control" content="no-store">
<title>ASUSWRT-Merlin — TrustTunnel</title>
<link rel="stylesheet" href="/index_style.css"><link rel="stylesheet" href="/form_style.css">
<link rel="stylesheet" href="/user/trusttunnel/trusttunnel.0.3.1-alpha.29.css">
<script src="/js/jquery.js"></script><script src="/js/httpApi.js"></script>
<script src="/state.js"></script><script src="/general.js"></script><script src="/popup.js"></script><script src="/help.js"></script>
<script src="/user/trusttunnel/connection.js?v=0.3.1-alpha.29"></script><script src="/user/trusttunnel/transfer.js?v=0.3.1-alpha.29"></script><script src="/user/trusttunnel/trusttunnel.js?v=0.3.1-alpha.29"></script>
</head><body class="bg" onload="ttmInitial()">
<div id="TopBanner"></div><div id="Loading" class="popup_bg"></div>
<iframe name="hidden_frame" id="hidden_frame" title="Результат команды" style="display:none"></iframe>
<form name="ttm_form" method="post" action="/start_apply.htm" target="hidden_frame">
<input type="hidden" name="current_page"><input type="hidden" name="next_page">
<input type="hidden" name="group_id" value=""><input type="hidden" name="modified" value="0">
<input type="hidden" name="action_mode" value="apply"><input type="hidden" name="action_wait" value="2">
<input type="hidden" name="action_script"><input type="hidden" name="amng_custom" disabled>
<input type="hidden" name="preferred_lang" value="<% nvram_get("preferred_lang"); %>">
<input type="hidden" name="firmver" value="<% nvram_get("firmver"); %>">
</form>
<table class="content ttm-layout" style="margin:auto" cellpadding="0" cellspacing="0"><tr>
<td class="ttm-sidebar"><div id="mainMenu"></div><div id="subMenu"></div></td>
<td style="vertical-align:top"><div id="tabMenu" class="submenuBlock"></div>
<div class="FormTitle ttm-container" id="ttm-app">
<!-- Local Lucide icons, license in trusttunnel.css -->
<svg aria-hidden="true" width="0" height="0" style="position:absolute">
  <symbol id="ttm-i-Activity" viewBox="0 0 24 24"><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/></symbol>
  <symbol id="ttm-i-ArrowDownLeft" viewBox="0 0 24 24"><path d="M17 7 7 17"/><path d="M17 17H7V7"/></symbol>
  <symbol id="ttm-i-ArrowRight" viewBox="0 0 24 24"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></symbol>
  <symbol id="ttm-i-ArrowUpRight" viewBox="0 0 24 24"><path d="M7 7h10v10"/><path d="M7 17 17 7"/></symbol>
  <symbol id="ttm-i-Cable" viewBox="0 0 24 24"><path d="M17 19a1 1 0 0 1-1-1v-2a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2a1 1 0 0 1-1 1z"/><path d="M17 21v-2"/><path d="M19 14V6.5a1 1 0 0 0-7 0v11a1 1 0 0 1-7 0V10"/><path d="M21 21v-2"/><path d="M3 5V3"/><path d="M4 10a2 2 0 0 1-2-2V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2a2 2 0 0 1-2 2z"/><path d="M7 5V3"/></symbol>
  <symbol id="ttm-i-Check" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></symbol>
  <symbol id="ttm-i-ChevronDown" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></symbol>
  <symbol id="ttm-i-CircleAlert" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></symbol>
  <symbol id="ttm-i-CirclePause" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="10" x2="10" y1="15" y2="9"/><line x1="14" x2="14" y1="15" y2="9"/></symbol>
  <symbol id="ttm-i-CodeXml" viewBox="0 0 24 24"><path d="m18 16 4-4-4-4"/><path d="m6 8-4 4 4 4"/><path d="m14.5 4-5 16"/></symbol>
  <symbol id="ttm-i-Download" viewBox="0 0 24 24"><path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/></symbol>
  <symbol id="ttm-i-Ellipsis" viewBox="0 0 24 24"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></symbol>
  <symbol id="ttm-i-EthernetPort" viewBox="0 0 24 24"><path d="m15 20 3-3h2a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2l3 3z"/><path d="M6 8v1"/><path d="M10 8v1"/><path d="M14 8v1"/><path d="M18 8v1"/></symbol>
  <symbol id="ttm-i-Globe" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></symbol>
  <symbol id="ttm-i-History" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></symbol>
  <symbol id="ttm-i-House" viewBox="0 0 24 24"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></symbol>
  <symbol id="ttm-i-Info" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></symbol>
  <symbol id="ttm-i-Laptop" viewBox="0 0 24 24"><path d="M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z"/><path d="M20.054 15.987H3.946"/></symbol>
  <symbol id="ttm-i-LayoutDashboard" viewBox="0 0 24 24"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></symbol>
  <symbol id="ttm-i-List" viewBox="0 0 24 24"><path d="M3 5h.01"/><path d="M3 12h.01"/><path d="M3 19h.01"/><path d="M8 5h13"/><path d="M8 12h13"/><path d="M8 19h13"/></symbol>
  <symbol id="ttm-i-Monitor" viewBox="0 0 24 24"><rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/></symbol>
  <symbol id="ttm-i-MonitorSmartphone" viewBox="0 0 24 24"><path d="M18 8V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h8"/><path d="M10 19v-3.96 3.15"/><path d="M7 19h5"/><rect width="6" height="10" x="16" y="12" rx="2"/></symbol>
  <symbol id="ttm-i-Package" viewBox="0 0 24 24"><path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><polyline points="3.29 7 12 12 20.71 7"/><path d="m7.5 4.27 9 5.15"/></symbol>
  <symbol id="ttm-i-Pause" viewBox="0 0 24 24"><rect x="14" y="3" width="5" height="18" rx="1"/><rect x="5" y="3" width="5" height="18" rx="1"/></symbol>
  <symbol id="ttm-i-Plus" viewBox="0 0 24 24"><path d="M5 12h14"/><path d="M12 5v14"/></symbol>
  <symbol id="ttm-i-Power" viewBox="0 0 24 24"><path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/></symbol>
  <symbol id="ttm-i-RefreshCw" viewBox="0 0 24 24"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></symbol>
  <symbol id="ttm-i-RotateCw" viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></symbol>
  <symbol id="ttm-i-Route" viewBox="0 0 24 24"><circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/></symbol>
  <symbol id="ttm-i-Router" viewBox="0 0 24 24"><rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6.01 18H6"/><path d="M10.01 18H10"/><path d="M15 10v4"/><path d="M17.84 7.17a4 4 0 0 0-5.66 0"/><path d="M20.66 4.34a8 8 0 0 0-11.31 0"/></symbol>
  <symbol id="ttm-i-Search" viewBox="0 0 24 24"><path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/></symbol>
  <symbol id="ttm-i-Server" viewBox="0 0 24 24"><rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/></symbol>
  <symbol id="ttm-i-Settings2" viewBox="0 0 24 24"><path d="M14 17H5"/><path d="M19 7h-9"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/></symbol>
  <symbol id="ttm-i-Shield" viewBox="0 0 24 24"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/></symbol>
  <symbol id="ttm-i-ShieldCheck" viewBox="0 0 24 24"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></symbol>
  <symbol id="ttm-i-ShieldOff" viewBox="0 0 24 24"><path d="m2 2 20 20"/><path d="M5 5a1 1 0 0 0-1 1v7c0 5 3.5 7.5 7.67 8.94a1 1 0 0 0 .67.01c2.35-.82 4.48-1.97 5.9-3.71"/><path d="M9.309 3.652A12.252 12.252 0 0 0 11.24 2.28a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1v7a9.784 9.784 0 0 1-.08 1.264"/></symbol>
  <symbol id="ttm-i-SlidersHorizontal" viewBox="0 0 24 24"><path d="M10 5H3"/><path d="M12 19H3"/><path d="M14 3v4"/><path d="M16 17v4"/><path d="M21 12h-9"/><path d="M21 19h-5"/><path d="M21 5h-7"/><path d="M8 10v4"/><path d="M8 12H3"/></symbol>
  <symbol id="ttm-i-Smartphone" viewBox="0 0 24 24"><rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/></symbol>
  <symbol id="ttm-i-Tablet" viewBox="0 0 24 24"><rect width="16" height="20" x="4" y="2" rx="2" ry="2"/><line x1="12" x2="12.01" y1="18" y2="18"/></symbol>
  <symbol id="ttm-i-Timer" viewBox="0 0 24 24"><line x1="10" x2="14" y1="2" y2="2"/><line x1="12" x2="15" y1="14" y2="11"/><circle cx="12" cy="14" r="8"/></symbol>
  <symbol id="ttm-i-Undo2" viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/></symbol>
  <symbol id="ttm-i-Wifi" viewBox="0 0 24 24"><path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/></symbol>
  <symbol id="ttm-i-X" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></symbol>
</svg>
<header>
<div class="spread">
  <div class="flex brand">
    <svg class="mark" viewBox="0 0 36 38" fill="none" aria-hidden="true"><path d="M18 2 33 8v9c0 8-6 14-15 19C9 31 3 25 3 17V8Z" fill="#284b60" stroke="#88D9FC" stroke-width="2.3" stroke-linejoin="round"/><path d="m9 14 9-4 9 4m-9-3v16m-7-8 7-3 7 3" stroke="#99E2FF" stroke-linecap="round" stroke-width="2.5" stroke-linejoin="round"/></svg>
    <h2 class="formfonttitle">TrustTunnel</h2>
    <button class="alpha" type="button" aria-expanded="false" aria-controls="ttm-alpha-info" id="ttm-alpha">Альфа</button>
  </div>
  <div class="flex fresh"><span>Обновлено в</span> <time id="ttm-clock">—</time>
    <button type="button" class="iconbtn border" aria-label="Обновить данные" title="Обновить данные" onclick="ttmReload()"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-RefreshCw"/></svg></button>
  </div>
</div>
<p class="small" id="ttm-alpha-info" hidden>Тестовая сборка для RT-AX86U. Проверка защиты при обрыве связи и восстановлении продолжается.</p>
<nav class="ttm-navigation" role="tablist" aria-label="Настройки TrustTunnel">
  <button role="tab" type="button" data-view-button="overview" onclick="ttmView('overview')"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-LayoutDashboard"/></svg>Обзор</button>
  <button role="tab" type="button" data-view-button="networks" onclick="ttmView('networks')"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-MonitorSmartphone"/></svg><span>Сети<span class="long"> и устройства</span></span></button>
  <button role="tab" type="button" data-view-button="connection" onclick="ttmView('connection')"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Cable"/></svg>Подключение</button>
  <button role="tab" type="button" data-view-button="diagnostics" onclick="ttmView('diagnostics')"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Activity"/></svg>Диагностика</button>
</nav>
</header>
<div id="ttm-notices">
  <div id="ttm-queue-warning" class="ttm-error" role="status" hidden>ASUSWRT ожидает запуска общего доступа к диску (Samba). Команды панели временно недоступны. Статус обновится автоматически.</div>
  <div class="ttm-note" role="status" id="ttm-operation-progress" hidden></div>
  <button class="btn" id="ttm-check-operation" type="button" onclick="ttmCheckOperation()" hidden>Проверить результат</button>
  <button class="btn" id="ttm-stop-wait" type="button" onclick="ttmStopLookup()" hidden>Завершить ожидание</button>
  <div id="ttm-message" class="ttm-note" role="status" aria-live="polite"></div>
  <div id="ttm-conflict" class="ttm-error" role="alert" hidden>Настройки изменились в другой вкладке. Ваш черновик сохранён. Перед сохранением обновите данные.</div>
  <div id="ttm-setup" class="notice" hidden><span id="ttm-setup-state" class="fill"></span><button class="btn" type="button" onclick="ttmSetup()">Продолжить настройку</button></div>
  <section id="ttm-transaction" role="status" class="notice" hidden>
    <span class="signal" id="ttm-transaction-icon"></span><div class="fill">
    <div class="spread"><h3 id="ttm-trial-title"></h3><span class="time" id="ttm-time-left" role="timer" aria-live="off"></span></div>
    <p id="ttm-transaction-state"></p>
    <div class="btns">
      <button id="ttm-trial-check" class="btn" type="button" disabled hidden>Проверить VPN</button>
      <button id="ttm-confirm" class="btn main" type="button" onclick="ttmTransaction('confirm')"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Check"/></svg><span>Оставить настройки</span></button>
      <button id="ttm-rollback" class="btn soft" type="button" onclick="ttmTransaction('rollback')"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Undo2"/></svg><span>Вернуть прежние</span></button>
      <button id="ttm-recovery-details" class="btn soft" type="button" onclick="ttmView('diagnostics')" hidden>Подробности</button>
    </div></div>
  </section>
  <div id="ttm-client-trial" class="notice wrap" hidden><p id="ttm-client-trial-state"></p><button class="btn main" id="ttm-confirm-client" type="button" onclick="ttmAction('confirm_client')" disabled>Принять обновление</button></div>
</div>
<section data-view="overview" class="ttm-content">
  <div id="ttm-hero" class="panel hero muted">
    <div class="herohead">
      <div id="ttm-emblem" class="emblem neutral"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Shield"/></svg></div>
      <div class="fill"><h3 id="ttm-state">Загрузка…</h3><p class="sub" id="ttm-activity"></p></div>
      <div class="btns">
        <button id="ttm-pause" type="button" class="btn" data-runtime onclick="ttmAction('pause')" disabled hidden><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Pause"/></svg>Пауза</button>
        <button id="ttm-toggle" type="button" class="btn main" data-runtime onclick="ttmToggle()" disabled><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Power"/></svg><span>Подключить</span></button>
        <details id="ttm-advanced-actions">
          <summary class="iconbtn border" title="Дополнительные действия" aria-label="Дополнительные действия"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Ellipsis"/></svg></summary>
          <div class="panel popup">
            <button type="button" class="btn" data-runtime onclick="ttmAction('restart')" disabled><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-RotateCw"/></svg>Перезапустить</button>
            <button id="ttm-release-guards" type="button" class="btn danger" data-runtime onclick="ttmAction('disable')" disabled hidden>Снять блокировку и отключить VPN</button>
            <p class="small" id="ttm-protection-note"></p>
          </div>
        </details>
      </div>
    </div>
    <div class="stats">
      <div class="stat wider"><span class="meta"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Server"/></svg>Сервер</span><b class="value" id="ttm-host">—</b></div>
      <div class="stat"><span class="meta"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-ArrowDownLeft"/></svg>Получено</span><b id="ttm-rx">—</b></div>
      <div class="stat"><span class="meta"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-ArrowUpRight"/></svg>Отправлено</span><b id="ttm-tx">—</b></div>
      <div class="stat wider"><span class="meta"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Shield"/></svg>Блокировка обхода</span><b class="value" id="ttm-protection">—</b></div>
    </div>
  </div>
  <p id="ttm-startup" class="ttm-error" role="status" hidden></p>
  <div id="ttm-quick" class="panel" hidden>
    <div class="profile-bar">
      <label for="ttm-quick-profile">Профиль VPN</label>
      <select id="ttm-quick-profile" aria-label="Профиль VPN"></select>
      <button class="btn main compact" type="button" id="ttm-quick-switch" disabled>Переключить</button>
    </div>
    <p class="small" id="ttm-quick-state"></p>
  </div>
  <div class="title"><h3>Сети и устройства</h3><button type="button" class="link" onclick="ttmView('networks')">Изменить <svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-ArrowRight"/></svg></button></div>
  <div class="panel usage" id="ttm-usage"></div>
  <details id="ttm-updates" class="panel single">
    <summary><span class="rowicon"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Package"/></svg></span><span class="fill">Обновление клиента</span><span class="mini" id="ttm-update-summary"></span><svg class="ttm-ico chev" aria-hidden="true"><use href="#ttm-i-ChevronDown"/></svg></summary>
    <div class="inner">
    <dl class="ttm-grid"><dt>Версия клиента</dt><dd id="ttm-client-version">—</dd><dt>Установлена</dt><dd id="ttm-client-installed-at">—</dd><dt>Последняя проверка</dt><dd id="ttm-client-checked-at">—</dd><dt>Обновление</dt><dd id="ttm-client-update">—</dd></dl>
    <div class="ttm-actions"><button id="ttm-check-updates" class="btn" type="button" data-runtime onclick="ttmAction('check_updates')" disabled><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-RefreshCw"/></svg>Проверить обновления</button><button type="button" class="btn main" id="ttm-update-client" onclick="ttmUpdateClient()" disabled>Обновить клиент</button>
    <button class="btn" type="button" id="ttm-rollback-client" onclick="ttmAction('rollback_client')" disabled hidden>Вернуть предыдущую версию</button></div>
    <p id="ttm-lookup-info" class="ttm-note" role="status" hidden></p>
    <p id="ttm-update-requirements" class="ttm-error"></p>
    <label class="check"><input type="checkbox" id="ttm-nightly" onchange="ttmAction(this.checked?'channel_nightly':'channel_stable')"> Искать ночные сборки</label>
    <p class="note">При обновлении VPN перезапустится. Блокировка сохранится.</p>
    </div>
  </details>
</section>
<section class="ttm-content" data-view="networks" hidden>
  <div id="ttm-changes" hidden></div>
  <div id="ttm-editor">
    <div class="title"><h3>Через VPN</h3><span class="netsummary" id="ttm-network-count" aria-live="polite">—</span></div>
    <fieldset id="ttm-policy-fields" disabled>
    <div id="ttm-client-scope">
      <p id="ttm-network-warnings" class="ttm-error" hidden></p>
      <div class="panel networks" id="ttm-networks"></div>
      <p id="ttm-networks-empty" class="ttm-note" hidden>Список сетей пока не получен. Проверьте Wi-Fi или обновите данные.</p>
      <div class="panel portgroup">
        <div class="row portrow"><span class="rowicon"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-EthernetPort"/></svg></span><h4 class="fill">LAN-порты</h4>
          <div id="ttm-ports" class="ports"></div><span id="ttm-ports-empty" class="small">Выбор портов недоступен</span>
        </div>
        <div id="ttm-port-warnings" class="ttm-error" hidden></div>
        <div class="row"><span class="rowicon"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Router"/></svg></span><h4 class="fill"><label for="ttm-include-router">Сам роутер</label></h4>
          <label class="check"><input type="checkbox" id="ttm-include-router" aria-label="Сам роутер через VPN" aria-describedby="ttm-router-warning"><strong>Через VPN</strong></label>
        </div>
        <div id="ttm-router-warning" class="routerhelp" hidden>Внешний IPv6 роутера блокируется. При обрыве VPN сайты могут не открываться у клиентов с DNS роутера.</div>
      </div>
      <div id="ttm-client-options"><label class="check ack"><input type="checkbox" id="ttm-v6ack"><span id="ttm-ipv6-help">Блокировать IPv6 во всех выбранных сетях и на выбранных портах</span></label></div>
    </div>
    </fieldset>
    <details class="access"><summary><span class="fill">Дополнительно</span><svg class="ttm-ico chev" aria-hidden="true"><use href="#ttm-i-ChevronDown"/></svg></summary>
      <div class="inner">
      <div class="ttm-actions">
        <button type="button" class="btn" data-policy onclick="ttmSelectNetworks(true)">Выбрать все сети</button>
        <button type="button" class="btn" data-policy onclick="ttmSelectNetworks(false)">Снять выбор сетей</button>
        <button type="button" class="btn" id="ttm-export-policy" onclick="ttmExportPolicy()" disabled><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Download"/></svg>Скачать политику для SSH</button>
      </div>
      <details><summary>Доступ к локальным сетям <svg class="ttm-ico chev" aria-hidden="true"><use href="#ttm-i-ChevronDown"/></svg></summary>
        <p class="small">Для доступа к принтеру или NAS выберите его сеть. Гостевая изоляция Merlin сохраняется.</p>
        <fieldset id="ttm-local-access" disabled></fieldset>
      </details>
      <details><summary>Интерфейсы и подсети Wi-Fi <svg class="ttm-ico chev" aria-hidden="true"><use href="#ttm-i-ChevronDown"/></svg></summary><div id="ttm-wifi-inventory"></div></details>
      <p class="small">Правила суммируются. Порт охватывает все устройства за ним, включая коммутатор. Если снять отметку с порта, устройство всё ещё может попадать под правило сети. Поддерживаются порты без тегов VLAN.</p>
      <p class="small">При выборе отдельных устройств IPv6 блокируется во всей их сети. На отмеченных портах блокируется и DNS по IPv6 к роутеру. До подтверждения изменений для исключённых устройств сохраняется блокировка.</p>
      </div>
    </details>
  </div>
  <div class="actions" id="ttm-policy-bar" hidden>
    <div class="flex"><i class="dot"></i><div><p>Есть изменения</p><p class="sub" id="ttm-trial-hint">На проверку будет 3 минуты</p></div></div>
    <div class="btns"><button type="button" class="btn text" id="ttm-cancel-policy" onclick="ttmDiscardPolicy()">Отменить</button>
    <button type="button" class="btn main" id="ttm-save" onclick="ttmAction('policy')" disabled>Применить</button></div>
  </div>
</section>
<dialog id="ttm-picker" aria-labelledby="ttm-picker-title">
  <div class="dhead"><div><h3 id="ttm-picker-title">Добавить устройства</h3><p class="sub" id="ttm-picker-name"></p></div>
    <button type="button" class="iconbtn" data-close aria-label="Закрыть"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-X"/></svg></button></div>
  <div class="dbody">
    <label class="search"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Search"/></svg><input type="search" id="ttm-search" autocomplete="off" placeholder="Найти по имени или IP" aria-label="Найти по имени или IP" autofocus></label>
    <div class="picklist" id="ttm-candidates"></div>
    <div id="ttm-no-results" class="sub" hidden>Нет подходящих устройств. Укажите адрес вручную.</div>
    <details id="ttm-manual-ip" class="plain"><summary class="link"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Plus"/></svg>Ввести IP вручную</summary>
      <input id="ttm-ip" type="text" inputmode="decimal" autocomplete="off" aria-label="IP устройства">
    </details>
    <div class="note"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Info"/></svg><span>Правило привязано к IP. Закрепите адрес за устройством в настройках роутера.</span></div>
    <div id="ttm-picker-hint" class="small"></div>
    <div id="ttm-picker-error" class="ttm-error" role="alert"></div>
  </div>
  <div class="dfoot"><button type="button" class="btn text" data-close>Отмена</button><button type="button" class="btn main" id="ttm-add-picked" disabled>Добавить</button></div>
</dialog>
<section class="ttm-content" data-view="connection" hidden>
  <div class="title"><h3>Профили серверов</h3><span id="ttm-profile-count"></span></div>
  <p class="ttm-error" id="ttm-profile-error" hidden>Не удалось прочитать список профилей. Проверьте конфигурацию на роутере.</p>
  <div class="panel tools">
    <div id="ttm-profile" hidden>
      <div id="ttm-profile-list" role="radiogroup" aria-label="Сохранённые профили"></div>
      <div class="profile-bar">
        <button type="button" class="btn compact" id="ttm-profile-add"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Plus"/></svg>Добавить профиль</button>
        <button type="button" class="btn compact" id="ttm-profile-check" disabled>Проверить сервер</button>
        <button type="button" class="btn main compact" id="ttm-profile-switch" disabled>Переключить</button>
      </div>
      <p class="small" id="ttm-profile-note" role="status"></p>
      <p class="small" id="ttm-probe-result" role="status" hidden></p>
      <details id="ttm-profile-editor"><summary><span class="rowicon"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-SlidersHorizontal"/></svg></span><span class="fill">Параметры профиля · <span id="ttm-profile-server"></span></span><svg class="ttm-ico chev" aria-hidden="true"><use href="#ttm-i-ChevronDown"/></svg></summary>
      <div class="inner"><p id="ttm-profile-summary" class="sub"></p>
      <div class="ttm-row"><label for="ttm-profile-name" class="ttm-label">Название</label>
        <div class="ttm-value profile-name"><input type="text" id="ttm-profile-name" maxlength="48" autocomplete="off">
          <button type="button" id="ttm-profile-rename" class="btn compact" disabled>Переименовать</button></div></div>
<form id="ttm-settings-form" onsubmit="return false">
<div class="ttm-row"><label class="ttm-label" for="ttm-setting-protocol">Транспорт</label><div class="ttm-value"><select id="ttm-setting-protocol"><option value="http2">HTTP/2 · TCP</option><option value="http3">HTTP/3 · QUIC</option></select></div></div>
<div class="ttm-row"><label class="ttm-label" for="ttm-setting-mtu">MTU</label><div class="ttm-value"><input id="ttm-setting-mtu" type="number" min="1280" max="1500" value="1350"></div></div>
<div class="ttm-row"><div class="ttm-label">Anti-DPI</div><div class="ttm-value"><label class="check"><input id="ttm-setting-anti-dpi" type="checkbox"> Включить Anti-DPI</label></div></div>
<div class="ttm-actions"><button id="ttm-save-settings" class="btn main" type="button" onclick="ttmSaveSettings()" disabled>Сохранить параметры</button>
  <button type="button" class="btn" id="ttm-replace">Заменить подключение</button>
  <button type="button" class="btn" id="ttm-profile-undo" hidden>Отменить правки</button>
  <button type="button" class="btn danger" id="ttm-profile-delete" disabled>Удалить профиль</button>
</div>
<p class="ttm-muted">Пароль, сертификат и DNS сохранятся.</p>

      </form></div></details>
    </div>
    <details id="ttm-replace-connection" open><summary><span class="fill" id="ttm-form-title">Новое подключение</span><svg class="ttm-ico chev" aria-hidden="true"><use href="#ttm-i-ChevronDown"/></svg></summary>
    <div class="inner">
    <p id="ttm-saved-connection" class="small"></p>
    <div class="ttm-row" id="ttm-new-name-row"><label class="ttm-label" for="ttm-new-name">Название профиля</label><div class="ttm-value"><input type="text" id="ttm-new-name" maxlength="48" autocomplete="off" placeholder="Например, Амстердам"></div></div>
<div class="ttm-row"><label class="ttm-label" for="ttm-file">Импорт из файла</label><div class="ttm-value"><input type="file" id="ttm-file" accept=".json,.txt" onchange="ttmImportFile(this)"><small>JSON подключения или текст со ссылкой tt://, до 64 КиБ.</small></div></div>
<div class="ttm-row"><div class="ttm-label">Способ настройки</div><div class="ttm-value"><div class="ttm-tabs" role="tablist" aria-label="Способ настройки">
<button type="button" class="btn" role="tab" id="ttm-tab-manual" aria-selected="true" aria-controls="ttm-manual" onclick="ttmConnectionMode('manual')">Вручную</button>
<button type="button" class="btn" role="tab" id="ttm-tab-link" aria-selected="false" aria-controls="ttm-link-panel" onclick="ttmConnectionMode('link')">Ссылка tt://</button>
</div></div></div>
<div id="ttm-link-panel" role="tabpanel" aria-labelledby="ttm-tab-link" hidden>
<div class="ttm-row"><label class="ttm-label" for="ttm-link">Ссылка подключения</label><div class="ttm-value"><textarea id="ttm-link" autocomplete="off" spellcheck="false" placeholder="tt://?…" maxlength="65536"></textarea><small>Ссылка содержит учётные данные.</small></div></div>
<div class="ttm-actions"><button type="button" class="btn" onclick="ttmParseLink()">Разобрать ссылку</button></div>
<p class="ttm-muted">После разбора проверьте параметры.</p>
</div>
<div id="ttm-manual" role="tabpanel" aria-labelledby="ttm-tab-manual">
<form id="ttm-endpoint-form" autocomplete="off" onsubmit="return false">
<div class="ttm-settings">
<div class="ttm-row"><label class="ttm-label" for="ttm-hostname">Имя сервера TLS</label><div class="ttm-value"><input type="text" id="ttm-hostname" placeholder="vpn.example.com" maxlength="253" spellcheck="false"><small>Должно совпадать с сертификатом сервера.</small></div></div>
<div class="ttm-row"><label class="ttm-label" for="ttm-addresses">Адреса сервера с портом</label><div class="ttm-value"><textarea id="ttm-addresses" placeholder="203.0.113.10:443" spellcheck="false"></textarea><small>IPv4 или hostname:port, по одному в строке.</small></div></div>
<div class="ttm-row"><label class="ttm-label" for="ttm-username">Имя пользователя</label><div class="ttm-value"><input type="text" id="ttm-username" maxlength="256" spellcheck="false" autocomplete="off"></div></div>
<div class="ttm-row"><label class="ttm-label" for="ttm-password">Пароль</label><div class="ttm-value"><input type="password" id="ttm-password" maxlength="1024" autocomplete="new-password"><label class="check"><input type="checkbox" id="ttm-show-password" onchange="ttmShowPassword(this.checked)"> Показать пароль</label></div></div>
<div class="ttm-row"><label class="ttm-label" for="ttm-protocol">Транспорт</label><div class="ttm-value"><select id="ttm-protocol"><option value="http2">HTTP/2 · TCP</option><option value="http3">HTTP/3 · QUIC</option></select></div></div>
<div class="ttm-row"><div class="ttm-label">Anti-DPI</div><div class="ttm-value"><label class="check"><input type="checkbox" id="ttm-anti-dpi"> Включить Anti-DPI</label></div></div>
</div>
<details><summary>Сертификат, DNS и дополнительные параметры</summary>
<div class="ttm-settings">
<div class="ttm-row"><label class="ttm-label" for="ttm-upstreams">DNS клиента TrustTunnel</label><div class="ttm-value"><textarea id="ttm-upstreams" spellcheck="false" placeholder="DNS из конфигурации подключения"></textarea><small id="ttm-dns-hint">DNS задаётся только в конфигурации подключения. Для ручного подключения укажите его здесь.</small></div></div>
<div class="ttm-row"><label class="ttm-label" for="ttm-mtu">MTU</label><div class="ttm-value"><input type="number" id="ttm-mtu" min="1280" max="1500" value="1350"></div></div>
<div class="ttm-row"><label class="ttm-label" for="ttm-wan">WAN-интерфейс</label><div class="ttm-value"><input type="text" id="ttm-wan" maxlength="15" placeholder="Автоматически" spellcheck="false"><small>Необязательно. Оставьте пустым для автоматического выбора.</small></div></div>
<div class="ttm-row"><label class="ttm-label" for="ttm-certificate">Сертификат PEM</label><div class="ttm-value"><textarea id="ttm-certificate" spellcheck="false" maxlength="16384" placeholder="-----BEGIN CERTIFICATE-----"></textarea><small>Если выдан вашим сервером. Для доверенного публичного сертификата оставьте пустым. Проверка TLS всегда включена.</small></div></div>
</div>
</details>

</form>
<div class="ttm-actions"><button type="button" id="ttm-save-endpoint" class="btn main" onclick="ttmSaveEndpoint()">Сохранить подключение</button><button type="button" class="btn" onclick="ttmExportEndpoint()">Проверить и скачать конфигурацию</button><button type="button" class="btn" onclick="ttmClearConnection()">Очистить данные</button></div>
</div>
</div></details>
  </div>
  <p class="small" id="ttm-connection-dirty" hidden>Есть несохранённые изменения</p>
  <details id="ttm-failover" class="panel single" hidden>
    <summary><span class="rowicon"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-RotateCw"/></svg></span><span class="fill">Автоматическое переключение</span><span class="mini" id="ttm-failover-summary"></span><svg class="ttm-ico chev" aria-hidden="true"><use href="#ttm-i-ChevronDown"/></svg></summary>
    <div class="inner">
      <label class="check"><input type="checkbox" id="ttm-auto-enabled"> Перейти на резервный сервер при потере связи</label>
      <div id="ttm-failover-order"></div>
      <p class="small">Примерно раз в минуту роутер проверяет HTTPS через VPN на сайтах Cloudflare и Google. После трёх неудачных проверок он пробует другие серверы по порядку. Пока резерв работает, вернуться на основной можно вручную.</p>
      <p id="ttm-monitor" class="small" role="status"></p>
      <div class="ttm-actions">
        <button type="button" class="btn main" id="ttm-save-failover" disabled>Сохранить порядок</button>
        <button type="button" class="btn" id="ttm-cancel-failover">Отменить</button>
      </div>
    </div>
  </details>
  <div id="ttm-connection-message" role="status" aria-live="polite" class="ttm-note"></div>
  <div id="ttm-exclusions" class="ttm-exclusions-help">
    <div class="title"><h3>Исключения</h3><button type="button" class="link" id="ttm-bulk-toggle" aria-expanded="false" aria-controls="ttm-bulk"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-List"/></svg>Списком</button></div>
    <div class="panel tools">
      <div class="row"><span class="rowicon"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Globe"/></svg></span><div class="fill"><h4 id="ttm-exclusion-title">Исключений нет</h4><p class="sub">Эти сайты и адреса открываются без VPN во всех профилях.</p></div>
        <button type="button" class="btn compact" id="ttm-new-rule" aria-controls="ttm-one" aria-expanded="false"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Plus"/></svg>Добавить</button>
      </div>
      <div class="ttm-actions" id="ttm-one" hidden><input type="text" id="ttm-new-exclusion" aria-label="Новое исключение" placeholder="Домен, IPv4 или подсеть" spellcheck="false"><button class="btn" type="button" onclick="ttmAddExclusion()">Добавить исключение</button></div>
      <div id="ttm-exclusion-list"></div>
      <div class="inner" id="ttm-bulk" hidden>
        <p class="small">По одному правилу в строке. Исключения выходят напрямую через WAN. Полный URL не допускается.</p>
<div class="ttm-settings">
<div class="ttm-row"><label class="ttm-label" for="ttm-exclusion-domains">Домены сайтов</label><div class="ttm-value"><textarea id="ttm-exclusion-domains" spellcheck="false" placeholder="example.com&#10;*.example.net"></textarea><small><code>example.com</code> включает сам домен и его поддомены. <code>*.example.com</code> включает только поддомены. </small></div></div>
<div class="ttm-row"><label class="ttm-label" for="ttm-exclusion-networks">IPv4, сети и порты</label><div class="ttm-value"><textarea id="ttm-exclusion-networks" spellcheck="false" placeholder="203.0.113.10&#10;198.51.100.0/24&#10;203.0.113.20:443&#10;*:80"></textarea><small>Поддерживаются IPv4, канонический CIDR, IPv4:порт и <code>*:порт</code>. IPv6 заблокирован политикой аддона и здесь недоступен.</small></div></div>
</div>

        <p class="small">Правила 0.0.0.0/0 и *:порт могут направить большой объём трафика в обход VPN. Правило *:53 затрагивает DNS.</p>
      </div>
    </div>
    <p id="ttm-exclusion-warning" class="ttm-error" hidden></p>
    <div class="ttm-actions" id="ttm-rule-actions" hidden><button type="button" id="ttm-save-exclusions" class="btn main" onclick="ttmSaveExclusions()" disabled>Сохранить исключения</button></div>
  </div>
<details class="ttm-import-help access"><summary>Импорт по SSH <svg class="ttm-ico chev" aria-hidden="true"><use href="#ttm-i-ChevronDown"/></svg></summary>
<p>Если сохранение через HTTPS недоступно, используйте SSH.</p>
<ol><li>Скачайте <code>trusttunnel-endpoint.json</code>, ограничьте доступ к нему на компьютере и перенесите по SCP/SFTP в <code>/tmp/</code> роутера.</li><li>Отключите аддон перед изменением подключения. В SSH выполните:</li></ol>
<pre>chmod 600 /tmp/trusttunnel-endpoint.json
/jffs/addons/trusttunnel/trusttunnel.sh import-endpoint /tmp/trusttunnel-endpoint.json
# После успешного импорта:
rm /tmp/trusttunnel-endpoint.json</pre>
<p class="ttm-muted">Скачанный файл содержит пароль. После импорта удалите свою временную копию из загрузок. Экспорт сам по себе не меняет настройки роутера.</p>
</details>

</section>
<section class="ttm-content" data-view="diagnostics" hidden>
  <div class="title"><h3>Состояние клиента</h3><button type="button" class="link" data-runtime onclick="ttmAction('diagnostics')"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-RefreshCw"/></svg>Обновить диагностику</button></div>
  <div class="panel tools">
    <div class="row"><span class="rowicon"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Activity"/></svg></span><span class="fill">Трафик VPN</span><span class="status" id="ttm-diag-traffic">—</span></div>
    <div class="row"><span class="rowicon"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Shield"/></svg></span><span class="fill">Правила и маршрут</span><span class="status" id="ttm-diag-guard">—</span></div>
    <div class="row"><span class="rowicon"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Settings2"/></svg></span><span class="fill">Запуск клиента</span><span class="status" id="ttm-diag-start">—</span></div>
    <details id="ttm-technical"><summary><span class="rowicon"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-CodeXml"/></svg></span><span class="fill">Технические данные</span><svg class="ttm-ico chev" aria-hidden="true"><use href="#ttm-i-ChevronDown"/></svg></summary>
      <div class="inner"><dl class="ttm-grid">
        <dt>Версия дополнения</dt><dd id="ttm-version">0.3.1-alpha.29</dd>
        <dt>Обновлено</dt><dd id="ttm-age">—</dd>
        <dt>Процесс / интерфейс</dt><dd><span id="ttm-process">—</span> / <span id="ttm-tun">—</span></dd>
        <dt>Внутренний адрес TUN</dt><dd id="ttm-tun-address">—</dd>
        <dt>Время работы процесса</dt><dd id="ttm-client-uptime">—</dd>
        <dt>Ресурсы</dt><dd id="ttm-resources">—</dd>
        <dt>Получено / отправлено</dt><dd id="ttm-counter">—</dd>
        <dt>Наблюдение</dt><dd id="ttm-auto-traffic">—</dd>
        <dt>Блокировка обхода</dt><dd id="ttm-guard">—</dd>
        <dt>Последнее действие</dt><dd id="ttm-last">—</dd>
      </dl>
      <pre id="ttm-diagnostics"></pre></div>
    </details>
  </div>
  <div class="title"><h3>История</h3><button type="button" class="link" onclick="ttmDownloadDiagnostics()" title="Скачать обезличенный отчёт"><svg class="ttm-ico" aria-hidden="true"><use href="#ttm-i-Download"/></svg>Скачать отчёт</button></div>
  <div id="ttm-operation-list" class="panel log"></div>
</section>
</div></td></tr></table><div id="footer"></div></body></html>
