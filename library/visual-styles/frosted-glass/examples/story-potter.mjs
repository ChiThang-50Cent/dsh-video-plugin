// Recipe · frosted-glass · story · craft: Three object vignettes take focus in sequence as earlier moments recede.
// Use when: Narration follows a small sequence of concrete moments.
// Avoid when: A spatial journey or quantitative comparison is the central idea.
// Keep: Arrive on a stable pane, reveal its object, then recede it as the next vignette arrives.
// Change: everything in params; the craft content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/story-potter.mjs --visual-style frosted-glass --out /tmp/story-potter.mp4
export const meta = { id: 'frosted-glass-story-potter', durationSec: 12, width: 1920, height: 1080, fps: 30 };
export const params = { labels: ['BÀN XOAY', 'NẶN GỐM', 'LÒ NUNG'], days: ['NGÀY 1', 'NGÀY 2', 'NGÀY 3'] };
const ease = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
export function draw(ctx, t, api) {
  const p = api.params, c = api.theme.colors, k = api.theme.tokens, final = ease((t - 9) / 0.7);
  api.backdrop();
  for (let i = 0; i < 3; i++) {
    const enter = ease((t - i * 3.2) / 0.7), next = i < 2 ? ease((t - (i + 1) * 3.2) / 0.7) : 0;
    if (!enter) continue;
    const x = 960 - next * 500 - (i === 2 ? final * 600 : 0), y = 520 + 35 * (1 - enter), level = next * 1.4 + (i === 2 ? final * 1.2 : 0);
    const textScale = (1 - 0.38 * Math.min(level, 1)) * Math.pow(0.86, Math.max(level - 1, 0));
    ctx.save(); ctx.globalAlpha = enter * (i < 2 ? 1 - ease((t - (i + 1) * 3.2 - 1.2) / 0.7) : 1);
    api.recede(level, () => {
      api.pane(x - 530, y - 310, 1060, 620);
      api.tracked(String(p.labels[i] ?? ''), x, y - 265, { size: 36 / textScale, track: 5, align: 'center', color: c.ink, progress: enter });
      api.tracked(String(p.days[i] ?? ''), x - 460, y - 265, { size: 36 / textScale, track: 3, color: c.ink, progress: enter });
      const mark = ease((t - i * 3.2 - 0.65) / 0.7);
      ctx.save(); ctx.globalAlpha *= mark; ctx.translate(x, y); ctx.scale([2.4, 4.25, 3.32][i], 1.55); ctx.translate(-x, -y); ctx.strokeStyle = c.ink; const glass = ctx.createLinearGradient(x, y - 150, x, y + 155); glass.addColorStop(0, c.ink); glass.addColorStop(1, c.structure); ctx.fillStyle = glass; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.shadowColor = c.background; ctx.shadowOffsetY = 10; ctx.shadowBlur = 18;
      ctx.beginPath();
      if (i === 0) { ctx.ellipse(x, y + 70, 155, 35, 0, 0, Math.PI * 2); ctx.moveTo(x - 100, y + 95); ctx.lineTo(x - 85, y + 155); ctx.lineTo(x + 85, y + 155); ctx.lineTo(x + 100, y + 95); ctx.closePath(); ctx.moveTo(x - 200, y - 75); ctx.quadraticCurveTo(x - 135, y - 45, x - 85, y + 15); ctx.lineTo(x - 50, y + 20); ctx.lineTo(x - 45, y + 42); ctx.lineTo(x - 105, y + 35); ctx.lineTo(x - 220, y - 38); ctx.closePath(); ctx.moveTo(x + 200, y - 75); ctx.quadraticCurveTo(x + 135, y - 45, x + 85, y + 15); ctx.lineTo(x + 50, y + 20); ctx.lineTo(x + 45, y + 42); ctx.lineTo(x + 105, y + 35); ctx.lineTo(x + 220, y - 38); ctx.closePath(); }
      if (i === 1) { ctx.moveTo(x - 85, y - 105); ctx.bezierCurveTo(x - 65, y - 70, x - 145, y - 20, x - 125, y + 105); ctx.quadraticCurveTo(x, y + 155, x + 125, y + 105); ctx.bezierCurveTo(x + 145, y - 20, x + 65, y - 70, x + 85, y - 105); ctx.closePath(); ctx.moveTo(x - 85, y - 105); ctx.quadraticCurveTo(x, y - 80, x + 85, y - 105); }
      if (i === 2) { ctx.moveTo(x - 160, y + 140); ctx.lineTo(x - 160, y - 25); ctx.quadraticCurveTo(x - 160, y - 150, x, y - 150); ctx.quadraticCurveTo(x + 160, y - 150, x + 160, y - 25); ctx.lineTo(x + 160, y + 140); ctx.closePath(); ctx.moveTo(x - 75, y + 140); ctx.lineTo(x - 75, y + 10); ctx.quadraticCurveTo(x, y - 75, x + 75, y + 10); ctx.lineTo(x + 75, y + 140); }
      ctx.save(); ctx.globalAlpha *= 0.28; ctx.fill(); ctx.restore(); ctx.shadowOffsetY = 0; ctx.shadowColor = c.ink; ctx.shadowBlur = 10; ctx.stroke();
      ctx.save(); ctx.globalAlpha *= 0.55; ctx.lineWidth = 2.5; ctx.beginPath();
      if (i === 0) { for (let j = 0; j < 3; j++) { ctx.moveTo(x - 75 + j * 8, y + 16); ctx.lineTo(x - 57 + j * 8, y + 29); ctx.moveTo(x + 75 - j * 8, y + 16); ctx.lineTo(x + 57 - j * 8, y + 29); } ctx.ellipse(x, y + 70, 120, 22, 0, 0, Math.PI * 2); }
      if (i === 1) { for (const dy of [-30, 20, 70]) { ctx.moveTo(x - 115, y + dy); ctx.quadraticCurveTo(x, y + dy + 24, x + 115, y + dy); } }
      if (i === 2) { for (const dy of [-85, -25, 35, 95]) { ctx.moveTo(x - 145, y + dy); ctx.lineTo(x - 85, y + dy); ctx.moveTo(x + 85, y + dy); ctx.lineTo(x + 145, y + dy); } ctx.moveTo(x - 70, y - 115); ctx.lineTo(x + 70, y - 115); }
      ctx.stroke(); ctx.restore(); ctx.restore();
    }, { x, y }); ctx.restore();
  }
  if (final > 0) {
    ctx.save(); ctx.globalAlpha = final;
    api.pane(430, 210 + 35 * (1 - final), 1060, 640);
    api.light(960, 520, 310, { color: k.light, alpha: 0.32 * final });
    const pot = () => {
      ctx.save(); ctx.translate(960, 0); ctx.scale(3.3, 1); ctx.translate(-960, 0);
      const gradient = ctx.createLinearGradient(960, 310, 960, 735);
      gradient.addColorStop(0, c.ink); gradient.addColorStop(1, c.structure);
      ctx.fillStyle = gradient; ctx.strokeStyle = c.ink; ctx.lineWidth = 6;
      ctx.shadowColor = c.background; ctx.shadowBlur = 20; ctx.shadowOffsetY = 12;
      ctx.beginPath(); ctx.moveTo(850, 310); ctx.bezierCurveTo(870, 375, 765, 460, 800, 680); ctx.quadraticCurveTo(960, 755, 1120, 680); ctx.bezierCurveTo(1155, 460, 1050, 375, 1070, 310); ctx.closePath();
      ctx.save(); ctx.globalAlpha *= 0.3; ctx.fill(); ctx.restore(); ctx.shadowOffsetY = 0; ctx.shadowColor = c.ink; ctx.shadowBlur = 8; ctx.stroke();
      ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(960, 310, 110, 22, 0, 0, Math.PI * 2);
      for (const yy of [455, 520, 585, 650]) { ctx.moveTo(805, yy); ctx.quadraticCurveTo(960, yy + 35, 1115, yy); }
      ctx.save(); ctx.globalAlpha *= 0.55; ctx.stroke(); ctx.restore(); ctx.restore();
    };
    api.bloom(pot, { blur: 20, strength: 0.45 }); ctx.restore();
  }
  api.finish(t);
}
