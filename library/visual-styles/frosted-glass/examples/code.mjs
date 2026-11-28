// Recipe · frosted-glass · process · programming: A moving light follows execution while a compact state pane updates.
// Use when: A process advances through discrete operations with changing state.
// Avoid when: A static relationship needs a formula rather than execution.
// Keep: Establish code and state panes, move the light between lines, update state, then resolve.
// Change: everything in params; the programming content here is placeholder.
// Render: node scripts/render-scene.mjs library/visual-styles/frosted-glass/examples/code.mjs --visual-style frosted-glass --out /tmp/code.mp4
export const meta = { id: 'frosted-glass-code', durationSec: 10, width: 1920, height: 1080, fps: 30 };
export const params = { codeLabel: 'MÃ NGUỒN', stateLabel: 'TRẠNG THÁI', inputLabel: 'DÃY', resultLabel: 'LỚN NHẤT', lines: ['best = a[0]', 'for x in a:', '    best = max(best, x)', 'return best'], values: [4, 9, 6] };
const smooth = (v) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };
export function draw(ctx, t, api) {
  const p = api.params, { colors: c, tokens: k } = api.theme;
  api.backdrop();
  const intro = smooth((t - 0.1) / 0.7), rise = 35 * (1 - intro), end = smooth((t - 8.2) / 0.7);
  const span = 6.1 / Math.max(1, p.values.length), index = Math.min(p.values.length - 1, Math.max(0, Math.floor((t - 1.5) / span)));
  const local = (t - 1.5 - index * span) / span;
  const line = t < 1.5 ? 0 : t >= 7.6 ? p.lines.length - 1 : 1 + smooth((local - 0.2) / 0.35);
  const best = Math.max(...p.values.slice(0, index + 1));
  ctx.save(); ctx.globalAlpha *= intro * (1 - end);
  api.recede(end * 0.12, () => {
    const x = 180, y = 250 + rise, w = 1080, h = 560, sx = 1270, sy = 310 + rise;
    api.pane(x, y, w, h); api.pane(sx, sy, 460, 440);
    api.tracked(p.codeLabel, x + 45, y + 70, { size: 38, track: 3, color: c.structure, progress: intro });
    api.tracked(p.stateLabel, sx + 40, sy + 70, { size: 38, track: 3, color: c.structure, progress: intro });
    const first = y + 155, spacing = Math.min(86, 320 / Math.max(1, p.lines.length - 1));
    const gradient = ctx.createLinearGradient(x + 50, 0, x + w - 45, 0);
    gradient.addColorStop(0, `rgba(${k.light},0)`); gradient.addColorStop(0.2, `rgba(${k.light},0.16)`); gradient.addColorStop(1, `rgba(${k.light},0)`);
    ctx.fillStyle = gradient; ctx.fillRect(x + 45, first + line * spacing - 34, w - 90, 48);
    ctx.font = api.theme.font('code', { size: 38 }); ctx.textBaseline = 'alphabetic';
    p.lines.forEach((text, i) => {
      ctx.save(); ctx.globalAlpha *= 0.62 + 0.38 * Math.max(0, 1 - Math.abs(i - line));
      ctx.fillStyle = c.muted; ctx.textAlign = 'right'; ctx.fillText(String(i + 1).padStart(2, '0'), x + 80, first + i * spacing);
      ctx.fillStyle = c.ink; ctx.textAlign = 'left'; ctx.fillText(text, x + 125, first + i * spacing, w - 175); ctx.restore();
    });
    api.tracked(p.inputLabel, sx + 40, sy + 152, { size: 38, track: 3, color: c.ink });
    const valueStep = 380 / Math.max(1, p.values.length);
    p.values.forEach((value, i) => {
      api.tracked(String(value), sx + 40 + i * valueStep, sy + 210, { role: 'code', size: 38, color: i === index ? c.accent : c.ink });
    });
    api.tracked(p.resultLabel, sx + 40, sy + 290, { size: 38, track: 3, color: c.ink });
    api.tracked(String(best), sx + 40, sy + 365, { role: 'data', size: 55, color: c.ink });
  }, { x: 960, y: 540 });
  ctx.restore();
  if (end > 0) {
    ctx.save(); ctx.globalAlpha *= end; api.pane(420, 340 + 35 * (1 - end), 1080, 380);
    api.tracked(p.resultLabel, 960, 435 + 35 * (1 - end), { size: 36, track: 4, align: 'center', color: c.structure, progress: end });
    api.tracked(String(Math.max(...p.values)), 960, 610 + 35 * (1 - end), { role: 'headline', size: 130, align: 'center', color: c.ink, progress: end }); ctx.restore();
  }
  api.finish(t);
}
