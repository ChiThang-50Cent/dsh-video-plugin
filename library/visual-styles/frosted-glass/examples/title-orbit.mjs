// Recipe · frosted-glass · title · astronomy: An offset planet and orbit establish the image before a headline appears alongside it.
// Use when: An episode opens with one visual idea and a concise title.
// Avoid when: A numbered section card or a multi-object comparison is needed.
// Keep: Place the pane on a thirds line, reveal the orbit and planet, then the headline; recede at the end.
// Change: everything in params; the astronomy content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/title-orbit.mjs --visual-style frosted-glass --out /tmp/title-orbit.mp4
export const meta = { id: 'frosted-glass-title-orbit', durationSec: 10, width: 1920, height: 1080, fps: 30 };
export const params = { counter: 'THIÊN VĂN', headline: 'Quỹ đạo', satelliteCount: 2 };

const smooth = (v) => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };

export function draw(ctx, t, api) {
  const p = api.params, { colors: c, tokens: k } = api.theme;
  api.backdrop();
  const enter = smooth(t / 0.7), leave = smooth((t - 9.2) / 0.7), rise = 35 * (1 - enter);
  ctx.save(); ctx.globalAlpha = enter * (1 - leave);
  api.recede(leave, () => {
    api.pane(145, 200 + rise, 1060, 680);
    const cx = 675, cy = 540 + rise;
    ctx.save(); ctx.globalAlpha *= smooth((t - 0.7) / 0.7); ctx.strokeStyle = c.ink; ctx.globalAlpha *= 0.65; ctx.lineWidth = 3;
    ctx.translate(cx, 0); ctx.scale(1.4, 1); ctx.translate(-cx, 0);
    ctx.beginPath(); ctx.ellipse(cx, cy, 395, 180, -0.3, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    ctx.save(); ctx.globalAlpha *= smooth((t - 1.3) / 0.7);
    api.light(cx - 65, cy - 90, 300, { color: k.light, alpha: 0.25 });
    const g = ctx.createRadialGradient(cx - 85, cy - 105, 10, cx + 30, cy + 25, 230);
    g.addColorStop(0, c.ink); g.addColorStop(0.38, c.structure); g.addColorStop(1, c.background);
    ctx.save(); ctx.globalAlpha *= 0.65; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 165, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    api.bloom(() => { ctx.beginPath(); ctx.arc(cx, cy, 165, Math.PI * 1.05, Math.PI * 1.72); ctx.strokeStyle = c.ink; ctx.lineWidth = 3; ctx.stroke(); }, { blur: 15, strength: 0.35 });
    ctx.restore();
    const count = Math.max(1, Math.floor(p.satelliteCount));
    for (let i = 0; i < count; i++) {
      const a = -0.5 + i * Math.PI * 2 / count + 0.25 * smooth((t - 4) / 0.8);
      const x = cx + 1.4 * (395 * Math.cos(a) * Math.cos(-0.3) - 180 * Math.sin(a) * Math.sin(-0.3));
      const y = cy + 395 * Math.cos(a) * Math.sin(-0.3) + 180 * Math.sin(a) * Math.cos(-0.3);
      ctx.save(); ctx.globalAlpha *= smooth((t - 2.1 - i * 0.15) / 0.6); ctx.fillStyle = c.ink; ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
  }, { x: 675, y: 540 });
  ctx.restore();
  ctx.save(); ctx.globalAlpha = smooth((t - 2.8) / 0.7) * (1 - leave);
  api.tracked(p.counter, 1220, 435, { size: 36, track: 6, color: c.ink, progress: smooth((t - 2.5) / 0.7) });
  ctx.font = api.theme.font('headline', { size: 110 });
  const size = Math.min(110, 110 * 640 / Math.max(1, ctx.measureText(p.headline).width));
  api.tracked(p.headline, 1220, 560, { role: 'headline', size, track: 0, color: c.ink, progress: smooth((t - 2.8) / 0.7) });
  ctx.restore(); api.finish(t);
}
