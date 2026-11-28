// Recipe · frosted-glass · build · architecture: assemble an arch in paired pieces, then light the completing keystone.
// Use when: a structure gains meaning as its parts join.
// Avoid when: the focus is comparison rather than construction.
// Keep: establish the pane, stagger the parts, then highlight the final piece.
// Change: everything in params; the architecture content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/build-arch.mjs --visual-style frosted-glass --out /tmp/build-arch.mp4
export const meta = { id: 'frosted-glass-build-arch', durationSec: 12, width: 1920, height: 1080, fps: 30 };
export const params = { title: 'VÒM ĐÁ', stones: 9 };
const smooth = (v) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };

export function draw(ctx, t, api) {
  const p = api.params, c = api.theme.colors;
  const enter = smooth(t / 0.7), count = Math.max(3, Math.floor(p.stones) | 1), middle = (count - 1) / 2;
  api.backdrop();
  ctx.save(); ctx.globalAlpha = enter;
  api.pane(360, 175 + 35 * (1 - enter), 1200, 730);
  api.tracked(p.title, 960, 265, { size: 40, track: 3, align: 'center', color: c.ink, progress: enter });
  const cx = 960, cy = 825, inner = 360, outer = 530, glow = smooth((t - 9.5) / 0.7);
  for (let i = 0; i < count; i++) {
    const rank = Math.min(i, count - 1 - i), key = i === middle;
    const a = smooth((t - (key ? 8.5 : 1.1 + rank * 0.45)) / 0.7);
    if (!a) continue;
    const start = Math.PI + i * Math.PI / count + 0.012, end = Math.PI + (i + 1) * Math.PI / count - 0.012;
    ctx.save(); ctx.globalAlpha *= a; ctx.translate(0, (1 - a) * -35);
    const paint = () => {
      ctx.beginPath(); ctx.arc(cx, cy, outer, start, end); ctx.arc(cx, cy, inner, end, start, true); ctx.closePath();
      const gradient = ctx.createLinearGradient(cx, cy - outer, cx, cy);
      gradient.addColorStop(0, c.ink); gradient.addColorStop(0.25, key ? c.accent : c.structure); gradient.addColorStop(1, c.structure);
      ctx.fillStyle = gradient; ctx.globalAlpha *= key ? 0.7 : 0.3; ctx.fill();
      ctx.globalAlpha = a * (key ? 0.8 : 0.55); ctx.strokeStyle = c.ink; ctx.lineWidth = 2; ctx.stroke();
      ctx.save(); ctx.clip(); ctx.globalAlpha = a * 0.12; ctx.strokeStyle = c.ink; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(cx, cy, outer - 9, start, end); ctx.stroke(); ctx.restore();
    };
    if (key || glow > 0) api.bloom(paint, { strength: key ? 0.4 : glow * 0.3, blur: 20 }); else paint();
    ctx.restore();
  }
  ctx.restore(); api.finish(t);
}
