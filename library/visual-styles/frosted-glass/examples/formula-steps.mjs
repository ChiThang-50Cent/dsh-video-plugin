// Recipe · frosted-glass · transform · physics: A term travels across the equality before the sides swap and resolve.
// Use when: A relationship is rearranged through successive equivalent forms.
// Avoid when: The narration compares unrelated alternatives.
// Keep: Animate the moving term and collapsing fraction, recede the history, then swap sides and resolve.
// Change: everything in params; the physics content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/formula-steps.mjs --visual-style frosted-glass --out /tmp/formula-steps.mp4
export const meta = { id: 'frosted-glass-formula-steps', durationSec: 11, width: 1920, height: 1080, fps: 30 };
export const params = {
  labels: ['VẬN TỐC', 'NHÂN HAI VẾ', 'QUÃNG ĐƯỜNG'],
  steps: ['v = \\frac{d}{t}', 'v \\cdot t = d', 'd = v \\cdot t'],
  left: 'v', numerator: 'd', moving: 't', multiplied: 'v \\cdot t', equals: '=', multiply: '\\cdot',
};
const smooth = (v) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };
const mix = (a, b, v) => a + (b - a) * v;
export function draw(ctx, t, api) {
  const p = api.params, c = api.theme.colors;
  api.backdrop();
  const departure1 = smooth((t - 3.65) / 0.7), departure2 = smooth((t - 7.1) / 0.7);
  const arrive = [smooth((t - 0.1) / 0.7), smooth((t - 4.35) / 0.7), smooth((t - 7.8) / 0.7)];
  const term = smooth((t - 2.0) / 0.75), swap = smooth((t - 5.75) / 0.75);
  const part = (tex, x, y, color = c.ink) => api.formula(tex, x, y, { size: 110, maxWidth: 370, align: 'center', color });
  function pane(i, depth, y, opacity, paint) {
    if (opacity <= 0) return;
    ctx.save(); ctx.globalAlpha *= opacity; ctx.translate(0, 35 * (1 - arrive[i]));
    api.recede(depth * 0.06, () => {
      api.pane(420, y - 245, 1080, 490);
      api.tracked(p.labels[i], 960, y - 170, { size: 40, track: 3, align: 'center', color: c.ink, progress: arrive[i] });
      paint(y);
    }, { x: 960, y }); ctx.restore();
  }
  pane(0, departure1 + departure2, mix(620, 225, departure1), arrive[0] * (1 - departure2), (y) => {
    if (departure1 >= 1) { api.formula(p.steps[0], 960, y - 55, { size: 110, maxWidth: 800, align: 'center' }); return; }
    part(p.left, 720, y - 15); part(p.equals, 960, y - 15);
    part(p.numerator, 1160, mix(y - 95, y - 15, term));
    const bar = 1 - Math.min(1, term * 2);
    if (bar > 0) {
      ctx.save(); ctx.strokeStyle = c.ink; ctx.globalAlpha *= bar; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(1160 - 55 * bar, y + 18); ctx.lineTo(1160 + 55 * bar, y + 18); ctx.stroke(); ctx.restore();
    }
    if (term > 0.8) { ctx.save(); ctx.globalAlpha *= smooth((term - 0.8) / 0.2); part(p.multiply, 770, y - 15); ctx.restore(); }
    const mx = mix(1160, 820, term), my = mix(y + 35, y - 15, term) - 100 * Math.sin(term * Math.PI);
    if (term > 0 && term < 1) api.light(mx, my + 45, 100, { alpha: 0.2 * Math.sin(term * Math.PI) });
    part(p.moving, mx, my, term > 0 ? c.accent : c.ink);
  });
  pane(1, departure2, mix(620, 235, departure2), arrive[1] * (1 - departure2), (y) => {
    const leftX = mix(760, 1160, swap), rightX = mix(1160, 760, swap);
    part(p.multiplied, leftX, y - 30 - 120 * Math.sin(swap * Math.PI));
    part(p.equals, 960, y - 30);
    part(p.numerator, rightX, y - 30 + 120 * Math.sin(swap * Math.PI));
  });
  pane(2, 0, 620, arrive[2], (y) => {
    api.light(960, y, 320, { alpha: 0.13 });
    api.formula(p.steps[2], 960, y - 48, { size: 120, maxWidth: 850, align: 'center', color: c.ink });
  });
  api.finish(t);
}
