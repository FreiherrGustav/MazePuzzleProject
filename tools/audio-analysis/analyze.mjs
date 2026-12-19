// Audio analysis for the game's mp3s: stats table + spectrogram PNGs.
// Usage: node analyze.mjs [dir ...]   (defaults: ../../Music ../../Sounds)
// Output: ./out/report.md, ./out/report.json, ./out/spectrograms/<name>.png
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MPEGDecoder } from "mpg123-decoder";
import { PNG } from "pngjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, "out");
const SPEC_DIR = path.join(OUT, "spectrograms");
fs.mkdirSync(SPEC_DIR, { recursive: true });

const dirs = process.argv.slice(2).length
  ? process.argv.slice(2).map((d) => path.resolve(d))
  : [path.join(HERE, "../../Music"), path.join(HERE, "../../Sounds")];

// ---------- FFT (radix-2, in place) ----------
function makeFFT(n) {
  const levels = Math.log2(n);
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = Math.sin((2 * Math.PI * i) / n); }
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < levels; b++) r |= ((i >> b) & 1) << (levels - 1 - b); rev[i] = r; }
  return function fft(re, im) {
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const l = j + half;
          const tr = re[l] * cos[k] + im[l] * sin[k];
          const ti = -re[l] * sin[k] + im[l] * cos[k];
          re[l] = re[j] - tr; im[l] = im[j] - ti; re[j] += tr; im[j] += ti;
        }
      }
    }
  };
}
const hann = (n) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));

const db = (x) => (x > 1e-9 ? 20 * Math.log10(x) : -180);
const NOTE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
// Krumhansl-Schmuckler key profiles
const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
function corr(a, b) {
  const n = a.length, ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n;
  let num = 0, da = 0, dbb = 0;
  for (let i = 0; i < n; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; dbb += (b[i] - mb) ** 2; }
  return num / Math.sqrt(da * dbb || 1);
}
function estimateKey(chroma) {
  let best = { score: -2 };
  for (let k = 0; k < 12; k++) {
    const rot = (p) => p.map((_, i) => p[(i - k + 12) % 12]);
    const sM = corr(chroma, rot(MAJ)), sm = corr(chroma, rot(MIN));
    if (sM > best.score) best = { score: sM, name: NOTE[k] + " major" };
    if (sm > best.score) best = { score: sm, name: NOTE[k] + " minor" };
  }
  return best;
}

// ---------- per-file analysis ----------
function analyze(mono, sr, channels, left, right) {
  const len = mono.length, dur = len / sr;
  // levels
  let peak = 0, sumSq = 0, clip = 0;
  for (let c = 0; c < channels; c++) {
    const ch = c === 0 ? left : right;
    for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > peak) peak = a; if (a >= 0.999) clip++; }
  }
  for (let i = 0; i < len; i++) sumSq += mono[i] * mono[i];
  const rms = Math.sqrt(sumSq / len);

  // per-0.5s RMS envelope
  const win = Math.max(1, Math.round(sr * 0.5));
  const env = [];
  for (let s = 0; s < len; s += win) {
    let a = 0, n = 0;
    for (let i = s; i < Math.min(len, s + win); i++) { a += mono[i] * mono[i]; n++; }
    env.push(db(Math.sqrt(a / n)));
  }
  const SIL = -55;
  let lead = 0; while (lead < env.length && env[lead] < SIL) lead++;
  let trail = 0; while (trail < env.length && env[env.length - 1 - trail] < SIL) trail++;

  // loop seam: RMS of last/first 1s (how abruptly it ends vs starts)
  const seg = (a, b) => { let s = 0; const n = Math.max(1, b - a); for (let i = a; i < b; i++) s += mono[i] * mono[i]; return db(Math.sqrt(s / n)); };
  const sec = Math.min(len, sr);
  const headDb = seg(0, sec), tailDb = seg(len - sec, len), lastTenth = seg(Math.max(0, len - Math.round(sr * 0.1)), len);
  const firstTenth = seg(0, Math.round(sr * 0.1));

  // STFT pass: centroid, band energy, chroma, flux
  const N = 4096, HOP = 2048, fft = makeFFT(N), w = hann(N);
  const re = new Float64Array(N), im = new Float64Array(N);
  const bins = N / 2, binHz = sr / N;
  const chroma = new Float64Array(12);
  const bandE = { sub: 0, low: 0, mid: 0, high: 0, air: 0 }; // <120, 120-500, 500-2k, 2k-6k, >6k
  let centroidSum = 0, centroidW = 0;
  let prev = new Float64Array(bins);
  const flux = [];
  for (let s = 0; s + N <= len; s += HOP) {
    for (let i = 0; i < N; i++) { re[i] = mono[s + i] * w[i]; im[i] = 0; }
    fft(re, im);
    let fl = 0, mSum = 0, mfSum = 0;
    for (let k = 1; k < bins; k++) {
      const m = Math.hypot(re[k], im[k]), f = k * binHz;
      const d = m - prev[k]; if (d > 0) fl += d; prev[k] = m;
      const e = m * m;
      mSum += m; mfSum += m * f;
      if (f < 120) bandE.sub += e; else if (f < 500) bandE.low += e; else if (f < 2000) bandE.mid += e; else if (f < 6000) bandE.high += e; else bandE.air += e;
      if (f >= 65 && f <= 2100) {
        const midi = 69 + 12 * Math.log2(f / 440);
        chroma[((Math.round(midi) % 12) + 12) % 12] += m;
      }
    }
    flux.push(fl);
    if (mSum > 0) { centroidSum += mfSum / mSum; centroidW++; }
  }
  const totE = Object.values(bandE).reduce((a, b) => a + b, 0) || 1;
  const bandPct = Object.fromEntries(Object.entries(bandE).map(([k, v]) => [k, +((100 * v) / totE).toFixed(1)]));
  const cs = Array.from(chroma), cmax = Math.max(...cs) || 1;
  const topNotes = cs.map((v, i) => ({ n: NOTE[i], v: v / cmax })).sort((a, b) => b.v - a.v).slice(0, 5).map((x) => `${x.n}(${x.v.toFixed(2)})`);
  const key = estimateKey(cs);

  // tempo via autocorrelation of flux (60-200 BPM)
  let tempo = null;
  if (flux.length > 40 && dur > 4) {
    const fps = sr / HOP, mean = flux.reduce((a, b) => a + b, 0) / flux.length;
    const x = flux.map((v) => v - mean);
    let bestLag = 0, bestV = -Infinity;
    for (let bpm = 60; bpm <= 200; bpm += 0.5) {
      const lag = (60 / bpm) * fps; const l0 = Math.floor(lag), fr = lag - l0;
      let sum = 0, n = 0;
      for (let i = 0; i + l0 + 1 < x.length; i++) { sum += x[i] * (x[i + l0] * (1 - fr) + x[i + l0 + 1] * fr); n++; }
      const v = sum / n; if (v > bestV) { bestV = v; bestLag = bpm; }
    }
    tempo = bestLag;
  }

  return {
    dur, peakDb: db(peak), rmsDb: db(rms), crest: db(peak) - db(rms), clipSamples: clip,
    leadSilenceSec: lead * 0.5, trailSilenceSec: trail * 0.5,
    headDb, tailDb, firstTenthDb: firstTenth, lastTenthDb: lastTenth,
    centroidHz: centroidW ? centroidSum / centroidW : 0, bandPct, topNotes, key: key.name, keyScore: key.score, tempo,
    env,
  };
}

