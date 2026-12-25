// The guest's way to $100,000 in one visit: what they caught in the money
// rain, their best jetski race and their best surf session, added up. Jane
// reads it out, and the souvenir card shows it. The best of each is kept on
// this device (localStorage), so she can say when a ride was the best yet;
// nothing leaves the page.
const KEY = 'crispy-best';
export const GOAL = 100000;

export function createWallet() {
  let best = {};
  try { best = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* private window */ }
  const got = { rain: 0, race: 0, surf: 0 };
  const last = {};             // each one's latest result
  const parts = Object.keys(got);
  let celebrated = false;
  return {
    got, last,
    get total() { return parts.reduce((n, k) => n + got[k], 0); },
    // What came out of the rain, a race or a surf session. Returns the result
    // with `best` (beats this device's best, and there was one), `sum` (the
    // visit's total now) and `reached` (true once: this one took it past the
    // goal).
    add(part, money, result = {}) {
      const before = this.total;
      got[part] = Math.max(got[part], Math.round(money || 0));
      const old = best[part] || 0;
      const r = { ...result, money, best: old > 0 && money > old, sum: this.total, reached: !celebrated && before < GOAL && this.total >= GOAL };
      if (r.reached) celebrated = true;
      if (money > old) {
        best[part] = Math.round(money);
        try { localStorage.setItem(KEY, JSON.stringify(best)); } catch { /* private window */ }
      }
      last[part] = r;
      return r;
    },
    reset() { for (const k of parts) { got[k] = 0; delete last[k]; } celebrated = false; },
  };
}
