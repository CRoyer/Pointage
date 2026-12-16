/* Application de pointage : interface. Données stockées sur le téléphone (localStorage). */
(function () {
  'use strict';
  var C = window.Core, X = window.MiniXlsx;
  var KEY = 'pointage.entries.v1', SKEY = 'pointage.settings.v1';
  var JOURS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  var entries = load(KEY, []);
  var settings = load(SKEY, { bank: null, radius: 200 });
  function save() { localStorage.setItem(KEY, JSON.stringify(entries)); }
  function saveSettings() { localStorage.setItem(SKEY, JSON.stringify(settings)); }

  var ui = { tab: 'home', type: null, confirmId: null, day: null, period: 'month', from: '', to: '' };
  var geo = { state: 'idle', dist: null, acc: null };

  var $view = document.getElementById('view'), $sheet = document.getElementById('sheet'), $toast = document.getElementById('toast');

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function today() { return C.isoDate(new Date()); }
  function nowMin() { var d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
  function parseIso(iso) { var p = iso.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function longDate(iso) { var d = parseIso(iso); return JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()] + ' ' + d.getFullYear(); }
  function shortDate(iso) { var d = parseIso(iso); return JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()].slice(0, 4).replace(/\.$/, '') + '.'; }
  function toast(msg) { $toast.textContent = msg; $toast.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { $toast.hidden = true; }, 3000); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  var ICON_PIN = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/></svg>';
  var ICON_TRASH = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#9A3412" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></svg>';

  /* ---------- Géolocalisation ---------- */
  function locate(cb) {
    if (!cb && !settings.bank) { geo.state = 'nobank'; return; }
    if (!navigator.geolocation) { geo.state = 'unsupported'; render(); return; }
    geo.state = 'locating'; if (!cb) render();
    navigator.geolocation.getCurrentPosition(function (pos) {
      var here = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy };
      if (cb) { cb(here); return; }
      if (!settings.bank) { geo.state = 'nobank'; render(); return; }
      geo.dist = C.distanceM(here, settings.bank); geo.acc = here.acc;
      geo.state = geo.dist <= settings.radius + Math.min(here.acc, 150) ? 'at' : 'away';
      render();
    }, function (err) {
      if (cb) { toast(err.code === 1 ? 'Localisation refusée : autorisez-la dans Réglages > Confidentialité > Service de localisation.' : 'Position introuvable, réessayez.'); return; }
      geo.state = err.code === 1 ? 'denied' : 'error'; render();
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  }
  function geoCard(nextDir) {
    var cls = 'card geo row', title, sub, action = '';
    if (!settings.bank) { title = 'Banque non enregistrée'; sub = 'Enregistrez l’emplacement de votre banque pour la suggestion automatique.'; action = '<button type="button" class="link" data-act="go-settings">Régler</button>'; }
    else if (geo.state === 'locating' || geo.state === 'idle') { title = 'Localisation en cours…'; sub = 'Recherche de votre position.'; }
    else if (geo.state === 'at') { title = 'Vous êtes à la banque'; sub = 'À ' + Math.round(geo.dist) + ' m. Pointage ' + nextDir + ' suggéré.'; }
    else if (geo.state === 'away') { title = 'Vous n’êtes pas à la banque'; sub = 'À ' + (geo.dist > 2000 ? (geo.dist / 1000).toFixed(1) + ' km' : Math.round(geo.dist) + ' m') + '. Le pointage reste possible.'; action = '<button type="button" class="link" data-act="relocate">Actualiser</button>'; }
    else if (geo.state === 'denied') { title = 'Localisation refusée'; sub = 'Pointage manuel uniquement. Autorisez la localisation pour Safari dans les Réglages de l’iPhone.'; }
    else { title = 'Position indisponible'; sub = 'Pointage manuel possible.'; action = '<button type="button" class="link" data-act="relocate">Réessayer</button>'; }
    return '<div class="' + cls + '" style="color:var(--blue)">' + ICON_PIN + '<div class="grow"><p style="font-size:14px;font-weight:600;color:var(--ink)">' + esc(title) + '</p><p class="muted small">' + esc(sub) + '</p></div>' + action + '</div>';
  }

  /* ---------- Rendu des pointages d'une journée ---------- */
  function segText(s) {
    if (!s) return '';
    if (s.kind === 'warn') return '<span class="seg warn">' + esc(s.text) + '</span>';
    if (s.kind === 'in') return '<span class="seg">À la banque ' + C.fmt(s.d) + (s.running ? ' (en cours)' : '') + ' · cumul ' + C.fmt(s.cum) + '</span>';
    return '<span class="seg" style="color:var(--muted)">Hors banque ' + C.fmt(s.d) + (s.running ? ' (en cours)' : '') + '</span>';
  }
  function entryList(stats) {
    if (!stats.sorted.length) return '<p class="empty">Aucun pointage ce jour-là.</p>';
    return stats.sorted.slice().reverse().map(function (e) {
      var html = '<div class="entry"><span class="badge' + (e.dir === 'OUT' ? ' out' : '') + '">' + e.dir + '</span>' +
        '<span class="time">' + esc(e.time) + '</span>' +
        '<span class="grow"><span class="muted">' + esc(C.TYPES[e.type] ? C.TYPES[e.type].label : e.type) + ' <span class="src">· ' + esc(e.src) + '</span></span>' + segText(stats.segs[e.id]) + '</span>' +
        '<button type="button" class="icon-btn" data-act="ask-del" data-id="' + esc(e.id) + '" aria-label="Supprimer le pointage ' + e.dir + ' de ' + esc(e.time) + '">' + ICON_TRASH + '</button></div>';
      if (ui.confirmId === e.id) {
        html += '<div class="confirm"><p style="font-size:14px">Supprimer le pointage ' + e.dir + ' de ' + esc(e.time) + ' ?</p><div class="grid2">' +
          '<button type="button" class="btn secondary" data-act="cancel-del">Annuler</button>' +
          '<button type="button" class="btn danger" data-act="del" data-id="' + esc(e.id) + '">Supprimer</button></div></div>';
      }
      return html;
    }).join('');
  }
  function defaultType(nextDir, stats) {
    if (nextDir === 'IN') { return stats.last && stats.last.dir === 'OUT' && stats.last.date === today() ? stats.last.type === 'entree' ? 'entree' : stats.last.type : 'entree'; }
    var m = nowMin(), hadLunch = stats.sorted.some(function (e) { return e.dir === 'OUT' && e.type === 'dej'; });
    if (m >= 11 * 60 && m <= 14 * 60 + 30 && !hadLunch) return 'dej';
    if (m >= 16 * 60) return 'entree';
    return 'sortie';
  }
  function typeChips(selected, act) {
    return '<div class="chips">' + Object.keys(C.TYPES).map(function (k) {
      return '<button type="button" class="chip" data-act="' + act + '" data-type="' + k + '" aria-pressed="' + (selected === k) + '">' + esc(C.TYPES[k].label) + '</button>';
    }).join('') + '</div>';
  }

  /* ---------- Écrans ---------- */
  function renderHome() {
    var d = today(), stats = C.dayStats(C.dayEntries(entries, d), nowMin());
    var nextDir = stats.nextDir, type = ui.type || defaultType(nextDir, stats);
    ui.curType = type;
    return '<div><p class="muted">' + esc(longDate(d)) + '</p><h1>Mes pointages</h1></div>' +
      geoCard(nextDir) +
      '<section class="card">' +
      '<div class="between"><p class="muted">Statut : <strong style="color:var(--ink)">' + (nextDir === 'OUT' ? 'à la banque' : 'hors banque') + '</strong></p><p class="muted small">' + (nextDir === 'OUT' ? 'Compteur en cours' : 'Compteur arrêté') + '</p></div>' +
      '<div><p class="muted small">Temps passé à la banque aujourd’hui</p><p class="big" id="live">' + C.fmt(stats.atBank) + '</p><p class="muted small">Hors banque : ' + C.fmt(stats.away) + '</p></div>' +
      '<p class="muted small" style="font-weight:600">Motif</p>' + typeChips(type, 'type') +
      '<button type="button" class="punch' + (nextDir === 'OUT' ? ' out' : '') + '" data-act="punch">Pointer ' + nextDir + ' · ' + C.hhmm(new Date()) + '</button>' +
      '<button type="button" class="link" data-act="manual" data-date="' + d + '">+ Saisie manuelle</button>' +
      '</section>' +
      '<section class="list"><h2>Journée en cours</h2>' + entryList(stats) + '</section>';
  }
  function renderDay(d) {
    var isToday = d === today(), stats = C.dayStats(C.dayEntries(entries, d), isToday ? nowMin() : null);
    return '<button type="button" class="link" style="align-self:flex-start;padding-left:0" data-act="back-hist">‹ Historique</button>' +
      '<div><h1>' + esc(longDate(d)) + '</h1><p class="muted">Temps à la banque : <strong style="color:var(--ink)">' + C.fmt(stats.atBank) + '</strong> · hors banque ' + C.fmt(stats.away) + '</p></div>' +
      '<button type="button" class="btn secondary" data-act="manual" data-date="' + d + '">+ Ajouter un pointage ce jour</button>' +
      '<section class="list">' + entryList(stats) + '</section>';
  }
  function weekStart(date) { var d = new Date(date); var wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return C.isoDate(d); }
  function renderHist() {
    if (ui.day) return renderDay(ui.day);
    var dates = {}; entries.forEach(function (e) { dates[e.date] = true; });
    var list = Object.keys(dates).sort().reverse();
    var ws = weekStart(new Date()), t = today(), ms = t.slice(0, 8) + '01', wk = 0, mo = 0;
    var cards = list.map(function (d) {
      var de = C.dayEntries(entries, d), st = C.dayStats(de, d === t ? nowMin() : null);
      if (d >= ws && d <= t) wk += st.atBank;
      if (d >= ms && d <= t) mo += st.atBank;
      var summary = st.sorted.map(function (e) { return e.dir + ' ' + e.time; }).join(' · ');
      return '<button type="button" class="day" data-act="open-day" data-date="' + d + '"><span class="between" style="width:100%"><span style="font-size:16px;font-weight:600">' + esc(shortDate(d)) + (d === t ? ' (aujourd’hui)' : '') + '</span><span class="tot">' + C.fmt(st.atBank) + '</span></span><span class="muted small" style="line-height:1.5">' + esc(summary) + '</span></button>';
    }).join('');
    return '<h1>Historique</h1>' +
      '<div class="grid2"><div class="card" style="padding:14px;gap:4px"><span class="muted small">Cette semaine</span><strong style="font-size:20px">' + C.fmt(wk) + '</strong></div>' +
      '<div class="card" style="padding:14px;gap:4px"><span class="muted small">Ce mois</span><strong style="font-size:20px">' + C.fmt(mo) + '</strong></div></div>' +
      (cards ? '<section class="list">' + cards + '</section>' : '<p class="empty">Aucun pointage pour l’instant.</p>');
  }
  function periodRange() {
    var n = new Date(), t = today();
    if (ui.period === 'week') return [weekStart(n), t];
    if (ui.period === 'month') return [t.slice(0, 8) + '01', t];
    if (ui.period === 'prev') { var a = new Date(n.getFullYear(), n.getMonth() - 1, 1), b = new Date(n.getFullYear(), n.getMonth(), 0); return [C.isoDate(a), C.isoDate(b)]; }
    return [ui.from || t.slice(0, 8) + '01', ui.to || t];
  }
  function renderExport() {
    var r = periodRange(), dates = C.datesBetween(entries, r[0], r[1]);
    var rows = [], total = 0;
    dates.forEach(function (d) {
      var de = C.dayEntries(entries, d), tot = C.closedTotal(de); total += tot;
      C.pairs(de).forEach(function (p, i) { rows.push('<tr><td>' + esc(d.slice(8) + '/' + d.slice(5, 7)) + '</td><td>' + esc(p.tin || '—') + '</td><td>' + esc(p.tout || '—') + '</td><td>' + esc(C.TYPES[p.type] ? C.TYPES[p.type].excel : p.type) + '</td><td><strong>' + (i === 0 ? C.fmt(tot) : '') + '</strong></td></tr>'); });
    });
    var periods = [['week', 'Semaine'], ['month', 'Ce mois'], ['prev', 'Mois préc.'], ['custom', 'Dates…']];
    return '<h1>Export Excel</h1>' +
      '<div class="chips">' + periods.map(function (p) { return '<button type="button" class="chip" data-act="period" data-p="' + p[0] + '" aria-pressed="' + (ui.period === p[0]) + '">' + p[1] + '</button>'; }).join('') + '</div>' +
      (ui.period === 'custom' ? '<div class="grid2"><label class="field">Du<input type="date" id="from" value="' + esc(r[0]) + '"></label><label class="field">Au<input type="date" id="to" value="' + esc(r[1]) + '"></label></div>' : '') +
      '<p class="muted">Du ' + esc(r[0].split('-').reverse().join('/')) + ' au ' + esc(r[1].split('-').reverse().join('/')) + ' : ' + dates.length + ' jour(s), total <strong style="color:var(--ink)">' + C.fmt(total) + '</strong></p>' +
      (rows.length ? '<div class="tablebox"><table><thead><tr><th>Date</th><th>IN</th><th>OUT</th><th>Type</th><th>Total jour</th></tr></thead><tbody>' + rows.slice(0, 40).join('') + '</tbody></table></div>' + (rows.length > 40 ? '<p class="muted small">Aperçu limité aux 40 premières lignes, le fichier contient tout.</p>' : '') : '<p class="empty">Aucun pointage sur cette période.</p>') +
      '<button type="button" class="btn" data-act="export"' + (rows.length ? '' : ' disabled style="opacity:.5"') + '>Générer et partager le fichier .xlsx</button>' +
      '<p class="muted small">Le fichier contient une feuille « Pointages » (date, heure IN, heure OUT, type, durée, total jour) et une feuille « Récap » (total par jour et total de la période).</p>';
  }
  function renderSettings() {
    var b = settings.bank;
    return '<h1>Réglages</h1>' +
      '<section class="card"><h2>Ma banque</h2>' +
      (b ? '<p class="muted">Position enregistrée le ' + esc(b.savedAt || '') + ' (précision ± ' + Math.round(b.acc || 0) + ' m).</p>' : '<p class="muted">Aucune position enregistrée. Placez-vous dans votre banque puis appuyez sur le bouton.</p>') +
      '<button type="button" class="btn" data-act="save-bank">' + (b ? 'Remplacer par ma position actuelle' : 'Enregistrer ma position actuelle') + '</button>' +
      '<label class="field">Rayon de détection<select id="radius">' + [100, 200, 300, 500].map(function (r) { return '<option value="' + r + '"' + (settings.radius === r ? ' selected' : '') + '>' + r + ' m</option>'; }).join('') + '</select></label>' +
      (b ? '<button type="button" class="link" style="align-self:flex-start;padding-left:0;color:var(--orange-ink)" data-act="clear-bank">Effacer la position</button>' : '') +
      '</section>' +
      '<section class="card"><h2>Pointage automatique</h2><p class="muted">Avec l\u2019app Raccourcis de l\u2019iPhone, une automatisation « Arriver » / « Quitter » sur la banque ouvre ces liens et pointe à l\u2019heure de détection. Utilisez alors l\u2019app depuis Safari (pas depuis l\u2019icône), pour que les deux partagent les mêmes données.</p>' +
      '<p class="small" style="word-break:break-all"><strong>Arrivée :</strong> ' + esc(location.origin + location.pathname) + '?auto=IN&amp;t=<em>heure</em></p>' +
      '<p class="small" style="word-break:break-all"><strong>Départ :</strong> ' + esc(location.origin + location.pathname) + '?auto=OUT&amp;t=<em>heure</em></p></section>' +
      '<section class="card"><h2>Sauvegarde</h2><p class="muted">Vos pointages sont gardés uniquement sur ce téléphone. Faites une sauvegarde de temps en temps, et avant de changer d’iPhone.</p>' +
      '<button type="button" class="btn secondary" data-act="backup">Exporter une sauvegarde</button>' +
      '<label class="btn secondary" style="display:flex;align-items:center;justify-content:center;cursor:pointer">Restaurer une sauvegarde<input type="file" id="restore" accept=".json,application/json" style="display:none"></label>' +
      '<p class="muted small">' + entries.length + ' pointage(s) enregistré(s).</p></section>';
  }
  function render() {
    var html = ui.tab === 'home' ? renderHome() : ui.tab === 'hist' ? renderHist() : ui.tab === 'export' ? renderExport() : renderSettings();
    $view.innerHTML = html;
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) {
      if (b.getAttribute('data-tab') === ui.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }

  /* ---------- Saisie manuelle ---------- */
  function openManual(date) {
    var last = C.dayStats(C.dayEntries(entries, date), null);
    var st = { date: date, time: date === today() ? C.hhmm(new Date()) : '08:30', dir: last.nextDir, type: last.nextDir === 'IN' ? 'entree' : 'dej', touched: false };
    function draw() {
      $sheet.innerHTML = '<div class="panel" role="dialog" aria-modal="true" aria-label="Saisie manuelle"><div class="between"><h2 style="font-size:22px">Saisie manuelle</h2><button type="button" class="link" data-m="close">Fermer</button></div>' +
        '<label class="field">Date<input type="date" id="m-date" value="' + esc(st.date) + '"></label>' +
        '<label class="field">Heure<input type="time" id="m-time" value="' + esc(st.time) + '"></label>' +
        '<div class="field" style="display:flex;flex-direction:column;gap:6px"><span class="muted small" style="font-weight:600">Sens</span><div class="seg-ctl"><button type="button" data-m="dir" data-v="IN" aria-pressed="' + (st.dir === 'IN') + '">IN (entrée)</button><button type="button" data-m="dir" data-v="OUT" aria-pressed="' + (st.dir === 'OUT') + '">OUT (sortie)</button></div></div>' +
        '<div style="display:flex;flex-direction:column;gap:6px"><span class="muted small" style="font-weight:600">Motif</span>' + typeChips(st.type, 'm-type') + '</div>' +
        '<button type="button" class="btn" data-m="save">Enregistrer le pointage</button></div>';
    }
    draw(); $sheet.hidden = false;
    $sheet.onclick = function (ev) {
      if (ev.target === $sheet) { close(); return; }
      var b = ev.target.closest('button'); if (!b) return;
      st.date = document.getElementById('m-date').value || st.date; st.time = document.getElementById('m-time').value || st.time;
      var m = b.getAttribute('data-m'), act = b.getAttribute('data-act');
      if (m === 'close') close();
      else if (m === 'dir') { st.dir = b.getAttribute('data-v'); if (!st.touched) st.type = st.dir === 'IN' ? 'entree' : 'dej'; draw(); }
      else if (act === 'm-type') { st.type = b.getAttribute('data-type'); st.touched = true; draw(); }
      else if (m === 'save') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(st.date) || !/^\d{2}:\d{2}/.test(st.time)) { toast('Date ou heure invalide.'); return; }
        entries.push({ id: uid(), date: st.date, time: st.time.slice(0, 5), dir: st.dir, type: st.type, src: 'Manuel', created: Date.now() });
        save(); close(); ui.type = null; render(); toast('Pointage ' + st.dir + ' de ' + st.time.slice(0, 5) + ' enregistré.');
      }
    };
    function close() { $sheet.hidden = true; $sheet.innerHTML = ''; }
  }

  /* ---------- Export ---------- */
  function shareFile(blob, name, mime) {
    var file;
    try { file = new File([blob], name, { type: mime }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: name }).catch(function (err) { if (err && err.name !== 'AbortError') download(blob, name); });
    } else download(blob, name);
  }
  function download(blob, name) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  function doExport() {
    var r = periodRange();
    var bytes = X.build(C.exportSheets(entries, r[0], r[1], X));
    var name = 'pointages_' + r[0] + '_au_' + r[1] + '.xlsx';
    shareFile(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  /* ---------- Événements ---------- */
  document.getElementById('tabs').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    ui.tab = b.getAttribute('data-tab'); ui.confirmId = null; ui.day = null; ui.type = null;
    if (ui.tab === 'home') locate();
    render(); window.scrollTo(0, 0);
  });
  $view.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-act]'); if (!b) return;
    var act = b.getAttribute('data-act');
    if (act === 'type') { ui.type = b.getAttribute('data-type'); render(); }
    else if (act === 'punch') {
      var stats = C.dayStats(C.dayEntries(entries, today()), null), n = new Date();
      entries.push({ id: uid(), date: C.isoDate(n), time: C.hhmm(n), dir: stats.nextDir, type: ui.curType, src: geo.state === 'at' ? 'GPS' : 'Bouton', created: Date.now() });
      save(); ui.type = null; render(); toast('Pointage ' + stats.nextDir + ' enregistré à ' + C.hhmm(n) + '.');
      if (navigator.vibrate) navigator.vibrate(30);
    }
    else if (act === 'manual') openManual(b.getAttribute('data-date'));
    else if (act === 'ask-del') { ui.confirmId = b.getAttribute('data-id'); render(); }
    else if (act === 'cancel-del') { ui.confirmId = null; render(); }
    else if (act === 'del') { var id = b.getAttribute('data-id'); entries = entries.filter(function (e) { return String(e.id) !== id; }); save(); ui.confirmId = null; render(); toast('Pointage supprimé.'); }
    else if (act === 'open-day') { ui.day = b.getAttribute('data-date'); ui.confirmId = null; render(); window.scrollTo(0, 0); }
    else if (act === 'back-hist') { ui.day = null; render(); }
    else if (act === 'period') { ui.period = b.getAttribute('data-p'); render(); }
    else if (act === 'export') doExport();
    else if (act === 'go-settings') { ui.tab = 'settings'; render(); }
    else if (act === 'relocate') locate();
    else if (act === 'save-bank') {
      toast('Recherche de votre position…');
      locate(function (here) {
        settings.bank = { lat: here.lat, lng: here.lng, acc: here.acc, savedAt: new Date().toLocaleDateString('fr-FR') };
        saveSettings(); render(); toast('Position de la banque enregistrée.');
      });
    }
    else if (act === 'clear-bank') { settings.bank = null; saveSettings(); geo.state = 'idle'; render(); }
    else if (act === 'backup') {
      var data = JSON.stringify({ app: 'pointage', version: 1, exportedAt: new Date().toISOString(), entries: entries, settings: settings }, null, 1);
      shareFile(new Blob([data], { type: 'application/json' }), 'sauvegarde_pointages_' + today() + '.json', 'application/json');
    }
  });
  $view.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.id === 'from') { ui.from = t.value; render(); }
    else if (t.id === 'to') { ui.to = t.value; render(); }
    else if (t.id === 'radius') { settings.radius = +t.value; saveSettings(); }
    else if (t.id === 'restore' && t.files && t.files[0]) {
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var d = JSON.parse(reader.result);
          if (!d || !Array.isArray(d.entries)) throw new Error('format');
          var known = {}; entries.forEach(function (e) { known[e.id] = true; });
          var added = d.entries.filter(function (e) { return e && e.id && e.date && e.time && (e.dir === 'IN' || e.dir === 'OUT') && !known[e.id]; });
          entries = entries.concat(added); save();
          if (d.settings && d.settings.bank && !settings.bank) { settings = d.settings; saveSettings(); }
          render(); toast(added.length + ' pointage(s) restauré(s).');
        } catch (e) { toast('Fichier de sauvegarde invalide.'); }
      };
      reader.readAsText(t.files[0]);
    }
  });

  /* Compteur en temps réel et retour dans l'app */
  setInterval(function () { if (ui.tab === 'home' && !ui.confirmId && $sheet.hidden) render(); }, 30000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { if (ui.tab === 'home') locate(); render(); } });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});

  /* Pointage automatique déclenché par un raccourci iPhone : ?auto=IN|OUT&t=HH:MM[&d=AAAA-MM-JJ] */
  function handleAuto() {
    var q = new URLSearchParams(location.search), dir = (q.get('auto') || '').toUpperCase();
    if (dir !== 'IN' && dir !== 'OUT') return;
    var n = new Date(), t = (q.get('t') || '').trim(), d = (q.get('d') || '').trim();
    if (!/^\d{1,2}[:h.]\d{2}$/.test(t)) t = C.hhmm(n); else { var tp = t.split(/[:h.]/); t = C.pad(+tp[0]) + ':' + tp[1]; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) d = C.isoDate(n);
    history.replaceState(null, '', location.pathname);
    var stats = C.dayStats(C.dayEntries(entries, d), null);
    if (stats.nextDir !== dir) { toast('Pointage ' + dir + ' automatique ignoré : vous êtes déjà pointé ' + dir + '.'); return; }
    if (stats.last && Math.abs(C.mins(stats.last.time) - C.mins(t)) < 2 && stats.last.date === d) { toast('Pointage déjà enregistré.'); return; }
    var m = C.mins(t), type;
    if (dir === 'IN') type = stats.last && stats.last.dir === 'OUT' && stats.last.type !== 'entree' ? stats.last.type : 'entree';
    else type = m >= 11 * 60 && m <= 14 * 60 + 30 && !stats.sorted.some(function (e) { return e.dir === 'OUT' && e.type === 'dej'; }) ? 'dej' : m >= 16 * 60 ? 'entree' : 'sortie';
    entries.push({ id: uid(), date: d, time: t, dir: dir, type: type, src: 'Auto', created: Date.now() });
    save(); ui.tab = 'home'; ui.type = null;
    toast('Pointage ' + dir + ' automatique enregistré à ' + t + '.');
  }
  handleAuto();
  render();
  locate();
})();
