// describe.js — turns the captured skeleton into plain words for every count.
// Left/Right are the DANCER'S own left/right = the side YOU use when copying.
import { LM, poseAt } from './pose.js';

function pt(p, k, aspect) { return { x: p[k * 4] * aspect, y: p[k * 4 + 1], z: p[k * 4 + 2], v: p[k * 4 + 3] }; }
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function angle(a, b, c) { // angle at b in degrees
  const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
  const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) || 1;
  return (Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / d))) * 180) / Math.PI;
}

// Snapshot of body shape at one moment.
export function features(p, aspect) {
  if (!p) return null;
  const g = (k) => pt(p, k, aspect);
  const lSh = g(LM.lSh), rSh = g(LM.rSh), lHip = g(LM.lHip), rHip = g(LM.rHip);
  const sh = mid(lSh, rSh), hip = mid(lHip, rHip);
  const torso = dist(sh, hip) || 0.2;
  const nose = g(LM.nose);
  const f = { torso, sh, hip, nose };
  // facing: dancer facing camera -> their left shoulder is on image RIGHT (x larger)
  const shW = (lSh.x - rSh.x) / torso;
  f.facing = shW > 0.35 ? 'front' : shW < -0.35 ? 'back' : 'side';
  f.sideDir = lSh.z < rSh.z ? 'R' : 'L'; // when side-on, which way they point (rough)
  for (const s of ['l', 'r']) {
    const S = g(LM[s + 'Sh']), E = g(LM[s + 'El']), W = g(LM[s + 'Wr']);
    const H = g(LM[s + 'Hip']), K = g(LM[s + 'Kn']), A = g(LM[s + 'An']);
    let arm;
    if (W.y < nose.y - 0.15 * torso) arm = 'up';
    else if (W.y < S.y - 0.1 * torso) arm = 'raised';
    else if (Math.abs(W.y - S.y) < 0.35 * torso && Math.abs(W.x - S.x) > 0.75 * torso) arm = 'out';
    else if (W.y < sh.y + 0.6 * torso && Math.abs(W.x - sh.x) < 0.35 * torso) arm = 'chest';
    else arm = 'down';
    f[s + 'Arm'] = arm;
    f[s + 'Elbow'] = angle(S, E, W);
    f[s + 'Knee'] = angle(H, K, A);
    f[s + 'Ank'] = A;
    f[s + 'Wr'] = W;
  }
  f.kneesBent = (f.lKnee + f.rKnee) / 2 < 150;
  f.deepBend = (f.lKnee + f.rKnee) / 2 < 120;
  const ankDy = (f.lAnk.y - f.rAnk.y) / torso; // >0: left foot lower -> right foot lifted
  f.liftedFoot = ankDy > 0.25 ? 'r' : ankDy < -0.25 ? 'l' : null;
  f.lean = (sh.x - hip.x) / torso; // + = toward image right
  const ankMid = mid(f.lAnk, f.rAnk);
  f.hipShift = (hip.x - ankMid.x) / torso;
  return f;
}

// image-right is dancer's LEFT when they face the camera (and their right when facing away)
function sideWord(dxImage, f) {
  const towardImageRight = dxImage > 0;
  const dancerLeft = f.facing === 'back' ? !towardImageRight : towardImageRight;
  return dancerLeft ? 'left' : 'right';
}

const ARM_WORDS = { up: 'up high', raised: 'raised', out: 'out to the side', chest: 'in front of chest', down: 'down' };

