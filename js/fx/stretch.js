// Makes a recorded sound last longer or shorter without changing its pitch, so
// that a shot is heard for as long as it flies, or cuts a piece out of it. Pure: works on plain samples.

const QUIET = 0.02;   // softer than this share of its loudest moment is silence
const GRAIN = 0.04;   // seconds: long enough to hold the pitch, short enough not to echo
const SEARCH = 0.008; // seconds a grain may shift to line up with the one before
const SKIP = 4;       // compare every so many samples: as good, and far quicker

// Where a sound starts and stops being heard, as [first, end) samples.
export function heard(samples) {
  // (Plain loops: over a hundred recordings go through here at the first press.)
  let peak = 0, first = 0, end = samples.length;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  while (first < end && !(Math.abs(samples[first]) > peak * QUIET)) first++;
  while (end > first && !(Math.abs(samples[end - 1]) > peak * QUIET)) end--;
  return first < end ? [first, end] : [0, 0];
}

// The loudest `length` samples, faded in and out: a few steps of a longer run.
export function cut(samples, length, rate) {
  const n = samples.length, step = Math.round(rate * GRAIN / 4), fade = Math.round(rate * GRAIN / 2);
  length = Math.round(length);
  if (length >= n || length < fade * 2) return samples;
  const upTo = new Float64Array(n + 1); // the power of everything before each sample
  for (let i = 0; i < n; i++) upTo[i + 1] = upTo[i] + samples[i] * samples[i];
  let first = 0;
  for (let from = 0; from + length <= n; from += step)
    if (upTo[from + length] - upTo[from] > upTo[first + length] - upTo[first]) first = from;
  const out = samples.slice(first, first + length);
  for (let i = 0; i < fade; i++) { out[i] *= i / fade; out[length - 1 - i] *= i / fade; }
  return out;
}

// The samples made to last `length` samples. Short overlapping grains are taken
// evenly from start to end, each shifted a little to fit on to the last one.
// It runs as a shot is fired, so it has to be quick.
export function stretch(samples, length, rate) {
  const n = samples.length, hop = Math.round(rate * GRAIN / 2), grain = hop * 2;
  length = Math.round(length);
  if (length === n || n < grain * 2 || length < grain) return samples;
  const out = new Float32Array(length), search = Math.round(rate * SEARCH);
  // With silence on both sides, so that no grain has to look where the sound ends.
  const pad = search + grain * 2, wide = new Float32Array(n + pad * 2);
  wide.set(samples, pad);
  const fade = Float32Array.from({ length: grain }, (_, i) => 0.5 + 0.5 * Math.cos(Math.PI * (i - hop) / hop));
  const compared = Math.ceil(grain / SKIP) * SKIP, whole = Math.floor(grain / (SKIP * 4)) * SKIP * 4;
  let last = 0;
  for (let to = 0; to < length + hop; to += hop) {
    const middle = Math.round(to / length * n);
    let from = middle;
    if (to > 0) {
      // What would have followed the last grain is what this one should be like.
      let best = -Infinity, a = pad + middle - search - hop, power = 1e-9;
      for (let i = 0; i < grain; i += SKIP) power += wide[a + i] * wide[a + i];
      for (let shift = -search; shift <= search; shift += SKIP, a += SKIP) {
        // Four sums side by side: a processor does those at once.
        let m0 = 0, m1 = 0, m2 = 0, m3 = 0, x = a, y = pad + last;
        for (const end = y + whole; y < end; x += SKIP * 4, y += SKIP * 4) {
          m0 += wide[x] * wide[y];
          m1 += wide[x + SKIP] * wide[y + SKIP];
          m2 += wide[x + SKIP * 2] * wide[y + SKIP * 2];
          m3 += wide[x + SKIP * 3] * wide[y + SKIP * 3];
        }
        for (const end = pad + last + grain; y < end; x += SKIP, y += SKIP) m0 += wide[x] * wide[y];
        const score = (m0 + m1 + m2 + m3) / Math.sqrt(Math.max(power, 1e-9));
        if (score > best) { best = score; from = middle + shift; }
        const gone = wide[a], come = wide[a + compared]; // the next one is a step further on
        power += come * come - gone * gone;
      }
    }
    const start = Math.max(0, hop - to), end = Math.min(grain, length - to + hop);
    for (let i = start; i < end; i++) out[to - hop + i] += wide[pad + from - hop + i] * fade[i];
    last = from;
  }
  return out;
}

// A piece cut to start where its own end leaves off, so that it can loop unheard:
// its last `blend` samples are mixed into the first ones. Channels: one Float32Array each.
export function seamless(channels, blend) {
  const n = channels[0].length;
  const fade = Math.max(0, Math.min(Math.floor(n / 4), Math.round(blend)));
  return channels.map(x => {
    const out = x.slice(0, n - fade);
    for (let i = 0; i < fade; i++) {
      const t = (i / fade) * Math.PI / 2; // equal power: the loudness stays level
      out[i] = x[i] * Math.sin(t) + x[n - fade + i] * Math.cos(t);
    }
    return out;
  });
}
