// Recipe · frosted-glass · compare · computing: Alternate focus between two quantities, then leave the more efficient one alone.
// Use when: Two alternatives have comparable measured costs.
// Avoid when: A single object's internal process is the subject.
// Keep: Two panes arrive together, focus passes across, the old pane recedes, and the result takes centre.
// Change: everything in params; the computing content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/compare.mjs --visual-style frosted-glass --out /tmp/compare.mp4
export const meta = { id: 'frosted-glass-compare', durationSec: 10, width: 1920, height: 1080, fps: 30 };
export const params = { labels: ['TÌM TUẦN TỰ', 'TÌM NHỊ PHÂN'], values: [1000000, 20], unit: 'BƯỚC TỐI ĐA' };
const smooth = (v) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };
const mix = (a, b, f) => a + (b - a) * f;
const num = (v) => Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
export function draw(ctx, t, api) {
  const p = api.params, c = api.theme.colors;
  api.backdrop();
  const enter = smooth(t / 0.8), focus = smooth((t - 3.8) / 0.8), resolve = smooth((t - 7.2) / 0.8);
  const xs = [mix(520, 20, resolve), mix(1400, 960, resolve)];
  const levels = [mix(0.55 * focus, 2, resolve), 0.55 * (1 - focus) * (1 - resolve)];
  const drawPane = (i) => {
    const x = xs[i], y = 525 + 35 * (1 - enter), mark = smooth((t - (i ? 4.6 : 0.9)) / 0.7);
    ctx.save(); ctx.globalAlpha = enter * (i ? 1 : 1 - resolve);
    api.recede(levels[i] * 0.06, () => {
      const paneWidth = i ? mix(780, 1080, resolve) : 780;
      api.pane(x - paneWidth / 2, y - 230, paneWidth, 460);
      api.tracked(p.labels[i], x, y - 140, { size: 38, track: 3, align: 'center', color: c.ink, progress: enter });
      api.tracked(num(p.values[i] * mark), x, y + 15, { role: 'headline', size: 108, align: 'center' });
      const barWidth = 520 * Math.log1p(Math.max(0, p.values[i])) / Math.log1p(Math.max(1, ...p.values));
      api.glassBlock(x - 260, y + 70, barWidth * mark, 35, { tone: i === 1 ? 'accent' : undefined });
      api.tracked(p.unit, x, y + 175, { size: 38, track: 4, align: 'center', color: c.ink, progress: enter });
    }, { x, y });
    ctx.restore();
  };
  if (levels[0] >= levels[1]) { drawPane(0); drawPane(1); } else { drawPane(1); drawPane(0); }
  api.finish(t);
}
