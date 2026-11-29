const DAY = 86400000;
const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

/** Work out the numbers for both cards from the student's submitted attempts. Pure, so it can be tested. */
export function progressFacts(hist, now = Date.now()) {
  const done = (hist || []).filter((a) => a.status === 'submitted' && a.submittedAt && a.percentage != null).map((a) => ({ ...a, t: new Date(a.submittedAt).getTime() })).sort((x, y) => x.t - y.t);
  const weekFrom = new Date(now).setHours(0, 0, 0, 0) - 6 * DAY;
  const week = done.filter((a) => a.t >= weekFrom && a.t <= now + DAY);
  const days = Array.from({ length: 7 }, (_, i) => { const t = weekFrom + i * DAY; return { t, n: week.filter((a) => dayKey(a.t) === dayKey(t)).length }; });
  const mocks = done.filter((a) => a.kind === 'mock');
  const first = mocks[0]; const best = mocks.length ? mocks.reduce((b, a) => (a.percentage > b.percentage ? a : b)) : null;
  const before = week.length ? mocks.filter((a) => a.t < weekFrom) : [];
  return {
    week: { count: week.length, days, active: days.filter((d) => d.n).length, bestPct: week.length ? Math.max(...week.map((a) => a.percentage)) : null, accuracy: week.length ? Math.round(week.reduce((s, a) => s + (a.accuracy || 0), 0) / week.length) : null, bestScore: week.length ? week.reduce((b, a) => (a.score > b.score ? a : b)) : null,
      vsBefore: before.length && week.some((a) => a.kind === 'mock') ? Math.round((Math.max(...week.filter((a) => a.kind === 'mock').map((a) => a.percentage)) - Math.max(...before.map((a) => a.percentage))) * 10) / 10 : null },
    gain: mocks.length >= 2 ? { first, best, latest: mocks[mocks.length - 1], points: Math.round((best.score - first.score) * 10) / 10, pct: Math.round((best.percentage - first.percentage) * 10) / 10, count: mocks.length, maxMarks: best.maxMarks } : null,
  };
}

