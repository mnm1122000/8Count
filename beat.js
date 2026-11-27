// beat.js — finds BPM, every beat, and the "1" of each bar.
// Runs 100% on the device (no server, free). Method: spectral-flux onset
// envelope -> autocorrelation tempo -> dynamic-programming beat tracker
// (Ellis 2007, same idea librosa uses) -> bass-accent downbeat guess.

export const SR = 22050;
const WIN = 1024;
const HOP = 256;
export const FPS = SR / HOP; // onset frames per second (~86)

// Decode any video/audio file into a mono 22.05 kHz signal (browser only).
export async function decodeToMono(arrayBuffer) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  const buf = await ctx.decodeAudioData(arrayBuffer.slice(0));
  ctx.close();
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(buf.duration * SR)), SR);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start();
  const out = await off.startRendering();
  return out.getChannelData(0);
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    const halfLen = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < halfLen; k++) {
        const a = i + k, b = a + halfLen;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

function movingAverage(a, radius) {
  const out = new Float32Array(a.length);
  let sum = 0, count = 0;
  for (let i = 0; i < Math.min(radius, a.length); i++) { sum += a[i]; count++; }
  for (let i = 0; i < a.length; i++) {
    const add = i + radius, rem = i - radius - 1;
    if (add < a.length) { sum += a[add]; count++; }
    if (rem >= 0) { sum -= a[rem]; count--; }
    out[i] = sum / count;
  }
  return out;
}

// Onset strength: how much "new sound" starts in each ~12 ms frame.
// Also returns a bass-only version (kick drum) used to guess the "1".
export function onsetEnvelope(x) {
  const n = Math.max(0, Math.floor((x.length - WIN) / HOP) + 1);
  const half = WIN / 2;
  const hann = new Float32Array(WIN);
  for (let i = 0; i < WIN; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN);
  const lowBin = Math.max(2, Math.round((160 * WIN) / SR));
  const re = new Float32Array(WIN), im = new Float32Array(WIN);
  let prev = new Float32Array(half + 1), cur = new Float32Array(half + 1);
  const flux = new Float32Array(n), low = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    const off = f * HOP;
    for (let i = 0; i < WIN; i++) { re[i] = x[off + i] * hann[i]; im[i] = 0; }
    fft(re, im);
    let s = 0, sl = 0;
    for (let k = 1; k <= half; k++) {
      const m = Math.log1p(10 * Math.hypot(re[k], im[k]));
      cur[k] = m;
      const d = m - prev[k];
      if (d > 0) { s += d; if (k <= lowBin) sl += d; }
    }
    flux[f] = s; low[f] = sl;
    const t = prev; prev = cur; cur = t;
  }
  const norm = (a) => {
    const avg = movingAverage(a, Math.round(FPS * 0.5));
    const out = new Float32Array(a.length);
    let ss = 0;
    for (let i = 0; i < a.length; i++) { out[i] = Math.max(0, a[i] - avg[i]); ss += out[i] * out[i]; }
    const sd = Math.sqrt(ss / Math.max(1, a.length)) || 1;
    for (let i = 0; i < a.length; i++) out[i] /= sd;
    return out;
  };
  return { env: norm(flux), low: norm(low) };
}

function periodAc(env, L) {
  let s = 0;
  for (let t = 0; t + L < env.length; t++) s += env[t] * env[t + L];
  return s / Math.max(1, env.length - L);
}

// Tempo from autocorrelation, gently preferring dance tempos (~110 BPM).
export function estimatePeriod(env, { minBpm = 60, maxBpm = 190, centerBpm = 110 } = {}) {
  const minLag = Math.floor((60 * FPS) / maxBpm);
  const maxLag = Math.ceil((60 * FPS) / minBpm);
  const ac = new Float32Array(maxLag + 2);
  for (let L = minLag - 1; L <= maxLag + 1; L++) {
    let s = 0;
    for (let t = 0; t + L < env.length; t++) s += env[t] * env[t + L];
    ac[L] = s / Math.max(1, env.length - L);
  }
  let best = -1, bestL = minLag;
  for (let L = minLag; L <= maxLag; L++) {
    const bpm = (60 * FPS) / L;
    const w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / centerBpm) / 0.6, 2));
    // a real beat lag also lines up at 2x and 4x the lag (a bar), while
    // a hi-hat (half-beat) lag doesn't get extra support from bars
    const at = (k) => (k <= maxLag + 1 ? ac[k] : periodAc(env, k));
    const score = (ac[L] + 0.5 * at(2 * L) + 0.5 * at(4 * L)) * w;
    if (score > best) { best = score; bestL = L; }
  }
  // parabolic refinement for sub-frame accuracy
  const a = ac[bestL - 1], b = ac[bestL], c = ac[bestL + 1];
  const denom = a - 2 * b + c;
  const shift = denom !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom)) : 0;
  return bestL + shift;
}

