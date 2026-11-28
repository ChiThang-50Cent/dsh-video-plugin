// Recipe · frosted-glass · transition · medicine: a shared vessel leads from a receding heart to arriving lungs.
// Use when: one established subject hands attention to a connected next subject.
// Avoid when: the subjects have no meaningful visual connection.
// Keep: begin with a finished hero, carry the eye along the connector, then recede the old pane as the next arrives.
// Change: everything in params; the medicine content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/transition-heart-lungs.mjs --visual-style frosted-glass --out /tmp/transition-heart-lungs.mp4
export const meta = { id: 'frosted-glass-transition-heart-lungs', durationSec: 12, width: 1920, height: 1080, fps: 30 };
export const params = { first: 'TIM', second: 'PHỔI' };
const smooth = (v) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };

export function draw(ctx, t, api) {
  const p = api.params, c = api.theme.colors;
  const enter = smooth(t / 0.7), handoff = smooth((t - 4.5) / 0.8), next = smooth((t - 5.1) / 0.8), settle = smooth((t - 8.4) / 0.8);
  api.backdrop();
  const hx = 960 - 530 * handoff, lx = 1510 - 550 * next;
  ctx.save(); ctx.globalAlpha = enter * (1 - settle);
  api.recede(handoff, () => {
    api.tracked(p.first, hx, 90, { size: 36 / (1 - 0.38 * handoff), track: 6, align: 'center', color: c.ink, progress: enter });
    ctx.save(); ctx.translate(hx, 520); ctx.scale(2.65, 2); ctx.beginPath();
    ctx.moveTo(0, 180); ctx.bezierCurveTo(-300, 0, -215, -210, -65, -150); ctx.bezierCurveTo(-25, -135, 0, -100, 0, -100);
    ctx.bezierCurveTo(0, -100, 25, -135, 65, -150); ctx.bezierCurveTo(215, -210, 300, 0, 0, 180); ctx.closePath();
    const gradient = ctx.createLinearGradient(-180, -180, 100, 180); gradient.addColorStop(0, c.ink); gradient.addColorStop(0.4, c.structure); gradient.addColorStop(1, c.structure);
    ctx.save(); ctx.globalAlpha *= 0.32; ctx.fillStyle = gradient; api.bloom(() => ctx.fill(), { strength: 0.35, blur: 20 }); ctx.restore();
    ctx.save(); ctx.globalAlpha *= 0.6; ctx.strokeStyle = c.ink; ctx.lineWidth = 3; ctx.stroke(); ctx.restore();
    ctx.save(); ctx.clip(); ctx.globalAlpha *= 0.16; ctx.strokeStyle = c.ink; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(-175, -90); ctx.bezierCurveTo(-160, -160, -95, -170, -55, -145); ctx.stroke(); ctx.restore(); ctx.restore();
  }, { x: hx, y: 540 });
  ctx.restore();
  if (handoff > 0 && settle < 1) {
    const endX = lx - 255, travel = smooth((t - 5.1) / 0.8);
    ctx.save(); ctx.globalAlpha = handoff * (1 - settle); ctx.strokeStyle = c.ink; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(570, 630); ctx.bezierCurveTo(610, 590, endX - 40, 590, endX, 630); ctx.stroke();
    api.light(570 + (endX - 570) * travel, 610, 85, { alpha: 0.45 }); ctx.restore();
  }
  if (next > 0) {
    ctx.save(); ctx.globalAlpha = next;
    api.tracked(p.second, lx, 145, { size: 36, track: 6, align: 'center', color: c.ink, progress: next });
    ctx.save(); ctx.translate(lx, 570); ctx.scale(2.08, 1.65); ctx.strokeStyle = c.ink; ctx.lineWidth = 3;
    const gradient = ctx.createLinearGradient(-180, -220, 140, 190); gradient.addColorStop(0, c.ink); gradient.addColorStop(0.4, c.structure); gradient.addColorStop(1, c.structure);
    const bright = smooth((t - 5.9) / 0.7);
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(side * 28, -135); ctx.bezierCurveTo(side * 120, -240, side * 250, -140, side * 255, 100); ctx.bezierCurveTo(side * 240, 190, side * 80, 205, side * 30, 130); ctx.closePath();
      ctx.save(); ctx.globalAlpha *= 0.27 + 0.08 * bright; ctx.fillStyle = gradient; api.bloom(() => ctx.fill(), { strength: 0.2 + bright * 0.25, blur: 20 }); ctx.restore();
      ctx.save(); ctx.globalAlpha *= 0.6; ctx.stroke(); ctx.restore();
      ctx.save(); ctx.clip(); ctx.globalAlpha *= 0.16; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(side * 60, -110); ctx.quadraticCurveTo(side * 120, -190, side * 185, -110); ctx.stroke(); ctx.restore();
    }
    ctx.globalAlpha *= 0.65; ctx.beginPath(); ctx.moveTo(0, -200); ctx.lineTo(0, -80); ctx.moveTo(0, -80); ctx.lineTo(-100, 20); ctx.moveTo(0, -80); ctx.lineTo(100, 20); ctx.stroke(); ctx.restore(); ctx.restore();
  }
  api.finish(t);
}
