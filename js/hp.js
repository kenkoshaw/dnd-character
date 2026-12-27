// Hit points of monsters and characters. Pure.

// What the DM typed in the amount box: "7" → 7, "+3" → 3, "-5" → -5, else null.
export function typedAmount(text) {
  const t = String(text ?? '').trim();
  return /^[+-]?\d{1,5}$/.test(t) && Number(t) !== 0 ? Number(t) : null;
}

// The damage or healing a person typed for an attack: a whole number from 0
// (a miss), or null.
export function typedPoints(text) {
  const t = String(text ?? '').trim();
  return /^\d{1,4}$/.test(t) ? Number(t) : null;
}

// hp {cur, max} after `change` points (negative: damage), kept in 0..max.
export function changeHp(hp, change) {
  const max = Math.max(1, Number(hp?.max) || 1);
  const cur = Math.min(max, Math.max(0, Number(hp?.cur) || 0));
  return { cur: Math.min(max, Math.max(0, cur + change)), max };
}

// A character's synced health (ddb/hp) after `change` points, or null when it
// has none on the board. Damage uses up temporary points first. eff: effective(ddb).
export function changeSheetHp(hp, eff, change) {
  if (!hp || eff?.hpMax == null) return null;
  const temp = Math.max(0, eff.hpTemp || 0);
  const absorbed = change < 0 ? Math.min(temp, -change) : 0;
  const { cur } = changeHp({ cur: eff.hpCur, max: eff.hpMax }, change + absorbed);
  return { ...hp, cur, temp: temp - absorbed };
}
