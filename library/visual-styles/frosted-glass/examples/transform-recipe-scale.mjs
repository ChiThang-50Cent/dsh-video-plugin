// Recipe · frosted-glass · transform · cooking: Ingredient marks grow together before their shared scale factor resolves alone.
// Use when: Several quantities undergo one common transformation.
// Avoid when: Independent alternatives need comparison rather than a shared change.
// Keep: Establish the pane, stagger the marks, grow them together, then recede the diagram for the factor.
// Change: everything in params; the cooking content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/transform-recipe-scale.mjs --visual-style frosted-glass --out /tmp/transform-recipe-scale.mp4
export const meta = { id: 'frosted-glass-transform-recipe-scale', durationSec: 11, width: 1920, height: 1080, fps: 30 };
export const params = { title: 'NGUYÊN LIỆU', portionsLabel: 'KHẨU PHẦN', from: 2, to: 5, factorLabel: 'HỆ SỐ', ingredients: [{ label: 'BỘT', value: 100 }, { label: 'SỮA', value: 60 }, { label: 'TRỨNG', value: 40 }] };
const smooth = (v) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };
export function draw(ctx, t, api) {
  const p = api.params, c = api.theme.colors;
  api.backdrop();
  const intro = smooth((t - 0.2) / 0.7), grow = smooth((t - 4) / 0.8), resolve = smooth((t - 7.8) / 0.7);
  const factor = p.to / p.from, max = Math.max(...p.ingredients.map((a) => a.value)) * factor;
  ctx.save(); ctx.globalAlpha *= intro; ctx.translate(0, -200 * resolve);
  api.recede(resolve, () => {
    api.pane(380, 180 + 35 * (1 - intro), 1160, 700);
    api.tracked(p.title, 500 - 200 * resolve, 300 + 35 * (1 - intro), { size: 36 / (1 - 0.38 * resolve), track: 5, color: c.structure, progress: intro });
    api.tracked(`${p.from} → ${p.to} ${p.portionsLabel}`, 1420 + 200 * resolve, 300 + 35 * (1 - intro), { size: 36 / (1 - 0.38 * resolve), track: 4, align: 'right', color: c.ink, progress: intro });
    const step = 1260 / p.ingredients.length;
    p.ingredients.forEach((item, i) => {
      const reveal = smooth((t - 1 - i * 0.18) / 0.7), value = item.value * (1 + (factor - 1) * grow);
      const h = 330 * value / max * reveal, x = 330 + i * step, w = Math.min(220, step * 0.72);
      api.glassBlock(x + (step - w) / 2, 750 - h, w, h);
      ctx.save(); ctx.globalAlpha *= reveal;
      api.tracked(item.label, x + step / 2, 820, { size: 36 / (1 - 0.38 * resolve), track: 2, align: 'center', color: c.ink });
      const shown = grow < 1 ? Math.round(value) : Math.round(value * 100) / 100;
      api.tracked(String(shown), x + step / 2, 728 - h, { role: 'data', size: 56 / (1 - 0.38 * resolve), align: 'center', color: c.ink });
      ctx.restore();
    });
  }, { x: 960, y: 535 });
  ctx.restore();
  if (resolve > 0) {
    ctx.save(); ctx.globalAlpha *= resolve;
    api.pane(530, 585 + 35 * (1 - resolve), 860, 300);
    api.tracked(p.factorLabel, 960, 660 + 35 * (1 - resolve), { size: 36, track: 6, align: 'center', color: c.ink, progress: resolve });
    api.tracked(`× ${Number(factor.toFixed(3))}`, 960, 810 + 35 * (1 - resolve), { role: 'headline', size: 130, align: 'center', color: c.accent, progress: resolve });
    ctx.restore();
  }
  api.finish(t);
}
