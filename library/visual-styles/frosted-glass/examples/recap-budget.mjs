// Recipe · frosted-glass · recap · personal-finance: Separate values gather into one highlighted summary diagram.
// Use when: Several earlier ideas combine into one compact synthesis.
// Avoid when: The relationship itself is a complex network.
// Keep: Stagger the returning marks, recede the source pane, and resolve on a split bar.
// Change: everything in params; the personal-finance content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/recap-budget.mjs --visual-style frosted-glass --out /tmp/recap-budget.mp4
export const meta = { id: 'frosted-glass-recap-budget', durationSec: 12, width: 1920, height: 1080, fps: 30 };
export const params = { labels: ['THU NHẬP', 'CHI TIÊU', 'TIẾT KIỆM'], values: [10, 7, 3], summary: 'PHẦN TIẾT KIỆM', savingIndex: 2, total: 10, unit: 'TRIỆU' };
const ease = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
export function draw(ctx, t, api) {
  const p = api.params, c = api.theme.colors, n = p.labels.length, enter = ease(t / 0.7), resolve = ease((t - 5.5) / 0.7);
  api.backdrop();
  ctx.save(); ctx.globalAlpha = enter * (1 - resolve);
  api.recede(resolve, () => {
    api.pane(340, 175 + 35 * (1 - enter), 1240, 730);
    const max = Math.max(1, ...p.values.map(Number)), gap = 1200 / Math.max(n, 1);
    p.labels.forEach((label, i) => {
      const x = 360 + gap * (i + 0.5), show = ease((t - 0.8 - i * 0.45) / 0.7), h = 350 * Math.max(0, Number(p.values[i]) || 0) / max;
      ctx.save(); ctx.globalAlpha *= show;
      api.glassBlock(x - Math.min(130, gap * 0.325), 650 - h, Math.min(260, gap * 0.65), h, { tone: i === p.savingIndex ? 'accent' : undefined });
      api.tracked(String(p.values[i]), x, 600 - h, { role: 'data', size: 59, track: 1, align: 'center', color: c.ink, progress: show });
      ctx.font = api.theme.font('label', { size: 59 });
      const labelWidth = [...String(label).normalize('NFC')].reduce((sum, char) => sum + ctx.measureText(char).width, 0);
      const labelSize = Math.min(59, 59 * (gap - 30) / Math.max(1, labelWidth));
      api.tracked(String(label), x, 715, { size: labelSize, track: 0, align: 'center', color: c.ink, progress: show }); ctx.restore();
    });
  }, { x: 960, y: 540 }); ctx.restore();
  if (resolve > 0) {
    const share = Math.max(0, Math.min(1, Number(p.values[p.savingIndex]) / Math.max(1, Number(p.total)))), show = ease((t - 6.3) / 0.7), highlight = ease((t - 8) / 0.7);
    ctx.save(); ctx.globalAlpha = resolve; api.pane(420, 220 + 35 * (1 - resolve), 1080, 640);
    api.tracked(String(p.summary), 960, 340, { size: 36, track: 5, align: 'center', color: c.ink, progress: resolve });
    ctx.save(); ctx.globalAlpha *= show; api.glassBlock(560, 475, 800 * (1 - share), 150); api.glassBlock(560 + 800 * (1 - share), 475, 800 * share, 150, { tone: 'accent' });
    ctx.save(); ctx.globalAlpha *= highlight; api.tracked(`${p.values[p.savingIndex]} / ${p.total} ${p.unit}`, 960, 725, { role: 'data', size: 56, track: 1, align: 'center', color: c.ink, progress: highlight }); ctx.restore(); ctx.restore(); ctx.restore();
  }
  api.finish(t);
}
