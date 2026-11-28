// Recipe · frosted-glass · transition · meteorology: A completed cloud recedes as a fresh pane brings a wind diagram into focus.
// Use when: One visual idea hands attention to the next.
// Avoid when: Both ideas must remain equally prominent for comparison.
// Keep: Complete the first hero, move it back in depth, then raise a fresh pane and reveal the new hero.
// Change: everything in params; the meteorology content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/transition-weather.mjs --visual-style frosted-glass --out /tmp/transition-weather.mp4
export const meta = { id: 'frosted-glass-transition-weather', durationSec: 11, width: 1920, height: 1080, fps: 30 };
export const params = { firstLabel: 'MÂY', nextLabel: 'GIÓ', windLines: 3 };

const smooth = (v) => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };

export function draw(ctx, t, api) {
  const p = api.params, { colors: c } = api.theme;
  api.backdrop();
  const enter = smooth(t / 0.7), handoff = smooth((t - 4.2) / 0.8), next = smooth((t - 5.1) / 0.7), exit = smooth((t - 6.3) / 0.7);
  const x = 430 - 380 * handoff, y = 220 + 35 * (1 - enter), w = 1060, h = 640;
  ctx.save(); ctx.globalAlpha = enter * (1 - exit);
  api.recede(handoff, () => {
    api.pane(x, y, w, h);
    ctx.save(); ctx.globalAlpha *= 0.75;
    api.tracked(p.firstLabel, x + w / 2, y + 100, { size: 36 / (1 - 0.38 * handoff), track: 7, align: 'center', color: c.ink, progress: smooth((t - 0.3) / 0.7) }); ctx.restore();
    ctx.save(); ctx.globalAlpha *= smooth((t - 1) / 0.7);
    api.light(x + 470, y + 280, 350, { alpha: 0.18 });
    ctx.translate(10, 65); ctx.translate(x + 525, y + 330); ctx.scale(2.04, 1.45); ctx.translate(-x - 525, -y - 330);
    ctx.beginPath(); ctx.moveTo(x + 300, y + 400); ctx.bezierCurveTo(x + 235, y + 385, x + 245, y + 270, x + 355, y + 270);
    ctx.bezierCurveTo(x + 385, y + 165, x + 550, y + 160, x + 600, y + 255);
    ctx.bezierCurveTo(x + 720, y + 210, x + 805, y + 295, x + 775, y + 365);
    ctx.bezierCurveTo(x + 760, y + 400, x + 725, y + 410, x + 680, y + 410); ctx.lineTo(x + 340, y + 410); ctx.closePath();
    ctx.save(); ctx.fillStyle = c.structure; ctx.globalAlpha *= 0.3; ctx.fill(); ctx.restore();
    api.bloom(() => { ctx.strokeStyle = c.ink; ctx.lineWidth = 2; ctx.stroke(); }, { blur: 14, strength: 0.35 }); ctx.restore();
  }, { x: x + w / 2, y: y + h / 2 }); ctx.restore();
  if (next > 0) {
    const nx = 430, ny = 220 + 35 * (1 - next);
    ctx.save(); ctx.globalAlpha = next; api.pane(nx, ny, w, h);
    ctx.save(); ctx.globalAlpha *= 0.75;
    api.tracked(p.nextLabel, nx + w / 2, ny + 100, { size: 36, track: 7, align: 'center', color: c.ink, progress: smooth((t - 5.3) / 0.7) }); ctx.restore();
    const count = Math.max(1, Math.floor(p.windLines));
    for (let i = 0; i < count; i++) {
      const yy = ny + 220 + (i + 0.5) * 270 / count;
      ctx.save(); ctx.globalAlpha *= smooth((t - 5.8 - i * 0.15) / 0.7); ctx.strokeStyle = c.ink; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(nx, yy); ctx.bezierCurveTo(nx + 285, yy - 40, nx + 650, yy + 40, nx + 1060, yy); ctx.lineTo(nx + 1030, yy - 24); ctx.moveTo(nx + 1060, yy); ctx.lineTo(nx + 1025, yy + 15); ctx.stroke(); ctx.restore();
    }
    ctx.restore();
  }
  api.finish(t);
}
