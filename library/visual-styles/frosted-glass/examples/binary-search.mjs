// Recipe · frosted-glass · process · computing: Split the active range, recede the discarded half, and resolve on a fresh pane.
// Use when: A repeated narrowing process leads to a compact result.
// Avoid when: The narration compares two simultaneous alternatives.
// Keep: Stable pane, luminous split, discarded depth, retained expansion, then a solitary result.
// Change: everything in params; the computing content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/binary-search.mjs --visual-style frosted-glass --out /tmp/binary-search.mp4
export const meta = { id: 'frosted-glass-binary-search', durationSec: 9.5, width: 1920, height: 1080, fps: 30 };
export const params = { total: 1000000, target: 618034, questions: 20, questionLabel: 'CÂU HỎI', intro: 'Hai mươi câu hỏi', result: '2^{20} \\ge 1\\,000\\,000', resultLabel: 'MỖI LẦN GIỮ MỘT NỬA' };

const clamp = (v) => Math.max(0, Math.min(1, v));
const smooth = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };
const inOut = (v) => { const t = clamp(v); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const mix = (a, b, f) => a + (b - a) * f;
const num = (v) => Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');

function interval(q, N, target) {
  let lo = 1, hi = N + 1;
  for (let i = 0; i < q && hi - lo > 1; i++) { const mid = Math.floor((lo + hi) / 2); if (target < mid) hi = mid; else lo = mid; }
  return [lo, hi];
}

export function draw(ctx, t, api) {
  const p = api.params;
  const { width: W, height: H } = meta, { colors: c, tokens: k, motion: m } = api.theme;
  api.backdrop();

  const q = t < 2.2 ? 0 : t < 6.2 ? (t - 2.2) / 0.8 : Math.min(p.questions, 5 + (t - 6.2) * p.questions * 0.8);
  const qi = Math.min(p.questions - 1, Math.floor(q)), f = q >= p.questions ? 1 : q - qi;
  const outro = smooth((t - 7.2) / 0.6), intro = inOut((t - 1.9) / 0.6);
  const range = (n) => interval(n, p.total, p.target);
  const [lo0, hi0] = range(qi), [lo1] = range(qi + 1);
  const keptLeft = lo1 === lo0;
  const PW = 1080, PH = 520, PY = 300, half = PW / 2;

  // Past discarded panes linger far back: smaller, blurred, dimmer with depth.
  for (let j = Math.min(6, qi); j >= 1; j--) {
    const side = range(qi - j + 1)[0] === range(qi - j)[0] ? 1 : -1;
    const d = j + smooth((f - 0.4) / 0.6), s = m.recedeScale * Math.pow(0.86, d);
    const cx = W / 2 + side * (520 + 90 * d), cy = PY + PH / 2 - 60 - 22 * d;
    api.pane(cx - (half * s) / 2, cy - (PH * s) / 2, half * s, PH * s, { blur: m.recedeBlur + 3 * d, alpha: 0.75 * Math.pow(0.7, d) * (1 - outro) });
  }

  const live = q > 0 && q < p.questions;
  const split = live ? smooth(f / 0.3) : 0;        // a seam of light opens at the midpoint
  const away = live ? inOut((f - 0.25) / 0.5) : 0; // the discarded half recedes
  const grow = live ? inOut((f - 0.45) / 0.55) : 0; // the kept half becomes the new pane
  const gap = 36 * split * (1 - grow);

  ctx.save(); ctx.globalAlpha = intro * (1 - outro);
  if (live) {
    const dx = (keptLeft ? 1 : -1) * mix(half / 2 + gap / 2, 520, away);
    const cx = W / 2 + dx, cy = PY + PH / 2 - 60 * away;
    api.recede(away, () => api.pane(cx - half / 2, cy - PH / 2, half, PH), { x: cx, y: cy });
  }
  const kw = live ? mix(half, PW, grow) : PW;
  const kcx = live ? mix(W / 2 + (keptLeft ? -1 : 1) * (half / 2 + gap / 2), W / 2, grow) : W / 2;
  api.pane(kcx - kw / 2, PY, kw, PH);
  const shown = live && grow > 0.5 ? range(qi + 1) : [lo0, hi0];
  ctx.save();
  ctx.globalAlpha *= live ? 1 - Math.sin(Math.PI * grow) * 0.8 : 1;
  api.tracked(num(shown[1] - shown[0]), kcx, PY + PH / 2 + 30, { role: 'headline', size: Math.min(132, kw / 7), align: 'center' });
  api.tracked(`${num(shown[0])}  —  ${num(shown[1] - 1)}`, kcx, PY + PH - 54, { size: 36, track: 1, align: 'center', color: c.ink });
  ctx.restore();
  if (live && split > 0) {
    const a = split * (1 - grow);
    api.bloom(() => { ctx.fillStyle = `rgba(${k.light},${a})`; ctx.fillRect(W / 2 - 1, PY - 40, 2, PH + 80); }, { blur: 14, strength: 1.2 });
  }
  ctx.restore();

  const capA = smooth((t - 2) / 0.6) * (1 - outro);
  if (capA > 0) {
    ctx.save(); ctx.globalAlpha = capA;
    api.tracked(`${p.questionLabel} ${String(Math.min(p.questions, Math.round(q))).padStart(2, '0')} / ${p.questions}`, W / 2, PY - 70, { size: 36, track: 4, align: 'center', color: c.ink });
    ctx.restore();
  }

  const ta = smooth((t - 0.2) / 0.8) * (1 - smooth((t - 1.3) / 0.5));
  if (ta > 0) {
    ctx.save(); ctx.globalAlpha = ta;
    api.tracked(p.intro, W / 2, H / 2 + 40, { role: 'headline', size: 100, track: 1, align: 'center', progress: smooth(t / 1.1) });
    ctx.restore();
  }

  const resolve = smooth((t - 7.8) / 0.6);
  if (resolve > 0) {
    const size = 104, tex = p.result;
    ctx.save(); ctx.globalAlpha = 0; const box = api.formula(tex, 0, 0, { size }); ctx.restore();
    const rise = 40 * (1 - resolve);
    api.pane((W - 1180) / 2, 330 + rise, 1180, 420, { alpha: resolve });
    ctx.save(); ctx.globalAlpha = resolve;
    api.bloom(() => api.formula(tex, (W - box.width) / 2, 440 + rise, { size, color: c.ink }), { blur: 18, strength: 0.4 });
    api.tracked(p.resultLabel, W / 2, 660 + rise, { size: 36, track: 3, align: 'center', color: c.ink, progress: smooth((t - 7.8) / 1) });
    ctx.restore();
  }

  api.finish(t);
}
