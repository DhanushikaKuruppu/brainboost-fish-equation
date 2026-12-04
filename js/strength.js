

// Password strength meter score (advisory only; the real rules are enforced in auth.js).
const LABELS = ['', 'Too weak', 'Weak', 'Okay', 'Strong', 'Excellent'];
export function strength(pw) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  const score = pw ? Math.max(s, 1) : 0;
  return { score, label: LABELS[score] };
}
