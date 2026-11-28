// Recipe · frosted-glass · data · demography: Proportional parts assemble into a whole before one share lights up.
// Use when: A narration isolates one contribution within a whole.
// Avoid when: The relationship is continuous or the parts are not comparable shares.
// Keep: Establish the pane, stagger the segments, then highlight a single segment last.
// Change: everything in params; the demography content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/data-population.mjs --visual-style frosted-glass --out /tmp/data-population.mp4
export const meta = { id: 'frosted-glass-data-population', durationSec: 10, width: 1920, height: 1080, fps: 30 };
export const params = { title: 'CƠ CẤU DÂN SỐ', groups: [{ label: 'TRẺ EM', value: 25 }, { label: 'TRƯỞNG THÀNH', value: 50 }, { label: 'CAO TUỔI', value: 25 }], highlight: 1, unit: '%' };
const smooth = (v) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };
export function draw(ctx, t, api) {
  const p = api.params, c = api.theme.colors, enter = smooth(t / 0.7), focus = smooth((t - 6.2) / 0.7);
  const x = 360, y = 190 + 35 * (1 - enter), w = 1200, h = 700;
  api.backdrop();
  ctx.save(); ctx.globalAlpha = enter;
  api.pane(x, y, w, h);
  api.tracked(p.title, x + 70, y + 75, { size: 36, track: 3, color: c.ink, progress: enter });
  const total = p.groups.reduce((sum, g) => sum + g.value, 0), left = x + 65, width = w - 130, top = y + 265, height = 180;
  let cursor = left;
  p.groups.forEach((group, i) => {
    const part = width * group.value / total, reveal = smooth((t - 1.1 - i * 0.25) / 0.7);
    const gap = 5, bx = cursor + gap, bw = Math.max(0, part - 2 * gap);
    api.glassBlock(bx, top + height * (1 - reveal), bw, height * reveal);
    if (i === p.highlight && focus > 0) api.glassBlock(bx, top, bw, height, { tone: 'accent', alpha: focus });
    if (reveal > 0) {
      ctx.save(); ctx.globalAlpha *= reveal;
      api.tracked(`${group.value}${p.unit}`, cursor + part / 2, top - 25, { role: 'data', size: 56 + (i === p.highlight ? 8 * focus : 0), align: 'center', color: c.ink });
      ctx.restore();
    }
    cursor += part;
  });
  const rowY = y + 550;
  cursor = left;
  p.groups.forEach((group, i) => {
    const part = width * group.value / total, show = smooth((t - 2.2 - i * 0.2) / 0.7);
    ctx.save(); ctx.globalAlpha *= show;
    const text = group.label, size = 36, track = Math.max(0, Math.min(3, (part - text.length * size * 0.65) / Math.max(1, text.length - 1)));
    api.tracked(text, cursor + part / 2, rowY, { size, track, align: 'center', color: c.ink, progress: show });
    cursor += part;
    ctx.restore();
  });
  ctx.restore(); api.finish(t);
}