// Dynamic programming: pick beat times that sit on strong onsets AND
// stay close to the tempo period.
export function trackBeats(env, period, tightness = 100) {
  const n = env.length;
  // light smoothing so beats land on the onset peak
  const local = movingAverage(env, Math.max(1, Math.round(period / 32)));
  const score = new Float32Array(n);
  const back = new Int32Array(n).fill(-1);
  for (let t = 0; t < n; t++) {
    const lo = Math.max(0, Math.round(t - 2 * period));
    const hi = Math.round(t - period / 2);
    let best = -Infinity, bi = -1;
    for (let p = lo; p <= hi; p++) {
      const r = Math.log((t - p) / period);
      const v = score[p] - tightness * r * r;
      if (v > best) { best = v; bi = p; }
    }
    if (bi >= 0 && best > 0) { score[t] = local[t] + best; back[t] = bi; }
    else score[t] = local[t];
  }
  let end = n - 1, bestS = -Infinity;
  for (let t = Math.max(0, n - Math.round(period)); t < n; t++) {
    if (score[t] > bestS) { bestS = score[t]; end = t; }
  }
  const frames = [];
  for (let t = end; t >= 0; t = back[t]) frames.push(t);
  frames.reverse();
  return frames;
}

// Which of the 4 beat positions is the "1"? Pick the phase with the
// strongest kick drum.
export function guessDownbeatPhase(beatFrames, low, env) {
  let bestPhase = 0, best = -Infinity;
  const peakAt = (arr, f) => {
    let m = 0;
    for (let k = Math.max(0, f - 2); k <= Math.min(arr.length - 1, f + 2); k++) m = Math.max(m, arr[k]);
    return m;
  };
  for (let phase = 0; phase < 4; phase++) {
    let s = 0, c = 0;
    for (let i = phase; i < beatFrames.length; i += 4) {
      s += peakAt(low, beatFrames[i]) + 0.25 * peakAt(env, beatFrames[i]);
      c++;
    }
    const v = c ? s / c : 0;
    if (v > best) { best = v; bestPhase = phase; }
  }
  return bestPhase;
}

// Full analysis of a mono signal. Returns BPM, beat times (seconds) and
// the index of the first beat that is a "1".
export function analyzeSignal(x) {
  const { env, low } = onsetEnvelope(x);
  if (env.length < FPS * 2) return { bpm: 0, beats: [], downbeat: 0 };
  const period = estimatePeriod(env);
  let frames = trackBeats(env, period);

  // trim beats in silence at the start / end
  const sm = movingAverage(env, Math.round(FPS * 0.2));
  let maxSm = 0;
  for (const v of sm) maxSm = Math.max(maxSm, v);
  const thr = 0.15 * maxSm;
  let first = 0, last = sm.length - 1;
  while (first < sm.length && sm[first] < thr) first++;
  while (last > 0 && sm[last] < thr) last--;
  frames = frames.filter((f) => f >= first - period * 0.5 && f <= last + period * 0.5);

  const beats = frames.map((f) => (f * HOP + WIN / 2) / SR);
  const gaps = [];
  for (let i = 1; i < beats.length; i++) gaps.push(beats[i] - beats[i - 1]);
  gaps.sort((a, b) => a - b);
  const med = gaps.length ? gaps[gaps.length >> 1] : (period * HOP) / SR;
  const bpm = 60 / med;
  const downbeat = guessDownbeatPhase(frames, low, env);
  return { bpm, beats, downbeat };
}

// Make half-time / double-time versions when the detector picks the wrong pulse.
export function halveBeats(beats) {
  return beats.filter((_, i) => i % 2 === 0);
}
export function doubleBeats(beats) {
  const out = [];
  for (let i = 0; i < beats.length; i++) {
    out.push(beats[i]);
    if (i + 1 < beats.length) out.push((beats[i] + beats[i + 1]) / 2);
  }
  return out;
}
