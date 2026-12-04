

// Rank titles earned from total points (pure function, easy to test).
const RANKS = [[800, 'Kraken'], [400, 'Barracuda'], [150, 'Trout'], [50, 'Minnow'], [0, 'Plankton']];
export const rankFor = points => RANKS.find(([min]) => points >= min)[1];

// How far the player is towards the next rank (null name = already at the top).
export function nextRank(p) {
  const i = RANKS.findIndex(([min]) => p >= min);
  if (i === 0) return { name: null, need: 0, pct: 100 };
  const [nextMin, name] = RANKS[i - 1], [curMin] = RANKS[i];
  return { name, need: nextMin - p, pct: Math.round(100 * (p - curMin) / (nextMin - curMin)) };
}

// Stars for a finished mission: all correct = 3, at least 60% = 2, at least one = 1.
export const starsFor = (correct, rounds) => correct === rounds ? 3 : correct >= Math.ceil(rounds * 0.6) ? 2 : correct >= 1 ? 1 : 0;
