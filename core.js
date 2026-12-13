/* Logique métier : calculs de durées et préparation de l'export. */
(function (global) {
  'use strict';
  var TYPES = {
    entree: { label: 'Arrivée / départ', excel: 'Entrée' },
    dej: { label: 'Pause déjeuner', excel: 'Déjeuner' },
    sortie: { label: 'Sortie banque', excel: 'Sortie' }
  };
  function mins(t) { var a = t.split(':'); return (+a[0]) * 60 + (+a[1]); }
  function fmt(m) { m = Math.max(0, Math.round(m)); var h = Math.floor(m / 60), r = m % 60; return h + 'h' + (r < 10 ? '0' : '') + r; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isoDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function hhmm(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function sortEntries(list) {
    return list.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      if (a.time !== b.time) return a.time < b.time ? -1 : 1;
      return (a.created || 0) - (b.created || 0);
    });
  }
  function dayEntries(all, date) { return sortEntries(all.filter(function (e) { return e.date === date; })); }
  /* Statistiques d'une journée. nowMin : minute actuelle si c'est aujourd'hui (compteur en cours), sinon null. */
  function dayStats(list, nowMin) {
    var sorted = sortEntries(list), atBank = 0, away = 0, segs = {};
    sorted.forEach(function (e, i) {
      var nxt = sorted[i + 1];
      var running = !nxt && nowMin !== null && nowMin !== undefined;
      if (!nxt && !running) { segs[e.id] = null; return; }
      var end = nxt ? mins(nxt.time) : Math.max(nowMin, mins(e.time));
      var d = Math.max(0, end - mins(e.time));
      if (e.dir === 'IN') {
        if (nxt && nxt.dir === 'IN') { segs[e.id] = { kind: 'warn', text: 'Pointage OUT manquant après celui-ci' }; return; }
        atBank += d;
        segs[e.id] = { kind: 'in', d: d, cum: atBank, running: running };
      } else {
        if (nxt && nxt.dir === 'OUT') { segs[e.id] = { kind: 'warn', text: 'Pointage IN manquant après celui-ci' }; return; }
        if (!running) away += d;
        segs[e.id] = { kind: 'out', d: d, running: running };
      }
    });
    var last = sorted[sorted.length - 1];
    return { sorted: sorted, atBank: atBank, away: away, segs: segs, nextDir: !last || last.dir === 'OUT' ? 'IN' : 'OUT', last: last };
  }
  /* Paires IN/OUT d'une journée (une ligne Excel par paire). */
  function pairs(list) {
    var out = [], open = null;
    sortEntries(list).forEach(function (e) {
      if (e.dir === 'IN') {
        if (open) out.push({ tin: open.time, tout: '', type: open.type });
        open = e;
      } else {
        if (open) { out.push({ tin: open.time, tout: e.time, type: open.type }); open = null; }
        else out.push({ tin: '', tout: e.time, type: e.type });
      }
    });
    if (open) out.push({ tin: open.time, tout: '', type: open.type });
    return out;
  }
  function closedTotal(list) {
    return pairs(list).reduce(function (s, p) { return p.tin && p.tout ? s + Math.max(0, mins(p.tout) - mins(p.tin)) : s; }, 0);
  }
  function datesBetween(all, from, to) {
    var set = {};
    all.forEach(function (e) { if (e.date >= from && e.date <= to) set[e.date] = true; });
    return Object.keys(set).sort();
  }
  /* Construit les feuilles Excel pour la période [from, to]. */
  function exportSheets(all, from, to, X) {
    var rows = [['Date', 'Heure IN', 'Heure OUT', 'Type', 'Durée', 'Total jour']];
    var recap = [['Date', 'Jour', 'Total à la banque']];
    var jours = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
    var grand = 0;
    datesBetween(all, from, to).forEach(function (date) {
      var list = dayEntries(all, date), ps = pairs(list), tot = closedTotal(list);
      grand += tot;
      ps.forEach(function (p, i) {
        rows.push([
          { v: X.dateSerial(date), s: 'date' },
          p.tin ? { v: X.timeSerial(p.tin), s: 'time' } : '',
          p.tout ? { v: X.timeSerial(p.tout), s: 'time' } : '',
          TYPES[p.type] ? TYPES[p.type].excel : p.type,
          p.tin && p.tout ? { v: Math.max(0, mins(p.tout) - mins(p.tin)) / 1440, s: 'duration' } : '',
          i === 0 ? { v: tot / 1440, s: 'durationBold' } : ''
        ]);
      });
      var p = date.split('-');
      recap.push([{ v: X.dateSerial(date), s: 'date' }, jours[new Date(+p[0], +p[1] - 1, +p[2]).getDay()], { v: tot / 1440, s: 'duration' }]);
    });
    recap.push(['', { v: 'Total période', s: 'header' }, { v: grand / 1440, s: 'durationBold' }]);
    return [
      { name: 'Pointages', rows: rows, widths: [12, 10, 10, 11, 9, 11] },
      { name: 'Récap', rows: recap, widths: [12, 14, 18] }
    ];
  }
  function distanceM(a, b) {
    var R = 6371000, toR = Math.PI / 180;
    var dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  var api = { TYPES: TYPES, mins: mins, fmt: fmt, pad: pad, isoDate: isoDate, hhmm: hhmm, sortEntries: sortEntries, dayEntries: dayEntries, dayStats: dayStats, pairs: pairs, closedTotal: closedTotal, datesBetween: datesBetween, exportSheets: exportSheets, distanceM: distanceM };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else global.Core = api;
})(this);
