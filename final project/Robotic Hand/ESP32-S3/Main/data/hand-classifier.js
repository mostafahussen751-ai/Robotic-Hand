// Finger open/closed classifier for MediaPipe hand landmarks (21 points).
//
// Why this exists: the previous rule used hard angle thresholds on two joints
// plus a 5-frame majority vote. That is brittle (a slightly curled open finger
// flips to CLOSED) and slow (about half a second of lag). This module instead:
//   1. turns each finger into a continuous 0..1 "extension" score built from
//      scale-free, rotation-free 3D geometry,
//   2. smooths the score over time, and
//   3. switches state with two thresholds (hysteresis) so it does not flicker.
//
// Pure functions only (no DOM) so it can be unit-tested in Node.

export const FINGER_NAMES = ["thumb", "index", "middle", "ring", "pinky"];

// [MCP, PIP, DIP, TIP] landmark ids of the four long fingers.
const CHAINS = [
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
];

// Tunable thresholds. Each ramp maps a raw measurement to 0 (closed) .. 1 (open).
export const TUNING = {
  // Long fingers
  straightLo: 0.45, // |MCP-TIP| / sum(segments): fist is ~0.4, straight is ~1.0
  straightHi: 0.95,
  alignLo: 0.0,     // cos(angle between palm axis and MCP->TIP)
  alignHi: 0.90,
  // Thumb
  thumbAwayLo: 0.90, // |TIP-pinkyMCP| / |IP-pinkyMCP|: <1 means folded across the palm
  thumbAwayHi: 1.10,
  thumbSpreadLo: 0.25, // |TIP-indexMCP| / palm length
  thumbSpreadHi: 0.65,
  // State machine
  openAt: 0.62,
  closeAt: 0.38,
  smoothingMs: 90,
};

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
}

function dot3(u, v) {
  return u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
}

function sub3(a, b) {
  return [a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0)];
}

function ramp(v, lo, hi) {
  return Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
}

// MediaPipe's image-space landmarks are normalised per axis, so a 4:3 frame
// distorts distances. Rescale to a common pixel unit before measuring.
// (worldLandmarks are already metric and do not need this.)
export function toMetric(landmarks, width, height) {
  return landmarks.map((p) => ({ x: p.x * width, y: p.y * height, z: (p.z || 0) * width }));
}

// Extension score (0 = fully closed, 1 = fully open) for each of the 5 fingers.
export function computeScores(lm, tuning = TUNING) {
  const t = tuning;
  const palmLen = Math.max(dist(lm[0], lm[9]), 1e-6); // wrist -> middle MCP
  const scores = [0, 0, 0, 0, 0];

  CHAINS.forEach(([mcp, pip, dip, tip], i) => {
    const segments = dist(lm[mcp], lm[pip]) + dist(lm[pip], lm[dip]) + dist(lm[dip], lm[tip]);
    // How straight is the finger itself? Catches PIP/DIP curl.
    const straight = dist(lm[mcp], lm[tip]) / Math.max(segments, 1e-6);
    // Is the whole finger pointing away from the wrist? Catches MCP curl,
    // which "straightness" alone cannot see.
    const palmAxis = sub3(lm[mcp], lm[0]);
    const fingerAxis = sub3(lm[tip], lm[mcp]);
    const na = Math.hypot(...palmAxis);
    const nf = Math.hypot(...fingerAxis);
    const align = na && nf ? dot3(palmAxis, fingerAxis) / (na * nf) : 0;

    const s = ramp(straight, t.straightLo, t.straightHi);
    const a = ramp(align, t.alignLo, t.alignHi);
    scores[i + 1] = Math.sqrt(s * a); // either cue failing pulls the score down
  });

  // Thumb moves in a different plane, so it gets its own two cues:
  //  - is the tip farther from the pinky base than the IP joint? (folded thumbs
  //    cross the palm toward the pinky, so the tip ends up nearer)
  //  - how far is the tip from the index base, relative to palm length?
  const away = dist(lm[4], lm[17]) / Math.max(dist(lm[3], lm[17]), 1e-6);
  const spread = dist(lm[4], lm[5]) / palmLen;
  scores[0] =
    0.8 * ramp(away, t.thumbAwayLo, t.thumbAwayHi) +
    0.2 * ramp(spread, t.thumbSpreadLo, t.thumbSpreadHi);

  return scores;
}

// Time-smoothed, hysteresis-based open/closed state per finger.
export class FingerStateTracker {
  constructor(tuning = TUNING) {
    this.t = tuning;
    this.reset();
  }

  reset() {
    this.smooth = null;
    this.states = [0, 0, 0, 0, 0];
    this.lastTime = 0;
  }

  // scores: array of 5 values in 0..1, nowMs: monotonic timestamp.
  update(scores, nowMs) {
    if (!this.smooth) {
      this.smooth = scores.slice();
      // Start with the configured opening threshold too; otherwise the first
      // frame could report OPEN below openAt and make the visible tuning lie.
      this.states = scores.map((s) => (s >= this.t.openAt ? 1 : 0));
    } else {
      const dt = Math.max(0, nowMs - this.lastTime);
      const alpha = 1 - Math.exp(-dt / this.t.smoothingMs);
      this.smooth = this.smooth.map((v, i) => v + alpha * (scores[i] - v));
      this.states = this.states.map((state, i) => {
        const v = this.smooth[i];
        if (state === 0 && v >= this.t.openAt) return 1;
        if (state === 1 && v <= this.t.closeAt) return 0;
        return state;
      });
    }
    this.lastTime = nowMs;
    return { states: this.states.slice(), scores: this.smooth.slice() };
  }
}
