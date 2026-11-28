// Recipe · frosted-glass · process · earth-science: A loop transfers particles between stages as focus follows the flow.
// Use when: A mechanism returns its output to an earlier stage.
// Avoid when: The narration describes a one-way sequence without feedback.
// Keep: Establish the loop, reveal its stages, then move focus and particles around it.
// Change: everything in params; the earth-science content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/process-water-cycle.mjs --visual-style frosted-glass --out /tmp/process-water-cycle.mp4
export const meta = { id: 'frosted-glass-process-water-cycle', durationSec: 12, width: 1920, height: 1080, fps: 30 };
export const params = { title: 'VÒNG TUẦN HOÀN NƯỚC', stages: ['BỐC HƠI', 'NGƯNG TỤ', 'MƯA'] };
const smooth = (v) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };
export function draw(ctx, t, api) {
  const p = api.params, c = api.theme.colors, enter = smooth(t / 0.7);
  const x = 340, y = 135 + 35 * (1 - enter), w = 1240, h = 810;
  api.backdrop(); ctx.save(); ctx.globalAlpha = enter; api.pane(x, y, w, h);
  api.tracked(p.title, x + 70, y + 75, { size: 36, track: 3, color: c.ink, progress: enter });
  const n = p.stages.length, cx = x + w / 2, cy = y + 435, rx = 480, ry = 245;
  const points = p.stages.map((_, i) => { const a = -Math.PI / 2 + i * Math.PI * 2 / n; return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) }; });
  const reveal = smooth((t - 0.8) / 0.7);
  ctx.save(); ctx.globalAlpha *= reveal * 0.7;
  points.forEach((a, i) => {
    const b = points[(i + 1) % n], dx = b.x - a.x, dy = b.y - a.y;
    api.arrow(a.x + dx * 0.23, a.y + dy * 0.23, a.x + dx * 0.77, a.y + dy * 0.77, { color: c.muted, lineWidth: 3, headSize: 14 });
  });
  ctx.restore();
  const resolve = smooth((t - 10.6) / 0.7);
  const phase = Math.max(0, (Math.min(t, 10.5) - 3) / 2.5), index = Math.floor(phase) % n, fraction = phase - Math.floor(phase);
  points.forEach((pt, i) => {
    const shown = smooth((t - 1.4 - i * 0.2) / 0.7), moving = i === index ? 1 - smooth((fraction - 0.65) / 0.25) : i === (index + 1) % n ? smooth((fraction - 0.65) / 0.25) : 0;
    const active = moving * (1 - resolve) + resolve;
    ctx.save(); ctx.globalAlpha *= shown;
    api.recede(0.45 * (1 - active), () => {
      const glyph = () => {
        ctx.save(); ctx.translate(pt.x, pt.y); ctx.scale(1.3, 1.3);
        ctx.strokeStyle = c.ink; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        if (i % 4 === 0) {
          api.glassBlock(-95, 12, 190, 48, { radius: 16 });
          for (const dx of [-55, 0, 55]) {
            ctx.beginPath(); ctx.moveTo(dx, 0); ctx.bezierCurveTo(dx - 20, -20, dx + 20, -36, dx, -58); ctx.stroke();
          }
        } else if (i % 4 === 1) {
          api.glassBlock(-92, 5, 184, 50, { radius: 25 });
          api.glassBlock(-62, -37, 74, 68, { radius: 34 });
          api.glassBlock(-5, -53, 83, 84, { radius: 40 });
        } else if (i % 4 === 2) {
          api.glassBlock(-85, -55, 170, 46, { radius: 23 });
          for (const dx of [-55, 0, 55]) {
            ctx.beginPath(); ctx.moveTo(dx + 12, 2); ctx.lineTo(dx - 8, 46); ctx.stroke();
            api.glassBlock(dx - 13, 39, 16, 22, { radius: 8 });
          }
        } else {
          api.glassBlock(-95, -5, 190, 64, { radius: 16 });
          for (const dy of [12, 35]) {
            ctx.beginPath(); ctx.moveTo(-75, dy); ctx.bezierCurveTo(-45, dy - 12, -25, dy + 12, 0, dy); ctx.bezierCurveTo(25, dy - 12, 50, dy + 12, 75, dy); ctx.stroke();
          }
        }
        ctx.restore();
      };
      api.bloom(glyph, { blur: 12, strength: 0.25 + 0.2 * resolve });
    }, { x: pt.x, y: pt.y });
    const label = p.stages[i], track = Math.max(0, Math.min(3, (260 - label.length * 21) / Math.max(1, label.length - 1)));
    api.tracked(label, pt.x, pt.y + 110, { size: 36, track, align: 'center', color: c.ink, progress: shown });
    ctx.restore();
  });
  if (t >= 3) {
    const a = points[index], b = points[(index + 1) % n];
    for (let j = 0; j < 3; j++) {
      const f = 0.34 + 0.32 * smooth(Math.max(0, Math.min(1, fraction - j * 0.1)));
      const px = a.x + (b.x - a.x) * f, py = a.y + (b.y - a.y) * f;
      api.glassBlock(px - 14, py - 14, 28, 28, { tone: 'accent', radius: 14, alpha: 1 - resolve });
    }
  }
  ctx.restore(); api.finish(t);
}