// ---------- spectrogram ----------
const MAGMA = [[0, 0, 4], [28, 16, 68], [79, 18, 123], [129, 37, 129], [181, 54, 122], [229, 80, 100], [251, 135, 97], [254, 194, 135], [252, 253, 191]];
function colorMap(t) {
  t = Math.min(1, Math.max(0, t)) * (MAGMA.length - 1);
  const i = Math.min(MAGMA.length - 2, Math.floor(t)), f = t - i;
  return MAGMA[i].map((c, j) => c + (MAGMA[i + 1][j] - c) * f);
}
function spectrogram(mono, sr, dur, file) {
  const N = 4096, fft = makeFFT(N), w = hann(N), re = new Float64Array(N), im = new Float64Array(N);
  const W = Math.min(1400, Math.max(200, Math.round(dur * 25))), H = 384;
  const fMin = 40, fMax = Math.min(16000, sr / 2 - 100), binHz = sr / N;
  const grid = new Float32Array(W * H); let gmax = -Infinity;
  for (let x = 0; x < W; x++) {
    const centre = Math.floor(((x + 0.5) / W) * mono.length);
    const s = Math.max(0, Math.min(mono.length - N, centre - N / 2));
    for (let i = 0; i < N; i++) { re[i] = (mono[s + i] || 0) * w[i]; im[i] = 0; }
    fft(re, im);
    for (let y = 0; y < H; y++) {
      const f0 = fMin * Math.pow(fMax / fMin, (H - 1 - y) / H), f1 = fMin * Math.pow(fMax / fMin, (H - y) / H);
      const k0 = Math.max(1, Math.floor(f0 / binHz)), k1 = Math.max(k0 + 1, Math.ceil(f1 / binHz));
      let m = 0; for (let k = k0; k < k1 && k < N / 2; k++) m = Math.max(m, Math.hypot(re[k], im[k]));
      const d = db(m); grid[y * W + x] = d; if (d > gmax) gmax = d;
    }
  }
  const png = new PNG({ width: W + 40, height: H + 16 });
  png.data.fill(0); for (let i = 3; i < png.data.length; i += 4) png.data[i] = 255;
  const put = (x, y, c) => { if (x < 0 || y < 0 || x >= png.width || y >= png.height) return; const o = (y * png.width + x) * 4; png.data[o] = c[0]; png.data[o + 1] = c[1]; png.data[o + 2] = c[2]; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(x + 40, y, colorMap((grid[y * W + x] - (gmax - 80)) / 80));
  // frequency gridlines + tick marks on left gutter (100, 1k, 10k brighter)
  for (const f of [100, 200, 500, 1000, 2000, 5000, 10000]) {
    const y = Math.round(H - 1 - (H * Math.log(f / fMin)) / Math.log(fMax / fMin));
    const major = f === 100 || f === 1000 || f === 10000;
    for (let x = 0; x < (major ? 38 : 18); x++) put(x, y, [200, 200, 200]);
    for (let x = 40; x < W + 40; x += major ? 2 : 6) put(x, y, major ? [90, 140, 90] : [60, 80, 60]);
  }
  // time ticks along the bottom: every 10s small, every 60s long
  for (let t = 0; t < dur; t += 10) {
    const x = 40 + Math.round((t / dur) * W), long = t % 60 === 0;
    for (let y = H; y < H + (long ? 16 : 7); y++) put(x, y, [200, 200, 200]);
  }
  fs.writeFileSync(file, PNG.sync.write(png));
  return { W, H };
}

// ---------- main ----------
const rows = [];
for (const dir of dirs) {
  const folder = path.basename(dir);
  const files = fs.readdirSync(dir).filter((f) => /\.mp3$/i.test(f)).sort();
  for (const f of files) {
    const buf = fs.readFileSync(path.join(dir, f));
    let res;
    const decoder = new MPEGDecoder(); await decoder.ready;
    try { res = decoder.decode(new Uint8Array(buf)); } catch (e) { console.error("decode fail", f, e.message); decoder.free(); continue; }
    decoder.free();
    const { channelData, sampleRate } = res;
    const left = channelData[0], right = channelData[1] || channelData[0];
    const mono = new Float32Array(left.length);
    for (let i = 0; i < mono.length; i++) mono[i] = (left[i] + right[i]) / 2;
    if (mono.length < 8192) { console.error("too short", f); continue; }
    const a = analyze(mono, sampleRate, channelData.length, left, right);
    const png = `${folder}__${f.replace(/\.mp3(\.mp3)?$/i, "").replace(/[^\w.-]+/g, "_")}.png`;
    spectrogram(mono, sampleRate, a.dur, path.join(SPEC_DIR, png));
    rows.push({ folder, file: f, sampleRate, channels: channelData.length, kbps: +((buf.length * 8) / a.dur / 1000).toFixed(0), png: `spectrograms/${png}`, ...a });
    console.log("ok", folder, f);
  }
}

const r1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : "-");
const spark = (env) => { // 0.5s-bucket RMS → compact bar string (max ~60 chars)
  const step = Math.max(1, Math.ceil(env.length / 60)); const out = [];
  for (let i = 0; i < env.length; i += step) out.push(Math.max(...env.slice(i, i + step)));
  const chars = "▁▂▃▄▅▆▇█";
  return out.map((v) => chars[Math.min(7, Math.max(0, Math.floor(((v + 60) / 50) * 8)))]).join("");
};
let md = `# Audio analysis\n\nGenerated ${new Date().toISOString()}. Levels in dBFS (0 = digital full scale). RMS ≈ loudness; compare RMS across tracks to spot volume mismatches. Silence threshold −55 dB per 0.5 s window.\n`;
for (const folder of [...new Set(rows.map((r) => r.folder))]) {
  md += `\n## ${folder}\n\n| File | Dur s | kbps | Peak | RMS | Crest | Clip | Lead/Trail sil s | Head/Tail 1s dB | Centroid Hz | Key | Tempo | Top pitch classes |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|\n`;
  for (const r of rows.filter((x) => x.folder === folder))
    md += `| ${r.file} | ${r1(r.dur)} | ${r.kbps} | ${r1(r.peakDb)} | ${r1(r.rmsDb)} | ${r1(r.crest)} | ${r.clipSamples} | ${r.leadSilenceSec}/${r.trailSilenceSec} | ${r1(r.headDb)}/${r1(r.tailDb)} | ${r.centroidHz.toFixed(0)} | ${r.dur > 8 ? `${r.key} (${r.keyScore.toFixed(2)})` : "-"} | ${r.tempo ?? "-"} | ${r.dur > 8 ? r.topNotes.slice(0, 4).join(" ") : "-"} |\n`;
  md += `\n### Loudness over time (each char ≈ ${"0.5s × bucket"}; ▁ quiet → █ loud)\n\n\`\`\`\n`;
  for (const r of rows.filter((x) => x.folder === folder && x.dur > 8)) md += `${r.file.slice(0, 44).padEnd(44)} ${spark(r.env)}\n`;
  md += "```\n\n### Band energy % (sub<120 / low 120–500 / mid 0.5–2k / high 2–6k / air>6k)\n\n";
  for (const r of rows.filter((x) => x.folder === folder)) md += `- ${r.file}: ${r.bandPct.sub} / ${r.bandPct.low} / ${r.bandPct.mid} / ${r.bandPct.high} / ${r.bandPct.air}\n`;
}
fs.writeFileSync(path.join(OUT, "report.md"), md);
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(rows.map(({ env, ...r }) => r), null, 1));
console.log("done:", rows.length, "files");
