// Recipe · frosted-glass · pattern · botany: individual marks accumulate into a spiral before the turning rule resolves alone.
// Use when: a repeated local action reveals a global arrangement and its rule.
// Avoid when: the narration compares distinct groups rather than a growing pattern.
// Keep: pane first, staggered marks, recede the pattern, then reveal the rule on a fresh pane.
// Change: everything in params; the botany content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/pattern-phyllotaxis.mjs --visual-style frosted-glass --out /tmp/pattern-phyllotaxis.mp4
export const meta = { id: 'frosted-glass-pattern-phyllotaxis', durationSec: 12, width: 1920, height: 1080, fps: 30 };
export const params = { label: 'ĐĨA HẠT', count: 42, angle: 137.5, ruleLabel: 'GÓC XOAY', rule: '137{,}5^\\circ' };
const smooth = (v) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };
export function draw(ctx, t, api) {
  const p = api.params, { colors: c, tokens: k } = api.theme;
  api.backdrop();
  const enter = smooth(t / 0.7), resolve = smooth((t - 8.8) / 0.8), y = 185 + 35 * (1 - enter);
  ctx.save(); ctx.globalAlpha = enter * (1 - resolve * 0.25); ctx.translate(-350 * resolve, 0);
  api.recede(resolve, () => {
    api.pane(420, y, 1080, 710);
    api.tracked(p.label, 960, y + 65, { size: 42, track: 5, align: 'center', color: c.ink, progress: smooth((t - 0.3) / 0.7) });
    const n = Math.max(1, Math.floor(p.count));
    for (let i = 0; i < n; i++) {
      const a = smooth((t - 1.1 - i * 6.5 / n) / 0.6);
      if (!a) continue;
      const theta = i * p.angle * Math.PI / 180, r = 305 * Math.sqrt((i + 0.4) / n);
      const x = 960 + 1.75 * r * Math.cos(theta), cy = y + 410 + r * Math.sin(theta);
      ctx.save(); ctx.globalAlpha *= a;
      const radius = 13 + 7 * Math.sqrt((i + 0.4) / n);
      ctx.beginPath(); ctx.arc(x, cy, radius, 0, Math.PI * 2);
      const g = ctx.createLinearGradient(x - radius, cy - radius, x + radius, cy + radius);
      g.addColorStop(0, c.ink); g.addColorStop(1, c.structure);
      ctx.save(); ctx.globalAlpha *= 0.35; ctx.fillStyle = g; ctx.fill(); ctx.restore();
      ctx.strokeStyle = c.ink; ctx.lineWidth = 2; ctx.stroke();
      api.light(x, cy, radius * 2.5, { alpha: 0.18 }); ctx.restore();
    }
    const current = Math.min(n - 1, Math.max(1, Math.floor((t - 1.1) * n / 6.5)));
    if (t > 1.7 && resolve < 1) {
      const start = (current - 1) * p.angle * Math.PI / 180, end = current * p.angle * Math.PI / 180;
      ctx.save(); ctx.globalAlpha *= 0.75 * (1 - resolve); ctx.strokeStyle = `rgba(${k.light},0.9)`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(960, y + 410, 65, start, end); ctx.stroke(); ctx.restore();
    }
  }, { x: 960, y: 540 });
  ctx.restore();
  if (resolve > 0) {
    const ry = 330 + 35 * (1 - resolve);
    ctx.save(); ctx.globalAlpha = resolve; api.pane(700, ry, 800, 420);
    api.tracked(p.ruleLabel, 1100, ry + 92, { size: 36, track: 6, align: 'center', color: c.ink, progress: resolve });
    api.bloom(() => api.formula(p.rule, 1100, ry + 165, { size: 120, maxWidth: 650, align: 'center', color: c.ink }), { blur: 16, strength: 0.35 });
    ctx.restore();
  }
  api.finish(t);
}
