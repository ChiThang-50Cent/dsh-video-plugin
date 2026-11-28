// Recipe · frosted-glass · data · calculus: A curve builds, a tangent travels, and its rule resolves on a fresh pane.
// Use when: A changing local rate leads to a general relationship.
// Avoid when: The narration compares discrete categories rather than a continuous change.
// Keep: Stable axes first, curve next, traveling tangent next, then recede the graph for the result.
// Change: everything in params; the calculus content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/graph.mjs --visual-style frosted-glass --out /tmp/graph.mp4
export const meta = { id: 'frosted-glass-graph', durationSec: 10, width: 1920, height: 1080, fps: 30 };
export const params = { title: 'ĐỒ THỊ HÀM SỐ', functionLabel: 'y = x²', slopeLabel: 'ĐỘ DỐC', resultLabel: 'ĐẠO HÀM', derivative: "f'(x) = 2x", coefficient: 1, xMin: -2, xMax: 2, yMin: -0.5, yMax: 4.5, xStep: 1, yStep: 1, startX: -1.45, endX: 1.45 };

const clamp = (v) => Math.max(0, Math.min(1, v));
const smooth = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

export function draw(ctx, t, api) {
  const p = api.params, { colors: c, tokens: k } = api.theme;
  api.backdrop();
  const enter = smooth(t / 0.7), resolve = smooth((t - 7.5) / 0.8);
  const gx = mix(340, 100, resolve), gy = 190 + 35 * (1 - enter), pw = 1240, ph = 700;
  const plot = { x: gx + 80, y: gy + 145, width: 1080, height: 450, xMin: p.xMin, xMax: p.xMax, yMin: p.yMin, yMax: p.yMax };
  const pointX = mix(p.startX, p.endX, smooth((t - 3.3) / 3.8));
  const pointY = p.coefficient * pointX * pointX, slope = 2 * p.coefficient * pointX;
  const pointAlpha = smooth((t - 2.8) / 0.6);
  ctx.save(); ctx.globalAlpha = enter;
  api.recede(resolve * 0.28, () => {
    const axes = api.axes({ ...plot, xStep: p.xStep, yStep: p.yStep, color: c.activeStructure, lineWidth: 3, fontSize: 56 });
    ctx.save(); ctx.strokeStyle = c.ink; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(plot.x, axes.mapY(0)); ctx.lineTo(plot.x + plot.width, axes.mapY(0));
    ctx.moveTo(axes.mapX(0), plot.y); ctx.lineTo(axes.mapX(0), plot.y + plot.height); ctx.stroke(); ctx.restore();
    api.tracked(p.title, gx + 75, gy + 76, { size: 36, track: 2, color: c.ink, progress: smooth((t - 0.3) / 0.7) });
    api.tracked(p.functionLabel, gx + pw - 75, gy + 76, { role: 'data', size: 56, track: 1, align: 'right', color: c.ink, progress: smooth((t - 0.5) / 0.7) });
    api.plot((x) => p.coefficient * x * x, { ...plot, progress: smooth((t - 1) / 1.7), color: c.ink, lineWidth: 4 });
    ctx.save(); ctx.globalAlpha *= pointAlpha;
    ctx.beginPath(); ctx.rect(plot.x, plot.y, plot.width, plot.height); ctx.clip();
    const px = axes.mapX(pointX), py = axes.mapY(pointY);
    ctx.strokeStyle = c.structure; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(axes.mapX(pointX - 0.6), axes.mapY(pointY - slope * 0.6)); ctx.lineTo(axes.mapX(pointX + 0.6), axes.mapY(pointY + slope * 0.6)); ctx.stroke();
    api.light(px, py, 62, { color: k.light, alpha: 0.3 });
    api.bloom(() => { ctx.fillStyle = `rgba(${k.light},1)`; ctx.beginPath(); ctx.arc(px, py, 7, 0, Math.PI * 2); ctx.fill(); }, { blur: 14, strength: 0.5 });
    ctx.restore();
    ctx.save(); ctx.globalAlpha *= pointAlpha;
    const value = Math.abs(slope) < 0.005 ? 0 : slope;
    api.tracked(`${p.slopeLabel}  ${value.toFixed(2).replace('.', ',')}`, gx + pw / 2, gy + ph - 48, { size: 41, track: 2, align: 'center', color: c.ink, progress: pointAlpha });
    ctx.restore();
  }, { x: gx + pw / 2, y: gy + ph / 2 });
  ctx.restore();
  if (resolve > 0) {
    const x = 1280, y = 365 + 35 * (1 - resolve), w = 460, h = 350;
    api.pane(x, y, w, h, { alpha: resolve });
    ctx.save(); ctx.globalAlpha = resolve;
    api.tracked(p.resultLabel, x + w / 2, y + 78, { size: 36, track: 2, align: 'center', color: c.ink, progress: resolve });
    api.bloom(() => api.formula(p.derivative, x + w / 2, y + 140, { size: 76, align: 'center', maxWidth: w - 60, color: c.ink }), { blur: 18, strength: 0.4 });
    ctx.restore();
  }
  api.finish(t);
}
