// Recipe · frosted-glass · title · geology: A section counter introduces a centred strata hero before its headline resolves.
// Use when: A new section needs a quiet visual opening.
// Avoid when: The narration needs a comparison or an immediate hand-off.
// Keep: Centre the pane, reveal the counter and layered object, then resolve with the headline and recede.
// Change: everything in params; the geology content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/section-title.mjs --visual-style frosted-glass --out /tmp/section-title.mp4
export const meta = { id: 'frosted-glass-section-title', durationSec: 10, width: 1920, height: 1080, fps: 30 };
export const params = { counter: 'PHẦN 02', headline: 'Tầng đá', layers: 4 };

const smooth = (v) => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };

export function draw(ctx, t, api) {
  const p = api.params, { colors: c, tokens: k } = api.theme;
  api.backdrop();
  const enter = smooth(t / 0.7), leave = smooth((t - 9.2) / 0.7), rise = 35 * (1 - enter);
  ctx.save(); ctx.globalAlpha = enter * (1 - leave);
  api.recede(leave, () => {
    api.pane(350, 220 + rise, 1220, 650);
    ctx.save(); ctx.globalAlpha *= 0.75;
    api.tracked(p.counter, 960, 178 + rise, { size: 36 / (1 - 0.38 * leave), track: 5, align: 'center', color: c.ink, progress: smooth((t - 0.2) / 0.7) }); ctx.restore();
    const count = Math.max(1, Math.floor(p.layers)), x = 430, w = 1060, top = 300 + rise, total = 275;
    const weights = Array.from({ length: count }, (_, i) => 1 + 0.25 * Math.sin(i * 1.8));
    const sum = weights.reduce((a, b) => a + b, 0);
    let offset = 0;
    for (let i = 0; i < count; i++) {
      ctx.save(); ctx.globalAlpha *= smooth((t - 0.8 - i * 0.15) / 0.65);
      const h = total * weights[i] / sum, y = top + offset; offset += h;
      ctx.beginPath(); ctx.moveTo(x, y + h * 0.2); ctx.bezierCurveTo(x + w * 0.3, y - h * 0.12, x + w * 0.65, y + h * 0.35, x + w, y + h * 0.08);
      ctx.lineTo(x + w, y + h * 1.08); ctx.bezierCurveTo(x + w * 0.65, y + h * 1.35, x + w * 0.3, y + h * 0.88, x, y + h * 1.2); ctx.closePath();
      ctx.save(); ctx.globalAlpha *= 0.3; ctx.fillStyle = c.structure; ctx.fill(); ctx.restore();
      if (i === Math.floor(count / 2)) { ctx.save(); ctx.globalAlpha *= 0.5 * smooth((t - 5.3) / 0.7); ctx.fillStyle = c.accent; ctx.fill(); ctx.restore(); }
      ctx.strokeStyle = c.ink; ctx.globalAlpha *= 0.7; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
    }
    api.light(960, 415 + rise, 330, { color: k.light, alpha: 0.12 });
    ctx.font = api.theme.font('headline', { size: 112 });
    const size = Math.min(112, 112 * 930 / Math.max(1, ctx.measureText(p.headline).width));
    api.tracked(p.headline, 960, 745 + rise, { role: 'headline', size: size / (1 - 0.38 * leave), track: 0, align: 'center', color: c.ink, progress: smooth((t - 2.3) / 0.7) });
  }, { x: 960, y: 540 });
  ctx.restore(); api.finish(t);
}
