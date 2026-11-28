// Recipe · frosted-glass · compare · zoology: Contrast two rhythmic rows over a common window, then isolate their ratio.
// Use when: Two measured rhythms invite a direct contrast.
// Avoid when: The narration follows only one changing quantity.
// Keep: Shared frame first, staggered beat marks, recede both rows, and reveal the ratio on a fresh pane.
// Change: everything in params; the zoology content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/compare-heartbeats.mjs --visual-style frosted-glass --out /tmp/compare-heartbeats.mp4
export const meta = { id: 'frosted-glass-compare-heartbeats', durationSec: 10, width: 1920, height: 1080, fps: 30 };
export const params = { animals: ['CHUỘT', 'VOI'], rates: [600, 30], unit: 'NHỊP / PHÚT', windowLabel: '1 GIÂY', ratioLabel: 'TỈ LỆ' };
const smooth = (v) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };
export function draw(ctx, t, api) {
  const p = api.params, c = api.theme.colors;
  const enter = smooth(t / 0.8), resolve = smooth((t - 6.7) / 0.8), result = smooth((t - 7.6) / 0.8);
  const fast = p.rates[0] >= p.rates[1] ? 0 : 1, slow = 1 - fast;
  api.backdrop();
  const y = 190 + 35 * (1 - enter);
  ctx.save(); ctx.globalAlpha = enter * (1 - resolve);
  api.recede(resolve * 0.12, () => {
    api.pane(360, y, 1200, 700);
    api.tracked(p.windowLabel, 1490, y + 65, { size: 38, track: 4, align: 'right', color: c.ink, progress: enter });
    p.animals.forEach((animal, i) => {
      const rowY = y + 245 + i * 220, reveal = smooth((t - 1 - i * 0.3) / 0.8);
      const n = Math.max(1, Math.ceil(p.rates[i] / 60));
      api.tracked(animal, 430, rowY - 75, { size: 38, track: 4, color: c.ink, progress: enter });
      api.tracked(`${p.rates[i]} ${p.unit}`, 1490, rowY - 75, { role: 'data', size: 48, align: 'right', color: c.ink });
      for (let j = 0; j < n; j++) {
        const show = smooth((reveal * (n + 1) - j) / 1.2);
        if (show <= 0) continue;
        const x = 345 + (j + 0.5) * 1230 / n, height = 80 * show;
        api.glassBlock(x - 14, rowY - height / 2, 28, height, { tone: i === fast ? 'accent' : undefined });
      }
    });
  }, { x: 960, y: 540 });
  ctx.restore();
  if (result > 0) {
    const py = 320 + 35 * (1 - result), ratio = p.rates[fast] / p.rates[slow];
    api.pane(420, py, 1080, 440, { alpha: result });
    ctx.save(); ctx.globalAlpha = result;
    api.tracked(p.ratioLabel, 960, py + 105, { size: 36, track: 4, align: 'center', color: c.ink, progress: result });
    api.tracked(`×${Number.isInteger(ratio) ? ratio : ratio.toFixed(1).replace('.', ',')}`, 960, py + 280, { role: 'headline', size: 130, align: 'center', color: c.ink });
    ctx.restore();
  }
  api.finish(t);
}
