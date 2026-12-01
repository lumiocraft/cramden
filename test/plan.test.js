const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/plan.js');

const exam = (name, date, topics) => ({ name, date, topics: P.parseTopics(topics) });

test('parseTopics reads confidence and defaults to 3', () => {
  assert.deepStrictEqual(P.parseTopics('Limits, 2\nDerivatives\n\nIntegrals 5'), [
    { name: 'Limits', confidence: 2 }, { name: 'Derivatives', confidence: 3 }, { name: 'Integrals', confidence: 5 }]);
});

test('dates: invalid and past exams are skipped with a warning', () => {
  const r = P.buildPlan({ today: '2026-12-01', hoursPerDay: 2, exams: [exam('A', '2026-02-30', 'x'), exam('B', '2026-11-30', 'x'), exam('C', '2026-12-10', '')] });
  assert.strictEqual(r.warnings.length, 3);
  assert.strictEqual(r.summary.length, 0);
});

test('weak topics get more blocks than strong ones', () => {
  const r = P.buildPlan({ today: '2026-12-01', hoursPerDay: 4, exams: [exam('Math', '2026-12-20', 'Weak, 1\nStrong, 5')] });
  const count = (n) => r.days.flatMap(d => d.blocks).filter(b => b.topic === n && b.kind === 'study').length;
  assert.strictEqual(count('Weak'), 10);
  assert.strictEqual(count('Strong'), 2);
});

test('nothing is scheduled on or after the exam day, and review lands in the last days', () => {
  const r = P.buildPlan({ today: '2026-12-01', hoursPerDay: 4, exams: [exam('Math', '2026-12-10', 'A, 2\nB, 4')] });
  assert.ok(r.days.every(d => d.date < '2026-12-10'));
  const reviews = r.days.filter(d => d.blocks.some(b => b.kind === 'review')).map(d => d.date);
  assert.ok(reviews.length > 0);
  assert.ok(reviews.every(d => d >= '2026-12-08'));
});

test('rest weekdays get no blocks', () => {
  const r = P.buildPlan({ today: '2026-12-01', hoursPerDay: 3, restWeekdays: [0], exams: [exam('Math', '2026-12-15', 'A, 1\nB, 1')] });
  const sun = r.days.filter(d => new Date(d.date + 'T00:00:00Z').getUTCDay() === 0);
  assert.ok(sun.length > 0 && sun.every(d => d.blocks.length === 0));
});

test('not enough time is reported, never hidden', () => {
  const r = P.buildPlan({ today: '2026-12-01', hoursPerDay: 1, exams: [exam('Math', '2026-12-04', 'A, 1\nB, 1\nC, 1')] });
  assert.ok(r.summary[0].missing > 0);
  assert.ok(r.warnings.some(w => w.includes('Not enough study time')));
  assert.strictEqual(r.summary[0].planned + r.summary[0].missing, r.summary[0].need);
});

test('plenty of time: everything fits, no warnings', () => {
  const r = P.buildPlan({ today: '2026-12-01', hoursPerDay: 4, exams: [exam('Math', '2026-12-25', 'A, 3\nB, 3')] });
  assert.strictEqual(r.summary[0].missing, 0);
  assert.strictEqual(r.warnings.length, 0);
});

test('the sooner exam is served first when time is short', () => {
  const r = P.buildPlan({ today: '2026-12-01', hoursPerDay: 2, exams: [exam('Soon', '2026-12-05', 'A, 1'), exam('Later', '2026-12-30', 'B, 1')] });
  const first = r.days[0].blocks[0];
  assert.strictEqual(first.exam, 'Soon');
});

test('at most two blocks in a row on one topic when another is available', () => {
  const r = P.buildPlan({ today: '2026-12-01', hoursPerDay: 4, exams: [exam('Math', '2026-12-30', 'A, 1\nB, 1')] });
  for (const d of r.days) {
    let run = 0, prev = '';
    for (const b of d.blocks) { run = b.topic === prev ? run + 1 : 1; prev = b.topic; assert.ok(run <= 2 || d.blocks.every(x => x.topic === b.topic)); }
  }
});

test('ICS has valid structure, CRLF and escaped text', () => {
  const r = P.buildPlan({ today: '2026-12-01', hoursPerDay: 2, exams: [exam('Math, Y1', '2026-12-05', 'Limits; part 1, 2')] });
  const ics = P.toICS(r, { startTime: '18:00', stamp: '20261201T000000Z' });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
  assert.strictEqual((ics.match(/BEGIN:VEVENT/g) || []).length, (ics.match(/END:VEVENT/g) || []).length);
  assert.ok(ics.includes('DTSTART:20261201T180000'));
  assert.ok(ics.includes('Math\\, Y1'));
  assert.ok(ics.includes('Limits\\; part 1'));
});

test('ICS skips sessions that would pass midnight', () => {
  const r = P.buildPlan({ today: '2026-12-01', hoursPerDay: 4, exams: [exam('Math', '2026-12-05', 'A, 1')] });
  const ics = P.toICS(r, { startTime: '23:45' });
  assert.ok(!ics.includes('BEGIN:VEVENT'));
});

test('gradeNeeded', () => {
  assert.deepStrictEqual(P.gradeNeeded([{ weight: 60, score: 80 }], 40, 85), { needed: 92.5, possible: true, note: '' });
  assert.strictEqual(P.gradeNeeded([{ weight: 60, score: 50 }], 40, 90).possible, false);
  assert.strictEqual(P.gradeNeeded([{ weight: 70, score: 50 }], 40, 90).possible, false);
  assert.strictEqual(P.gradeNeeded([], 0, 50).possible, false);
});

test('far-future exam dates are skipped fast with a warning (year typo)', () => {
  const t0 = Date.now();
  const r = P.buildPlan({ today: '2026-12-01', hoursPerDay: 2, exams: [exam('Typo', '9999-12-31', 'A, 1'), exam('Ok', '2026-12-10', 'B, 1')] });
  assert.ok(Date.now() - t0 < 1000);
  assert.ok(r.days.length <= P.MAX_DAYS);
  assert.ok(r.warnings.some(w => w.includes('Typo') && w.includes('check the year')));
  assert.strictEqual(r.summary.length, 1);
  const edge = P.buildPlan({ today: '2026-12-01', hoursPerDay: 2, exams: [exam('Edge', '2028-01-06', 'A, 1')] });
  assert.strictEqual(edge.summary.length, 0);
});

test('duplicate exam names are made unique with a warning', () => {
  const r = P.buildPlan({ today: '2026-12-01', hoursPerDay: 3, exams: [exam('Math', '2026-12-10', 'A, 2'), exam('Math', '2026-12-12', 'B, 2')] });
  assert.deepStrictEqual(r.summary.map(s => s.exam), ['Math', 'Math (2)']);
  assert.ok(r.warnings.some(w => w.includes('Two exams were named')));
  const names = new Set(r.days.flatMap(d => d.blocks.map(b => b.exam)));
  assert.ok(names.has('Math') && names.has('Math (2)'));
});