// Words for one count, comparing to the previous count.
export function describeCount(f, prev, energy) {
  if (!f) return { text: 'No dancer found', tags: [] };
  const parts = [];
  const later = []; // lower-priority cues (bounces) go last
  const T = f.torso;
  // travel / steps
  if (prev) {
    const dHipX = (f.hip.x - prev.hip.x) / T;
    const dHipY = (f.hip.y - prev.hip.y) / T;
    const lStep = (f.lAnk.x - prev.lAnk.x) / T, rStep = (f.rAnk.x - prev.rAnk.x) / T;
    const bothUp = (prev.lAnk.y - f.lAnk.y) / T > 0.2 && (prev.rAnk.y - f.rAnk.y) / T > 0.2;
    if (bothUp) parts.push('jump');
    else if (Math.abs(dHipX) > 0.35) parts.push(`travel ${sideWord(dHipX, f)}`);
    else if (Math.abs(lStep) > 0.3 && Math.abs(lStep) > Math.abs(rStep)) parts.push(`step left foot ${Math.abs(lStep) > 0.6 ? 'wide ' : ''}${sideWord(lStep, f) === 'left' ? 'out' : 'in'}`);
    else if (Math.abs(rStep) > 0.3) parts.push(`step right foot ${Math.abs(rStep) > 0.6 ? 'wide ' : ''}${sideWord(rStep, f) === 'right' ? 'out' : 'in'}`);
    if (!bothUp && dHipY > 0.15) later.push('drop down');
    else if (!bothUp && dHipY < -0.15) later.push('rise up');
    if (prev.facing !== f.facing) parts.push(f.facing === 'front' ? 'turn to face front' : f.facing === 'back' ? 'turn your back' : 'turn to the side');
  }
  // arms (only mention what changed, or everything on the first count)
  const armTxt = [];
  for (const s of ['l', 'r']) {
    const name = s === 'l' ? 'left arm' : 'right arm';
    const changed = !prev || prev[s + 'Arm'] !== f[s + 'Arm'];
    if (changed) armTxt.push(`${name} ${ARM_WORDS[f[s + 'Arm']]}`);
  }
  if (armTxt.length === 2 && f.lArm === f.rArm) parts.push(`both arms ${ARM_WORDS[f.lArm]}`);
  else parts.push(...armTxt);
  // legs
  if (f.liftedFoot && (!prev || prev.liftedFoot !== f.liftedFoot)) parts.push(`lift ${f.liftedFoot === 'l' ? 'left' : 'right'} knee/foot`);
  if (f.deepBend && (!prev || !prev.deepBend)) parts.push('deep knee bend');
  else if (f.kneesBent && prev && !prev.kneesBent) parts.push('bend knees');
  // torso
  if (Math.abs(f.lean) > 0.25 && (!prev || Math.abs(prev.lean) <= 0.25)) parts.push(`lean ${sideWord(f.lean, f)}`);
  if (Math.abs(f.hipShift) > 0.25 && (!prev || Math.abs(prev.hipShift) <= 0.25)) parts.push(`hip to the ${sideWord(f.hipShift, f)}`);
  parts.push(...later);
  const tags = [];
  if (energy > 1.6) tags.push('HIT');
  if (!parts.length) parts.push(energy < 0.5 ? 'hold' : 'groove / bounce');
  return { text: parts.slice(0, 3).join(' · '), tags };
}

// Build the full breakdown: one entry per beat.
export function buildBreakdown(cap, beats, downbeat) {
  if (!beats.length) return [];
  const aspect = cap ? cap.aspect : 1;
  // movement energy between beats (speed of hands & feet), normalised
  const energies = beats.map((t, i) => {
    if (!cap) return 0;
    const t0 = i > 0 ? beats[i - 1] : Math.max(0, t - 0.4);
    let e = 0, c = 0;
    const step = (t - t0) / 6;
    for (let k = 1; k <= 6; k++) {
      const a = poseAt(cap, t0 + step * (k - 1)), b = poseAt(cap, t0 + step * k);
      if (!a || !b) continue;
      for (const j of [LM.lWr, LM.rWr, LM.lAn, LM.rAn, LM.nose]) {
        e += Math.hypot((b[j * 4] - a[j * 4]) * aspect, b[j * 4 + 1] - a[j * 4 + 1]);
      }
      c++;
    }
    return c ? e / c : 0;
  });
  const sorted = [...energies].sort((a, b) => a - b);
  const medE = sorted[sorted.length >> 1] || 1;
  let prev = null;
  return beats.map((t, i) => {
    const p = cap ? poseAt(cap, t) : null;
    const f = p ? features(p, aspect) : null;
    const energy = energies[i] / medE;
    const d = describeCount(f, prev, energy);
    if (f) prev = f;
    const count = ((((i - downbeat) % 8) + 8) % 8) + 1;
    return { i, t, count, pose: p, energy, ...d };
  });
}
