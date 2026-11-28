// Recipe · frosted-glass · recap · ecology: Returning objects assemble into a connected structure that becomes the final focus.
// Use when: Previously introduced elements need a relational summary.
// Avoid when: The summary is a single numerical result rather than a network.
// Keep: Establish the pane, stagger returning marks, then reveal directional connections and the final whole.
// Change: everything in params; the ecology content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/recap-food-web.mjs --visual-style frosted-glass --out /tmp/recap-food-web.mp4
export const meta = { id: 'frosted-glass-recap-food-web', durationSec: 12, width: 1920, height: 1080, fps: 30 };
export const params = { labels: ['CÂY', 'CÔN TRÙNG', 'CHIM', 'CÁO'], links: [[0, 1], [1, 2], [2, 3], [1, 3]], summary: 'CHUỖI THỨC ĂN' };
const ease = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
export function draw(ctx, t, api) {
  const p = api.params, c = api.theme.colors, n = p.labels.length, enter = ease(t / 0.7), end = ease((t - 9.3) / 0.7);
  api.backdrop(); ctx.save(); ctx.globalAlpha = enter;
  api.pane(340, 175 + 35 * (1 - enter), 1240, 730);
  const points = p.labels.map((_, i) => ({ x: 460 + (n === 1 ? 500 : 1000 * i / (n - 1)), y: 500 + (i % 2 ? 80 : -80) }));
  p.links.forEach(([a, b], i) => {
    if (!points[a] || !points[b]) return;
    const f = ease((t - 4.3 - i * 0.65) / 0.7), from = points[a], to = points[b], dx = to.x - from.x, dy = to.y - from.y, length = Math.hypot(dx, dy), ux = dx / length, uy = dy / length;
    const x1 = from.x + ux * 90, y1 = from.y + uy * 90, x2 = to.x - ux * 90, y2 = to.y - uy * 90, x = x1 + (x2 - x1) * f, y = y1 + (y2 - y1) * f;
    ctx.save(); ctx.globalAlpha *= f; ctx.strokeStyle = c.ink; ctx.lineWidth = 5; ctx.shadowColor = c.ink; ctx.shadowBlur = 12 + end * 14; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x, y); ctx.moveTo(x - ux * 20 - uy * 10, y - uy * 20 + ux * 10); ctx.lineTo(x, y); ctx.lineTo(x - ux * 20 + uy * 10, y - uy * 20 - ux * 10); ctx.stroke(); ctx.restore();
  });
  points.forEach(({ x, y }, i) => {
    const show = ease((t - 0.8 - i * 0.45) / 0.7);
    ctx.save(); ctx.globalAlpha *= show; api.recede(end * 0.12, () => {
      api.glassBlock(x - 78, y - 78, 156, 156); ctx.strokeStyle = c.ink; ctx.fillStyle = c.structure; ctx.lineWidth = 5; ctx.shadowColor = c.ink; ctx.shadowBlur = 10 + end * 12;
      ctx.beginPath();
      if (i % 4 === 0) { ctx.moveTo(x, y + 46); ctx.lineTo(x, y - 34); ctx.quadraticCurveTo(x - 60, y - 50, x - 45, y); ctx.lineTo(x, y + 8); ctx.quadraticCurveTo(x + 60, y - 50, x + 45, y); ctx.lineTo(x, y + 8); }
      if (i % 4 === 1) { ctx.ellipse(x, y, 24, 40, 0, 0, 7); ctx.moveTo(x - 20, y - 10); ctx.lineTo(x - 55, y - 35); ctx.moveTo(x + 20, y - 10); ctx.lineTo(x + 55, y - 35); }
      if (i % 4 === 2) { ctx.moveTo(x - 50, y + 18); ctx.quadraticCurveTo(x, y - 60, x + 40, y); ctx.lineTo(x + 58, y + 6); ctx.lineTo(x + 32, y + 15); ctx.quadraticCurveTo(x, y + 48, x - 50, y + 18); }
      if (i % 4 === 3) { ctx.moveTo(x - 48, y - 40); ctx.lineTo(x - 35, y + 25); ctx.lineTo(x, y + 48); ctx.lineTo(x + 35, y + 25); ctx.lineTo(x + 48, y - 40); ctx.lineTo(x, y - 16); ctx.closePath(); }
      ctx.save(); ctx.globalAlpha *= 0.3; ctx.fill(); ctx.restore(); ctx.stroke();
    }, { x, y });
    api.tracked(String(p.labels[i]), x, y + (i % 2 ? 130 : -105), { size: 36, track: 2, align: 'center', color: c.ink, progress: show }); ctx.restore();
  });
  ctx.save(); ctx.globalAlpha *= end; api.tracked(String(p.summary), 960, 815, { size: 36, track: 5, align: 'center', color: c.ink, progress: end }); ctx.restore();
  ctx.restore(); api.finish(t);
}
