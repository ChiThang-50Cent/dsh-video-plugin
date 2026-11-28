// Recipe · frosted-glass · build · chemistry: cue each atom, their bond, and the completed molecule in order.
// Use when: narration names components before connecting them into a whole.
// Avoid when: the whole is already established or timing is not narrated.
// Keep: a stable pane first; each named cue starts its own short reveal, link, or final focus.
// Change: everything in params; the chemistry content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/narrated-molecule.mjs --visual-style frosted-glass --out /tmp/narrated-molecule.mp4
export const meta = { id: 'frosted-glass-narrated-molecule', durationSec: 16, width: 1920, height: 1080, fps: 30 };
export const params = { title: 'PHÂN TỬ', atoms: ['H', 'Cl'], formula: '\\mathrm{HCl}' };
const smooth = (v) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };

export function draw(ctx, t, api) {
  const first = api.cue('first'), second = api.cue('second'), link = api.cue('link'), whole = api.cue('whole');
  const p = api.params, c = api.theme.colors;
  const a = smooth((t - first) / 0.7), b = smooth((t - second) / 0.7), bond = smooth((t - link) / 0.7), focus = smooth((t - whole) / 0.7);
  api.backdrop();
  if (a > 0) { ctx.save(); ctx.globalAlpha = a; api.tracked(p.title, 960, 235, { size: 36, track: 4, align: 'center', color: c.ink, progress: a }); ctx.restore(); }
  const shift = -20 * bond * (1 - focus);
  const x1 = 615 + 35 * bond + shift, x2 = 1305 - 35 * bond + shift, y = 515;
  if (bond > 0) {
    ctx.save(); ctx.globalAlpha = bond; ctx.strokeStyle = c.ink; ctx.lineWidth = 12; ctx.lineCap = 'round';
    const paintBond = () => { ctx.beginPath(); ctx.moveTo(x1 + 210, y); ctx.lineTo(x1 + 210 + (x2 - x1 - 440) * bond, y); ctx.stroke(); };
    if (focus > 0) api.bloom(paintBond, { strength: focus * 0.5, blur: 22 }); else paintBond();
    ctx.restore();
  }
  function atom(x, radius, label, alpha) {
    if (!alpha) return;
    ctx.save(); ctx.globalAlpha = alpha;
    const paint = () => {
      const g = ctx.createRadialGradient(x - radius * 0.38, y - radius * 0.45, 4, x, y, radius * 1.3);
      g.addColorStop(0, c.ink); g.addColorStop(0.35, c.structure); g.addColorStop(1, c.structure);
      ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fillStyle = g; ctx.globalAlpha *= 0.32; ctx.fill();
    };
    api.bloom(paint, { strength: 0.3, blur: 18 });
    ctx.globalAlpha = alpha * 0.65; ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.strokeStyle = c.ink; ctx.lineWidth = 3; ctx.stroke();
    ctx.globalAlpha = alpha * 0.24; ctx.beginPath(); ctx.ellipse(x - radius * 0.35, y - radius * 0.55, radius * 0.25, radius * 0.09, -0.5, 0, Math.PI * 2); ctx.fillStyle = c.ink; ctx.fill();
    ctx.globalAlpha = alpha; api.tracked(label, x, 205, { role: 'headline', size: 64, track: 0, align: 'center', color: c.ink });
    ctx.restore();
  }
  atom(x1, 210, p.atoms[0], a); atom(x2, 230, p.atoms[1], b);
  if (focus > 0) {
    ctx.save(); ctx.globalAlpha = focus;
    api.formula(p.formula, 960, 800, { size: 96, align: 'center', maxWidth: 700, color: c.ink });
    ctx.restore();
  }
  api.finish(t);
}
