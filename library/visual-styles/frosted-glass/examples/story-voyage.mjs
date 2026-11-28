// Recipe · frosted-glass · story · exploration: a traveller advances through labelled waypoints until the destination takes focus.
// Use when: a short journey or anecdote turns on arrival at a place.
// Avoid when: the narration needs a comparison or a detailed geographic map.
// Keep: map first, sequential stops and moving figure, recede the route, then isolate the destination.
// Change: everything in params; the exploration content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/story-voyage.mjs --visual-style frosted-glass --out /tmp/story-voyage.mp4
export const meta = { id: 'frosted-glass-story-voyage', durationSec: 12, width: 1920, height: 1080, fps: 30 };
export const params = { title: 'HÀNH TRÌNH', places: ['BẾN MÂY', 'ĐỒI GIÓ', 'VỊNH XA'], days: ['NGÀY 1', 'NGÀY 3', 'NGÀY 6'], ending: 'VỊNH XA' };
const smooth = (v) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };
export function draw(ctx, t, api) {
  const p = api.params, { colors: c, tokens: k } = api.theme;
  api.backdrop();
  const enter = smooth(t / 0.7), resolve = smooth((t - 9) / 0.8), y = 200 + 35 * (1 - enter);
  const n = p.places.length, points = p.places.map((_, i) => ({ x: 540 + 840 * i / Math.max(1, n - 1), y: y + 380 + (i % 2 ? -65 : 55) }));
  ctx.save(); ctx.globalAlpha = enter * (1 - resolve);
  api.recede(resolve, () => {
    api.pane(420, y, 1080, 680);
    api.tracked(p.title, 960, y + 76, { size: 36 / (1 - 0.38 * resolve), track: 5, align: 'center', color: c.ink, progress: smooth((t - 0.3) / 0.7) });
    ctx.save(); ctx.translate(960, 0); ctx.scale(1.15, 1); ctx.translate(-960, 0); ctx.beginPath(); ctx.moveTo(500, y + 350);
    ctx.bezierCurveTo(555, y + 245, 700, y + 300, 790, y + 220);
    ctx.bezierCurveTo(885, y + 165, 1000, y + 260, 1100, y + 215);
    ctx.bezierCurveTo(1230, y + 180, 1380, y + 250, 1420, y + 350);
    ctx.bezierCurveTo(1390, y + 470, 1280, y + 495, 1160, y + 470);
    ctx.bezierCurveTo(1030, y + 510, 920, y + 440, 800, y + 485);
    ctx.bezierCurveTo(675, y + 505, 550, y + 460, 500, y + 350);
    const land = ctx.createLinearGradient(500, y + 200, 1420, y + 500);
    land.addColorStop(0, c.ink); land.addColorStop(1, c.structure);
    ctx.save(); ctx.globalAlpha *= 0.3; ctx.fillStyle = land; ctx.fill(); ctx.restore();
    ctx.strokeStyle = c.ink; ctx.globalAlpha *= 0.7; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
    const travel = Math.max(0, Math.min(n - 1, (t - 1.2) / 6 * Math.max(1, n - 1)));
    ctx.save(); ctx.strokeStyle = `rgba(${k.light},0.95)`; ctx.lineWidth = 4; ctx.setLineDash([10, 10]); ctx.beginPath();
    points.forEach((point, i) => {
      if (!i) ctx.moveTo(point.x, point.y);
      else if (travel >= i) ctx.lineTo(point.x, point.y);
      else if (travel > i - 1) { const f = smooth(travel - (i - 1)), prev = points[i - 1]; ctx.lineTo(prev.x + (point.x - prev.x) * f, prev.y + (point.y - prev.y) * f); }
    }); ctx.stroke(); ctx.restore();
    points.forEach((point, i) => {
      const arrive = smooth((t - 1.2 - i * 6 / Math.max(1, n - 1)) / 0.7);
      ctx.save(); ctx.globalAlpha *= 0.4 + 0.6 * arrive;
      api.bloom(() => { ctx.fillStyle = c.ink; ctx.beginPath(); ctx.arc(point.x, point.y, 9, 0, Math.PI * 2); ctx.fill(); }, { blur: 12, strength: 0.45 }); ctx.restore();
      if (arrive > 0) {
        const labelY = i % 2 ? y + 120 + 35 * resolve : y + 590;
        ctx.save(); ctx.globalAlpha *= arrive;
        api.tracked(p.places[i], point.x, labelY, { size: 36 / (1 - 0.38 * resolve), track: 1, align: 'center', color: c.ink, progress: arrive });
        api.tracked(p.days[i] || '', point.x, labelY + 45 / (1 - 0.38 * resolve), { size: 36 / (1 - 0.38 * resolve), track: 1, align: 'center', color: c.ink, progress: arrive });
        ctx.restore();
      }
    });
    if (n) {
      const q = travel, i = Math.min(n - 1, Math.floor(q)), j = Math.min(n - 1, i + 1), f = smooth(q - i);
      const x = points[i].x + (points[j].x - points[i].x) * f, cy = points[i].y + (points[j].y - points[i].y) * f;
      ctx.save(); ctx.beginPath(); ctx.moveTo(x, cy); ctx.bezierCurveTo(x - 34, cy - 42, x - 26, cy - 67, x, cy - 67); ctx.bezierCurveTo(x + 26, cy - 67, x + 34, cy - 42, x, cy);
      const pin = ctx.createLinearGradient(x - 20, cy - 65, x + 20, cy); pin.addColorStop(0, c.ink); pin.addColorStop(1, c.structure);
      ctx.save(); ctx.globalAlpha *= 0.45; ctx.fillStyle = pin; ctx.fill(); ctx.restore(); ctx.strokeStyle = c.ink; ctx.lineWidth = 3; ctx.stroke();
      api.light(x, cy - 42, 65, { alpha: 0.22 }); ctx.restore();
    }
  }, { x: 960, y: 540 }); ctx.restore();
  if (resolve > 0) {
    const ry = 330 + 35 * (1 - resolve);
    ctx.save(); ctx.globalAlpha = resolve; api.pane(420, ry, 1080, 420);
    api.light(960, ry + 130, 120, { alpha: 0.3 }); ctx.fillStyle = c.ink; ctx.beginPath(); ctx.arc(960, ry + 130, 13, 0, Math.PI * 2); ctx.fill();
    ctx.font = api.theme.font('headline', { size: 104 }); const w = ctx.measureText(p.ending).width;
    const size = Math.min(104, 850 * 104 / Math.max(1, w));
    api.tracked(p.ending, 960, ry + 280, { role: 'headline', size, align: 'center', color: c.ink, progress: resolve }); ctx.restore();
  }
  api.finish(t);
}
