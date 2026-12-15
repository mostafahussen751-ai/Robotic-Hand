import { computeScores, FingerStateTracker, TUNING } from "../ESP32-S3/Main/data/hand-classifier.js";
import { buildHand, pose, rng } from "./hand-model.mjs";

const r = rng(12345);
const NAMES = ["thumb", "index", "middle", "ring", "pinky"];

// 1) Sweep: score vs flexion for the long fingers (no noise, no rotation).
console.log("flexion -> score (middle finger)   [0 = open hand, 1 = fist]");
for (let f = 0; f <= 1.0001; f += 0.1) {
  const s = computeScores(pose(buildHand([f, f, f, f]), r, { noise: 0, rotate: false }))[2];
  console.log(`  ${f.toFixed(1)} -> ${s.toFixed(2)}`);
}
console.log("thumb scores (no noise):");
for (const p of ["abducted", "adducted"]) console.log(`  ${p}:`, computeScores(pose(buildHand([0,0,0,0], { pose: p }), r, { noise: 0, rotate: false }))[0].toFixed(2));
for (const fold of [0.5, 1]) console.log(`  fold ${fold}:`, computeScores(pose(buildHand([1,1,1,1], { fold }), r, { noise: 0, rotate: false }))[0].toFixed(2));

// 2) All 32 open/closed combinations x random rotations/scales/noise.
function run(label, { noise, trials }) {
  let total = 0, wrong = 0;
  const perFinger = [0, 0, 0, 0, 0];
  for (let mask = 0; mask < 32; mask++) {
    for (let k = 0; k < trials; k++) {
      const open = NAMES.map((_, i) => (mask >> i) & 1);
      const flex = open.slice(1).map((o) => (o ? r() * 0.12 : 0.85 + r() * 0.15));
      const thumbPose = open[0] ? { pose: r() < 0.5 ? "abducted" : "adducted" } : { fold: 0.85 + r() * 0.15 };
      const lm = pose(buildHand(flex, thumbPose, open.slice(1).every(Boolean) ? r() : 0), r, { noise, scale: 0.8 + r() * 0.5 });
      const sc = computeScores(lm);
      sc.forEach((s, i) => { total++; if ((s >= 0.5 ? 1 : 0) !== open[i]) { wrong++; perFinger[i]++; } });
    }
  }
  console.log(`${label}: ${(100 * (1 - wrong / total)).toFixed(2)}% correct over ${total} finger decisions; errors per finger`, Object.fromEntries(NAMES.map((n, i) => [n, perFinger[i]])));
}
console.log("");
run("noise 0.00 cm", { noise: 0, trials: 40 });
run("noise 0.35 cm", { noise: 0.35, trials: 40 });
run("noise 0.60 cm", { noise: 0.6, trials: 40 });

// 3) Temporal behaviour: a finger held at the ambiguous midpoint must not flicker; a real close must switch fast.
const tr = new FingerStateTracker();
let flips = 0, prev = null;
for (let i = 0; i < 300; i++) {
  const lm = pose(buildHand([0.42, 0.42, 0.42, 0.42], { fold: 0.4 }), r, { noise: 0.35 });
  const { states } = tr.update(computeScores(lm), i * 66);
  if (prev && states.join() !== prev.join()) flips += states.filter((s, j) => s !== prev[j]).length;
  prev = states;
}
console.log(`\nflicker test: ${flips} state flips in 300 frames while holding a half-curled hand`);

const tr2 = new FingerStateTracker();
let t = 0, closedAt = null;
for (let i = 0; i < 20; i++) tr2.update(computeScores(pose(buildHand([0.03,0.03,0.03,0.03]), r, { noise: 0.35 })), (t += 66));
for (let i = 0; i < 20; i++) {
  const { states } = tr2.update(computeScores(pose(buildHand([0.95,0.95,0.95,0.95], { fold: 0.95 }), r, { noise: 0.35 })), (t += 66));
  if (closedAt === null && states.every((s) => s === 0)) closedAt = i + 1;
}
console.log(`latency test: all fingers reported CLOSED after ${closedAt} frame(s) (~${closedAt * 66} ms at 15 fps)`);

// 4) Accuracy after temporal smoothing + hysteresis (what the user actually sees), steady pose, 12 frames each.
{
  let total = 0, wrong = 0;
  const perFinger = [0, 0, 0, 0, 0];
  for (let mask = 0; mask < 32; mask++) for (let k = 0; k < 20; k++) {
    const open = NAMES.map((_, i) => (mask >> i) & 1);
    const flex = open.slice(1).map((o) => (o ? r() * 0.12 : 0.85 + r() * 0.15));
    const thumbPose = open[0] ? { pose: r() < 0.5 ? "abducted" : "adducted" } : { fold: 0.85 + r() * 0.15 };
    const base = buildHand(flex, thumbPose, open.slice(1).every(Boolean) ? r() : 0);
    const scale = 0.8 + r() * 0.5;
    const trk = new FingerStateTracker();
    let out;
    for (let i = 0; i < 12; i++) out = trk.update(computeScores(pose(base, r, { noise: 0.35, scale })), i * 66);
    out.states.forEach((s, i) => { total++; if (s !== open[i]) { wrong++; perFinger[i]++; } });
  }
  console.log(`\nafter tracker (noise 0.35 cm): ${(100 * (1 - wrong / total)).toFixed(2)}% correct over ${total}; errors`, Object.fromEntries(NAMES.map((n, i) => [n, perFinger[i]])));
}
