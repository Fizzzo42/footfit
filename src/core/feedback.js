// Fine-tuning loop: per-zone feedback after a test print -> last adjustments (accumulated per profile revision).
export const FEEDBACK_ZONES = {
  toe: { tight: { toeRoom: +3, toeBoxExtra: +1.5, toeEase: +0.5 }, loose: { toeRoom: -3, toeBoxExtra: -1 } },
  toeHeight: { tight: { toeBoxExtra: +2 }, loose: { toeBoxExtra: -1.5 } },
  ball: { tight: { ballEasePct: +1.5 }, loose: { ballEasePct: -1.5 } },
  instep: { tight: { instepEasePct: +2 }, loose: { instepEasePct: -1.5 } },
  arch: { tight: { archSupport: -0.15 }, loose: { archSupport: +0.12 } }, // tight = arch support too high
  heel: { tight: { heelEase: +0.6 }, loose: { heelEase: -0.6 } },         // loose = heel slip
};
// feedback: { zone: 'tight'|'loose'|'ok', ... }, strength 0.5..2 (a little / a lot)
export function applyFeedback(adjust = {}, feedback = {}, strength = 1) {
  const out = { ...adjust };
  for (const [zone, v] of Object.entries(feedback)) {
    const d = FEEDBACK_ZONES[zone] && FEEDBACK_ZONES[zone][v]; if (!d) continue;
    for (const [k, delta] of Object.entries(d)) out[k] = +((out[k] || 0) + delta * strength).toFixed(3);
  }
  // keep within sane limits
  const lim = { toeRoom: [-6, 10], toeBoxExtra: [-2.5, 6], toeEase: [-1.5, 3], ballEasePct: [-4, 6], instepEasePct: [-3, 7], archSupport: [-0.8, 0.3], heelEase: [-1.5, 2.5] };
  for (const [k, [a, b]] of Object.entries(lim)) if (k in out) out[k] = Math.min(b, Math.max(a, out[k]));
  return out;
}
