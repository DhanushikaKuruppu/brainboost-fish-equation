
// The game rules, now on the SERVER. Pure functions: no network, no files, so they are easy to test.
// The browser never sees the solution, so a player cannot cheat by reading it.
const LEVELS = { easy: { secs: 60, n: 2 }, medium: { secs: 30, n: 3 }, hard: { secs: 15, n: 4 } };
const ROUNDS = 5;                       // rounds in one mission
const OPS = ['+', '-', '×', '÷'];
const GRACE_MS = 1500;                  // extra time allowed for the network delay

const pick = a => a[Math.floor(Math.random() * a.length)];
const apply = (a, op, b) => op === '+' ? a + b : op === '-' ? a - b : op === '×' ? a * b : a / b;
// Works the sum from left to right.
const evaluate = (nums, ops) => nums.slice(1).reduce((acc, n, i) => apply(acc, ops[i], n), nums[0]);
const describe = (nums, ops) => nums.reduce((s, n, i) => s + (i ? ' ' + ops[i - 1] + ' ' : '') + n, '');
// A division is allowed only when it gives a whole number.
const hasExactDivision = (nums, ops) => {
  let value = nums[0];
  for (let i = 0; i < ops.length; i++) {
    if (ops[i] === '÷' && value % nums[i + 1] !== 0) return false;
    value = apply(value, ops[i], nums[i + 1]);
  }
  return true;
};

// Makes one round from the fish puzzles. The target comes from a real combination, so a solution always exists.
function build(puzzles) {
  const nums = puzzles.map(p => p.solution);
  let ops, target;
  for (let i = 0; i < 100; i++) {
    ops = nums.slice(1).map(() => pick(OPS)); target = evaluate(nums, ops) + 0;   // + 0 turns -0 into 0
    if (hasExactDivision(nums, ops) && Number.isInteger(target) && target >= 0 && target <= 999) break;
    ops = nums.slice(1).map(() => '+'); target = evaluate(nums, ops) + 0;   // all-plus is always valid
  }
  return { images: puzzles.map(p => p.image), nums, target, solution: describe(nums, ops) + ' = ' + target };
}

// 10 + seconds left + 2 for each correct answer in a row (at most 5 in a row).
const pointsFor = (left, streak) => 10 + left + Math.min(streak, 5) * 2;
const validOps = (ops, gaps) => Array.isArray(ops) && ops.length === gaps && ops.every(o => OPS.includes(o));

module.exports = { LEVELS, ROUNDS, OPS, GRACE_MS, evaluate, build, pointsFor, validOps };
