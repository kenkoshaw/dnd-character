// A monster's hit points. Pure.

// What the DM typed in the amount box: "7" → 7, "+3" → 3, "-5" → -5, else null.
export function typedAmount(text) {
  const t = String(text ?? '').trim();
  return /^[+-]?\d{1,5}$/.test(t) && Number(t) !== 0 ? Number(t) : null;
}

// hp {cur, max} after `change` points (negative: damage), kept in 0..max.
export function changeHp(hp, change) {
  const max = Math.max(1, Number(hp?.max) || 1);
  const cur = Math.min(max, Math.max(0, Number(hp?.cur) || 0));
  return { cur: Math.min(max, Math.max(0, cur + change)), max };
}
