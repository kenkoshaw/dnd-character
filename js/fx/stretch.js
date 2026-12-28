// Makes a recorded sound last longer or shorter without changing its pitch, so
// that a shot is heard for as long as it flies, or cuts a piece out of it. Pure: works on plain samples.

const QUIET = 0.02;   // softer than this share of its loudest moment is silence
const GRAIN = 0.04;   // seconds: long enough to hold the pitch, short enough not to echo
const SEARCH = 0.008; // seconds a grain may shift to line up with the one before
const SKIP = 4;       // compare every so many samples: as good, and far quicker

// Where a sound starts and stops being heard, as [first, end) samples.
export function heard(samples) {
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  const over = v => Math.abs(v) > peak * QUIET;
  const first = samples.findIndex(over);
  return first < 0 ? [0, 0] : [first, samples.findLastIndex(over) + 1];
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
export function stretch(samples, length, rate) {
  const n = samples.length, hop = Math.round(rate * GRAIN / 2), grain = hop * 2;
  length = Math.round(length);
  if (length === n || n < grain * 2 || length < grain) return samples;
  const out = new Float32Array(length), search = Math.round(rate * SEARCH);
  const at = i => (i >= 0 && i < n ? samples[i] : 0);
  let last = 0;
  for (let to = 0; to < length + hop; to += hop) {
    const middle = Math.round(to / length * n);
    let from = middle;
    if (to > 0) {
      // What would have followed the last grain is what this one should be like.
      let best = -Infinity;
      for (let shift = -search; shift <= search; shift += SKIP) {
        let match = 0, power = 1e-9;
        for (let i = -hop; i < hop; i += SKIP) {
          const v = at(middle + shift + i);
          match += v * at(last + hop + i);
          power += v * v;
        }
        const score = match / Math.sqrt(power);
        if (score > best) { best = score; from = middle + shift; }
      }
    }
    for (let i = -hop; i < hop; i++) {
      if (to + i >= 0 && to + i < length) out[to + i] += at(from + i) * (0.5 + 0.5 * Math.cos(Math.PI * i / hop));
    }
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
