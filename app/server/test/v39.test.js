import test from 'node:test';
import assert from 'node:assert/strict';
import { progressFacts } from '../../src/lib/progressFacts.js';

const now = new Date('2026-11-29T12:00:00+05:30').getTime(); const iso = (d) => new Date(now - d * 86400000).toISOString();
const a = (id, d, score, pct, kind = 'mock') => ({ id, kind, status: 'submitted', submittedAt: iso(d), score, maxMarks: 390, percentage: pct, accuracy: 60 });

test('week card counts only the last seven days and days practised', () => {
  const f = progressFacts([a(1, 0, 200, 51), a(2, 0.1, 220, 56), a(3, 2, 180, 46), a(4, 20, 150, 38)], now);
  assert.equal(f.week.count, 3); assert.equal(f.week.active, 2); assert.equal(f.week.bestPct, 56); assert.equal(f.week.days.length, 7);
  assert.equal(f.week.vsBefore, 18); // best this week 56 vs best before 38
});
test('gain card needs two mocks and compares first with best', () => {
  assert.equal(progressFacts([a(1, 1, 200, 51)], now).gain, null);
  const g = progressFacts([a(1, 30, 150, 38), a(2, 10, 210, 54), a(3, 1, 190, 49)], now).gain;
  assert.equal(g.points, 60); assert.equal(g.count, 3); assert.equal(g.best.id, 2);
});
test('nothing to share when there are no finished tests', () => {
  const f = progressFacts([{ id: 1, status: 'in_progress' }], now); assert.equal(f.week.count, 0); assert.equal(f.gain, null);
});
