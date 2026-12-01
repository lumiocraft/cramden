/* Lumio ExamPlan core. Pure functions, no DOM, no network. Works in browsers and Node. */
(function (root) {
  'use strict';

  var DAY = 86400000;
  var MAX_DAYS = 400; // planning horizon; protects against year typos such as 9999

  function parseISO(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').trim());
    if (!m) return null;
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    var d = new Date(t);
    if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
    return t;
  }
  function fmtISO(t) {
    var d = new Date(t);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
  }
  function weekday(t) { return new Date(t).getUTCDay(); } // 0 = Sunday

  /* "Topic name, 3" per line. Confidence 1 (weak) to 5 (strong). Missing or bad confidence = 3. */
  function parseTopics(text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (!line) return;
      var name = line, conf = 3;
      var m = /^(.*?)[,;:\t ]+([1-5])\s*$/.exec(line);
      if (m && m[1].trim()) { name = m[1].trim(); conf = +m[2]; }
      out.push({ name: name, confidence: conf });
    });
    return out;
  }

  /* Study blocks needed for a topic: weak topics need more. confidence 5 -> 2, 1 -> 10. */
  function studyNeed(conf) { return (6 - conf) * 2; }

  /*
   opts: {
     today: 'YYYY-MM-DD', hoursPerDay: number, restWeekdays: [0..6], blockMinutes: 30,
     reviewDays: 2,
     exams: [{ name, date: 'YYYY-MM-DD', topics: [{name, confidence}] }]
   }
   Returns { days:[{date, blocks:[{exam, topic, kind}]}], summary:[{exam, date, need, planned, missing}], warnings:[] }
  */
  function buildPlan(opts) {
    var warnings = [];
    var today = parseISO(opts.today);
    if (today === null) throw new Error('today must be YYYY-MM-DD');
    var blockMin = opts.blockMinutes || 30;
    var cap = Math.round((opts.hoursPerDay || 0) * 60 / blockMin);
    var rest = {};
    (opts.restWeekdays || []).forEach(function (w) { rest[w] = true; });
    var reviewDays = opts.reviewDays == null ? 2 : opts.reviewDays;

    var exams = [];
    (opts.exams || []).forEach(function (e) {
      var d = parseISO(e.date);
      if (d === null) { warnings.push('Exam "' + e.name + '" has an invalid date and was skipped.'); return; }
      if (d <= today) { warnings.push('Exam "' + e.name + '" is today or in the past and was skipped.'); return; }
      if ((d - today) / DAY > MAX_DAYS) { warnings.push('Exam "' + e.name + '" is more than ' + MAX_DAYS + ' days away (check the year) and was skipped.'); return; }
      var topics = (e.topics || []).filter(function (t) { return t && t.name; });
      if (!topics.length) { warnings.push('Exam "' + e.name + '" has no topics and was skipped.'); return; }
      var nm = e.name, k = 2;
      while (exams.some(function (x) { return x.name === nm; })) nm = e.name + ' (' + (k++) + ')';
      if (nm !== e.name) warnings.push('Two exams were named "' + e.name + '". The later one is shown as "' + nm + '".');
      exams.push({
        name: nm, date: d, topics: topics.map(function (t) {
          return { name: t.name, conf: t.confidence || 3, remaining: studyNeed(t.confidence || 3), reviewed: false, lastDay: -1 };
        }), planned: 0, need: 0
      });
    });
    exams.forEach(function (e) {
      e.need = e.topics.reduce(function (s, t) { return s + t.remaining + 1; }, 0); // +1 review block each
    });

    var days = [];
    var last = exams.reduce(function (m, e) { return Math.max(m, e.date); }, today);
    for (var t = today; t < last; t += DAY) {
      var day = { date: fmtISO(t), blocks: [] };
      days.push(day);
      if (rest[weekday(t)] || cap <= 0) continue;
      var prevKey = '';
      var run = 0;
      for (var b = 0; b < cap; b++) {
        var best = null, bestRate = -1;
        exams.forEach(function (e) {
          var left = Math.round((e.date - t) / DAY);
          if (left < 1) return;
          var rem = remainingFor(e);
          if (rem <= 0) return;
          var rate = rem / left;
          if (rate > bestRate) { bestRate = rate; best = e; }
        });
        if (!best) break;
        var left2 = Math.round((best.date - t) / DAY);
        var pick = pickItem(best, left2 <= reviewDays, prevKey, run);
        if (!pick) break;
        var key = best.name + '|' + pick.topic.name;
        run = key === prevKey ? run + 1 : 1;
        prevKey = key;
        if (pick.kind === 'study') pick.topic.remaining--; else pick.topic.reviewed = true;
        best.planned++;
        day.blocks.push({ exam: best.name, topic: pick.topic.name, kind: pick.kind });
      }
    }

    function remainingFor(e) {
      return e.topics.reduce(function (s, x) { return s + x.remaining + (x.reviewed ? 0 : 1); }, 0);
    }
    function pickItem(e, inReview, prevKey, run) {
      var cand = [];
      e.topics.forEach(function (x) {
        if (inReview && !x.reviewed) cand.push({ topic: x, kind: 'review', w: 100 - x.conf });
        else if (x.remaining > 0) cand.push({ topic: x, kind: 'study', w: x.remaining * 10 - x.conf });
      });
      if (!cand.length) return null;
      cand.sort(function (a, b) { return b.w - a.w; });
      for (var i = 0; i < cand.length; i++) {
        var k = e.name + '|' + cand[i].topic.name;
        if (k === prevKey && run >= 2 && cand.length > 1) continue; // interleave: at most 2 blocks in a row
        return cand[i];
      }
      return cand[0];
    }

    var summary = exams.map(function (e) {
      var missing = remainingFor(e);
      return { exam: e.name, date: fmtISO(e.date), need: e.need, planned: e.planned, missing: missing };
    });
    summary.forEach(function (s) {
      if (s.missing > 0) warnings.push('Not enough study time for "' + s.exam + '": ' + s.missing + ' of ' + s.need + ' blocks (' + (s.missing * blockMin / 60).toFixed(1).replace(/\.0$/, '') + ' h) do not fit. Add hours, drop a rest day, or accept lower coverage.');
    });
    return { days: days, summary: summary, warnings: warnings, blockMinutes: blockMin };
  }

  /* Merge consecutive blocks of the same exam+topic+kind for display. */
  function compactDay(day) {
    var out = [];
    day.blocks.forEach(function (b) {
      var l = out[out.length - 1];
      if (l && l.exam === b.exam && l.topic === b.topic && l.kind === b.kind) l.count++;
      else out.push({ exam: b.exam, topic: b.topic, kind: b.kind, count: 1 });
    });
    return out;
  }

  function icsEscape(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }

  /* One event per study session item, scheduled back to back from startTime ('HH:MM', floating local time). */
  function toICS(plan, opts) {
    opts = opts || {};
    var start = opts.startTime || '18:00';
    var stamp = opts.stamp || '20260101T000000Z';
    var sm = /^(\d{1,2}):(\d{2})$/.exec(start);
    var minutes = sm ? (+sm[1]) * 60 + (+sm[2]) : 18 * 60;
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Lumio//ExamPlan//EN', 'CALSCALE:GREGORIAN'];
    var n = 0;
    plan.days.forEach(function (day) {
      var cur = minutes;
      compactDay(day).forEach(function (it) {
        var dur = it.count * plan.blockMinutes;
        var d = day.date.replace(/-/g, '');
        var f = function (m) { var h = Math.floor(m / 60), mm = m % 60; return (h < 10 ? '0' : '') + h + (mm < 10 ? '0' : '') + mm + '00'; };
        if (cur + dur > 24 * 60) return; // would run past midnight; skip rather than write a wrong time
        n++;
        lines.push('BEGIN:VEVENT', 'UID:examplan-' + d + '-' + n + '@lumio', 'DTSTAMP:' + stamp,
          'DTSTART:' + d + 'T' + f(cur), 'DTEND:' + d + 'T' + f(cur + dur),
          'SUMMARY:' + icsEscape((it.kind === 'review' ? 'Review: ' : 'Study: ') + it.topic + ' (' + it.exam + ')'), 'END:VEVENT');
        cur += dur;
      });
    });
    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }

  /*
   Grade target. parts: [{weight, score}] already graded (weight in %, score in %), finalWeight in %, target in %.
   Returns { needed, possible, note }.
  */
  function gradeNeeded(parts, finalWeight, target) {
    var wsum = 0, earned = 0;
    parts.forEach(function (p) { wsum += p.weight; earned += p.weight * p.score / 100; });
    if (!(finalWeight > 0)) return { needed: null, possible: false, note: 'Final weight must be above 0.' };
    if (wsum + finalWeight > 100.0001) return { needed: null, possible: false, note: 'Weights add up to more than 100%.' };
    var needed = (target - earned) / finalWeight * 100;
    var note = '';
    if (wsum + finalWeight < 99.9999) note = 'Weights add up to ' + (wsum + finalWeight) + '%, so the remaining ' + (100 - wsum - finalWeight).toFixed(1).replace(/\.0$/, '') + '% is treated as zero.';
    return { needed: Math.round(needed * 10) / 10, possible: needed <= 100, note: note };
  }

  var api = { MAX_DAYS: MAX_DAYS, parseISO: parseISO, fmtISO: fmtISO, parseTopics: parseTopics, studyNeed: studyNeed, buildPlan: buildPlan, compactDay: compactDay, toICS: toICS, gradeNeeded: gradeNeeded };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.ExamPlan = api;
})(typeof self !== 'undefined' ? self : this);
