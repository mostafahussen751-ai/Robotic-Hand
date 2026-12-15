// Anatomical synthetic hand (units: cm) used only for testing the classifier.
// Hand frame: +y toward the fingers, +x toward the index side, +z out of the palm.
// Finger flexion curls toward +z (into the palm). Output: 21 MediaPipe-ordered landmarks.

const MCP = [[3.0, 9.0, 0], [0.8, 9.5, 0], [-1.3, 9.0, 0], [-3.2, 7.8, 0]]; // index..pinky
const SEG = [[4.0, 2.5, 2.0], [4.4, 2.8, 2.1], [4.0, 2.7, 2.1], [3.2, 1.8, 1.9]];
const FIST = [85, 100, 70]; // MCP, PIP, DIP flexion (deg) in a full fist
const rad = (d) => (d * Math.PI) / 180;

const THUMB_POSES = {
  abducted: [[4.6, 4.6, 1.2], [7.0, 6.6, 1.6], [8.9, 8.0, 1.8]],
  adducted: [[3.4, 4.8, 1.0], [4.2, 7.8, 1.2], [4.6, 10.0, 1.2]], // along the index finger
  fist: [[3.0, 4.0, 2.0], [2.4, 6.2, 3.6], [0.8, 7.4, 4.4]], // folded across the palm
};
const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// fingerFlex: 4 numbers in 0..1 (index..pinky). thumb: {pose:'abducted'|'adducted'} or {fold:0..1}.
export function buildHand(fingerFlex, thumb = { pose: "abducted" }, spread = 0) {
  const lm = new Array(21);
  lm[0] = [0, 0, 0];
  lm[1] = [2.0, 1.8, 0.5];
  const open = thumb.pose ? THUMB_POSES[thumb.pose] : THUMB_POSES.abducted;
  const closed = THUMB_POSES.fist;
  const tp = thumb.pose ? open : open.map((p, i) => lerp3(p, closed[i], thumb.fold));
  lm[2] = tp[0]; lm[3] = tp[1]; lm[4] = tp[2];

  for (let f = 0; f < 4; f++) {
    const flex = fingerFlex[f];
    const base = 5 + f * 4;
    lm[base] = MCP[f].slice();
    let cum = 0;
    let pos = MCP[f].slice();
    const yaw = rad(spread * (f - 1.5) * 4); // small fan-out in the palm plane when open
    for (let j = 0; j < 3; j++) {
      cum += rad(FIST[j] * flex);
      const dy = Math.cos(cum), dz = Math.sin(cum);
      pos = [pos[0] + SEG[f][j] * Math.sin(yaw) * dy, pos[1] + SEG[f][j] * Math.cos(yaw) * dy, pos[2] + SEG[f][j] * dz];
      lm[base + 1 + j] = pos;
    }
  }
  return lm;
}

// Deterministic PRNG so test runs are repeatable.
export function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function gauss(r) {
  return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
}

function randomRotation(r) {
  // uniform random rotation matrix via random unit quaternion
  const u1 = r(), u2 = r(), u3 = r();
  const q = [Math.sqrt(1 - u1) * Math.sin(2 * Math.PI * u2), Math.sqrt(1 - u1) * Math.cos(2 * Math.PI * u2),
             Math.sqrt(u1) * Math.sin(2 * Math.PI * u3), Math.sqrt(u1) * Math.cos(2 * Math.PI * u3)];
  const [x, y, z, w] = q;
  return [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
          [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
          [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]];
}

// Rotate, scale (different hand sizes) and add per-landmark Gaussian noise (cm), return {x,y,z} objects.
export function pose(lm, r, { noise = 0.35, scale = 1, rotate = true } = {}) {
  const R = rotate ? randomRotation(r) : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  return lm.map((p) => {
    const q = [0, 1, 2].map((i) => R[i][0] * p[0] + R[i][1] * p[1] + R[i][2] * p[2]);
    return { x: q[0] * scale + gauss(r) * noise, y: q[1] * scale + gauss(r) * noise, z: q[2] * scale + gauss(r) * noise };
  });
}
