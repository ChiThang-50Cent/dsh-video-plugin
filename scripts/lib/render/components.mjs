import { drawFormula, measureFormula as formulaSize } from './formula.mjs';
import { createBoard } from './board.mjs';

const clamp = (value) => Math.max(0, Math.min(1, value));
const linear = (value) => clamp(value);
const easeInOut = (value) => { const t = clamp(value); return t * t * (3 - 2 * t); };
const fade = (t, start = 0, duration = 1) => duration <= 0 ? Number(t >= start) : easeInOut((t - start) / duration);
const crossfade = (t, start = 0, duration = 1) => { const incoming = fade(t, start, duration); return { incoming, outgoing: 1 - incoming }; };
const hexRgb = (hex) => { const n = parseInt(String(hex).replace('#', '').slice(0, 6), 16); return `${n >> 16},${(n >> 8) & 255},${n & 255}`; };
const noiseTiles = new WeakMap();

// One seeded 512px noise tile per canvas class, so grain is identical across runs.
function noiseTile(ctx) {
  const Ctor = ctx.canvas.constructor;
  if (noiseTiles.has(Ctor)) return noiseTiles.get(Ctor);
  const size = 512, tile = new Ctor(size, size), g = tile.getContext('2d'), img = g.createImageData(size, size);
  let seed = 7;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = (seed / 2147483647) * 255;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  noiseTiles.set(Ctor, tile);
  return tile;
}

export function createComponents(ctx, options = {}) {
  const theme = options.theme;
  const colors = theme?.colors ?? {};
  const bodyFont = options.bodyFont || theme?.bodyFont || 'sans-serif';
  const frame = options.frame ?? { width: ctx.canvas.width, height: ctx.canvas.height, safe: { top: 0, bottom: 0, left: 0, right: 0 } };
  const { width, height, safe } = frame;
  const cellWidth = (width - safe.left - safe.right) / 6;
  const cellHeight = (height - safe.top - safe.bottom) / 6;
  function anchor(col, row, { span = { cols: 1, rows: 1 } } = {}) {
    const { cols = 1, rows = 1 } = span;
    if (![col, row, cols, rows].every(Number.isInteger) || col < 0 || row < 0 || cols < 1 || rows < 1 || col + cols > 6 || row + rows > 6) {
      throw new RangeError('anchor must fit within the 6×6 grid');
    }
    return { x: safe.left + col * cellWidth, y: safe.top + row * cellHeight, width: cols * cellWidth, height: rows * cellHeight };
  }
  const grid = Array.from({ length: 6 }, (_, row) => Array.from({ length: 6 }, (_, col) => anchor(col, row)));
  const layouts = {
    heroCaption: () => ({ hero: anchor(0, 0, { span: { cols: 6, rows: 5 } }), caption: anchor(0, 5, { span: { cols: 6 } }) }),
    stacked: () => ({ top: anchor(0, 0, { span: { cols: 6, rows: 3 } }), bottom: anchor(0, 3, { span: { cols: 6, rows: 3 } }) }),
    split: () => ({ left: anchor(0, 0, { span: { cols: 3, rows: 6 } }), right: anchor(3, 0, { span: { cols: 3, rows: 6 } }) }),
  };
  // `options.layout` (an array) collects the device-space box of every text, formula and pane drawn, for scripts/check-layout.mjs.
  const layout = options.layout;
  // `parts` (optional boxes of a text's terms) let the layout check judge strokes against glyph groups.
  function record(kind, label, x, y, width, height, alpha = 1, role = null, parts = null) {
    if (!layout || !(width > 0) || !(height > 0)) return;
    const m = ctx.getTransform();
    const device = (bx, by, bw, bh) => {
      const xs = [], ys = [];
      for (const [px, py] of [[bx, by], [bx + bw, by], [bx, by + bh], [bx + bw, by + bh]]) { xs.push(m.a * px + m.c * py + m.e); ys.push(m.b * px + m.d * py + m.f); }
      return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    };
    const scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
    const fontPx = kind === 'text' ? Number(/(\d+(?:\.\d+)?)px/.exec(ctx.font)?.[1]) * scale : null;
    layout.push({ kind, role, label: label == null ? null : String(label), ...device(x, y, width, height), alpha: ctx.globalAlpha * alpha, blurred: (ctx.filter ?? 'none') !== 'none', scale, fontPx: Number.isFinite(fontPx) ? fontPx : null, ...(parts ? { parts: parts.map((p) => device(p.x, p.y, p.width, p.height)) } : {}) });
  }
  function text(value, x, y, settings = {}) {
    const { size = 48, color = colors.ink ?? '#ffffff', font = bodyFont, weight = 'normal', maxWidth = Infinity, lineHeight = size * 1.2 } = settings;
    ctx.save();
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const lines = [];
    for (const paragraph of String(value).split('\n')) {
      let line = '';
      for (const word of paragraph.split(/\s+/)) {
        const candidate = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(candidate).width > maxWidth) { lines.push(line); line = word; }
        else line = candidate;
      }
      lines.push(line);
    }
    let width = 0;
    let top = y;
    let bottom = y;
    lines.forEach((line, i) => {
      const baseline = y + i * lineHeight;
      const metrics = ctx.measureText(line);
      width = Math.max(width, metrics.width);
      top = Math.min(top, baseline - (metrics.actualBoundingBoxAscent || size));
      bottom = Math.max(bottom, baseline + (metrics.actualBoundingBoxDescent || 0));
      ctx.fillText(line, x, baseline);
    });
    record('text', value, x, top, width, bottom - top, 1, 'body');
    ctx.restore();
    return { x, y: top, width, height: bottom - top, baseline: y };
  }
  // `align` (left|center|right) anchors x; `maxWidth` shrinks the size until the formula fits. y is the top edge.
  function formula(tex, x, y, settings = {}) {
    const { align = 'left', maxWidth = Infinity, ...rest } = settings;
    let size = rest.size ?? 48;
    const natural = formulaSize(tex, size).width;
    if (natural > maxWidth) size *= maxWidth / natural;
    const width = formulaSize(tex, size).width;
    const left = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
    const box = drawFormula(ctx, tex, left, y, { bodyFont, color: colors.ink ?? '#ffffff', ...rest, size });
    record('formula', tex, box.x, box.y, box.width, box.height);
    return box;
  }
  const measureFormula = (tex, settings = {}) => formulaSize(tex, settings.size ?? 48);
  // Terms on one shared baseline y, returning each term's box so strikes, highlights and arrows attach to real
  // bounds. A part is a TeX string or { tex, color, alpha }; `gap` separates terms; align/maxWidth act on the row.
  function formulaRow(parts, x, y, settings = {}) {
    const { align = 'left', maxWidth = Infinity, gap: gapSetting, ...rest } = settings;
    const items = parts.map((part) => typeof part === 'string' ? { tex: part } : part);
    const rowWidth = (size, gap) => items.reduce((sum, item) => sum + formulaSize(item.tex, size).width, 0) + gap * Math.max(0, items.length - 1);
    let size = rest.size ?? 48;
    let gap = gapSetting ?? size * 0.22;
    const natural = rowWidth(size, gap);
    if (natural > maxWidth) { gap *= maxWidth / natural; size *= maxWidth / natural; }
    const width = rowWidth(size, gap);
    let cursor = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
    const boxes = items.map((item) => {
      const metrics = formulaSize(item.tex, size);
      ctx.save();
      ctx.globalAlpha *= item.alpha ?? 1;
      const box = formula(item.tex, cursor, y - metrics.ascent, { ...rest, size, ...(item.color ? { color: item.color } : {}) });
      ctx.restore();
      cursor += metrics.width + gap;
      return box;
    });
    const top = Math.min(...boxes.map((box) => box.y)), bottom = Math.max(...boxes.map((box) => box.y + box.height));
    return { x: boxes[0]?.x ?? x, y: top, width, height: bottom - top, baseline: y, parts: boxes };
  }
  function axes(settings = {}) {
    const { x = 0, y = 0, width = 400, height = 300, xMin = -5, xMax = 5, yMin = -3, yMax = 3, xStep = 1, yStep = 1, color = colors.muted ?? '#a5bbda', lineWidth = 2, labels = true, fontSize = 18 } = settings;
    const px = (v) => x + (v - xMin) * width / (xMax - xMin);
    const py = (v) => y + height - (v - yMin) * height / (yMax - yMin);
    const axisX = Math.max(x, Math.min(x + width, px(0)));
    const axisY = Math.max(y, Math.min(y + height, py(0)));
    ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = lineWidth; ctx.font = `${fontSize}px ${bodyFont}`; ctx.textBaseline = 'top'; ctx.textAlign = 'center';
    ctx.beginPath(); ctx.moveTo(x, axisY); ctx.lineTo(x + width, axisY); ctx.moveTo(axisX, y); ctx.lineTo(axisX, y + height);
    if (xStep > 0) for (let i = Math.ceil(xMin / xStep), end = Math.floor(xMax / xStep); i <= end; i++) { const v = i * xStep, p = px(v); ctx.moveTo(p, axisY - 5); ctx.lineTo(p, axisY + 5); if (labels && Math.abs(v) > 1e-10) ctx.fillText(String(Number(v.toPrecision(8))), p, axisY + 8); }
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    if (yStep > 0) for (let i = Math.ceil(yMin / yStep), end = Math.floor(yMax / yStep); i <= end; i++) { const v = i * yStep, p = py(v); ctx.moveTo(axisX - 5, p); ctx.lineTo(axisX + 5, p); if (labels && Math.abs(v) > 1e-10) ctx.fillText(String(Number(v.toPrecision(8))), axisX - 9, p); }
    ctx.stroke(); ctx.restore();
    return { x, y, width, height, mapX: px, mapY: py };
  }
  function plot(fn, settings = {}) {
    const { x = 0, y = 0, width = 400, height = 300, xMin = -5, xMax = 5, yMin = -3, yMax = 3, progress = 1, samples = 200, color = colors.structure ?? '#55e2c1', lineWidth = 4 } = settings;
    const count = Math.max(1, Math.floor(samples));
    const reveal = clamp(progress) * count;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, width, height); ctx.clip(); ctx.strokeStyle = color; ctx.lineWidth = lineWidth; ctx.beginPath();
    let started = false;
    for (let i = 0; i <= Math.ceil(reveal); i++) {
      const at = Math.min(i, reveal) / count;
      const value = fn(xMin + at * (xMax - xMin));
      if (!Number.isFinite(value)) { started = false; continue; }
      const sx = x + at * width, sy = y + height - (value - yMin) * height / (yMax - yMin);
      if (started) ctx.lineTo(sx, sy); else { ctx.moveTo(sx, sy); started = true; }
    }
    ctx.stroke(); ctx.restore();
    return { x, y, width, height };
  }
  function arrow(x1, y1, x2, y2, settings = {}) {
    const { color = colors.ink ?? '#ffffff', lineWidth = 3, headSize = 14 } = settings;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = lineWidth; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.moveTo(x2 - headSize * Math.cos(angle - Math.PI / 6), y2 - headSize * Math.sin(angle - Math.PI / 6)); ctx.lineTo(x2, y2); ctx.lineTo(x2 - headSize * Math.cos(angle + Math.PI / 6), y2 - headSize * Math.sin(angle + Math.PI / 6)); ctx.stroke(); ctx.restore();
  }
  function highlight(x, y, width, height, settings = {}) {
    ctx.save(); ctx.strokeStyle = settings.color || colors.accent || '#ffcc66'; ctx.lineWidth = settings.lineWidth || 3; ctx.strokeRect(x, y, width, height); ctx.restore();
    return { x, y, width, height };
  }
  const tokens = theme?.tokens ?? {};
  const size = () => ({ width: ctx.canvas.width, height: ctx.canvas.height });
  // Soft additive pool of light; colour defaults to the style's key light.
  function light(x, y, radius, settings = {}) {
    const { color = tokens.light ?? hexRgb(colors.accent ?? '#ffffff'), alpha = 0.15 } = settings;
    const rgb = color.startsWith('#') ? hexRgb(color) : color;
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, `rgba(${rgb},${alpha})`); g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = g; ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2); ctx.restore();
  }
  // Scene backdrop from the style: flat background, or `tokens.backdrop: "studio"` (vertical falloff plus overhead key light).
  function backdrop() {
    const { width, height } = size();
    ctx.save();
    if (tokens.backdrop === 'studio') {
      const g = ctx.createLinearGradient(0, 0, 0, height);
      g.addColorStop(0, colors.panel ?? colors.background ?? '#000'); g.addColorStop(1, colors.background ?? '#000');
      ctx.fillStyle = g; ctx.fillRect(0, 0, width, height);
      light(width / 2, -height * 0.11, height * 1.1, { alpha: tokens.keyLight ?? 0.13 });
    } else {
      ctx.fillStyle = colors.background ?? '#000'; ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();
  }
  // Draw `paint()` twice: a blurred additive copy underneath, then the sharp copy.
  function bloom(paint, settings = {}) {
    const { blur = 18, strength = 0.8 } = settings;
    ctx.save(); ctx.filter = `blur(${blur}px)`; ctx.globalAlpha *= strength; ctx.globalCompositeOperation = 'screen'; paint(); ctx.restore();
    ctx.save(); paint(); ctx.restore();
  }
  // Depth of field: `amount` is the blur radius in pixels for whatever `paint()` draws.
  function defocus(amount, paint) {
    ctx.save(); if (amount > 0.3) ctx.filter = `blur(${amount.toFixed(1)}px)`; paint(); ctx.restore();
  }
  // Style surface. With `tokens.paneAlpha` it is frosted glass (lit top edge, soft shadow); otherwise a solid panel.
  function pane(x, y, width, height, settings = {}) {
    const { blur = 0, alpha = 1, radius = tokens.radius ?? 16 } = settings;
    ctx.save();
    ctx.globalAlpha *= alpha;
    if (blur > 0.3) ctx.filter = `blur(${blur.toFixed(1)}px)`;
    ctx.beginPath(); ctx.roundRect(x, y, width, height, radius);
    if (tokens.paneAlpha == null) {
      ctx.fillStyle = colors.panel ?? '#222'; ctx.fill();
    } else {
      const edgeAlpha = tokens.paneEdge ?? 0.2, lit = tokens.light ?? '255,255,255';
      ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 70; ctx.shadowOffsetY = 30;
      ctx.fillStyle = `rgba(255,255,255,${tokens.paneAlpha})`; ctx.fill();
      ctx.shadowColor = 'transparent';
      const body = ctx.createLinearGradient(0, y, 0, y + height);
      body.addColorStop(0, `rgba(${lit},0.10)`); body.addColorStop(0.35, 'rgba(255,255,255,0.02)'); body.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = body; ctx.fill();
      const edge = ctx.createLinearGradient(0, y, 0, y + height);
      edge.addColorStop(0, `rgba(255,255,255,${edgeAlpha * 2.2})`); edge.addColorStop(0.25, `rgba(255,255,255,${edgeAlpha * 0.6})`); edge.addColorStop(1, `rgba(255,255,255,${edgeAlpha * 0.25})`);
      ctx.strokeStyle = edge; ctx.lineWidth = 1.5; ctx.stroke();
    }
    ctx.restore();
    record('pane', null, x, y, width, height, alpha);
    return { x, y, width, height };
  }
  // Push whatever `paint()` draws `level` steps back in depth around (x, y): scale, blur and dimming
  // from `motion.recedeScale`/`motion.recedeBlur`. Fractional levels animate; level 0 draws unchanged.
  function recede(level, paint, settings = {}) {
    const { width, height } = size();
    const { x = width / 2, y = height / 2 } = settings;
    const motion = theme?.motion ?? {}, first = motion.recedeScale ?? 0.62, blurStep = motion.recedeBlur ?? 6;
    const near = Math.min(Math.max(level, 0), 1), far = Math.max(level - 1, 0);
    const scale = (1 + (first - 1) * near) * Math.pow(0.86, far);
    const blur = blurStep * near + 3 * far;
    ctx.save();
    ctx.globalAlpha *= Math.pow(0.7, Math.max(level, 0));
    ctx.translate(x, y); ctx.scale(scale, scale); ctx.translate(-x, -y);
    if (blur > 0.3) ctx.filter = `blur(${blur.toFixed(1)}px)`;
    paint();
    ctx.restore();
  }
  // Letter-spaced text in a typography role; `progress` reveals glyphs left to right.
  function tracked(value, x, y, settings = {}) {
    const { role = 'label', size: fontSize, weight, style, track = 0, align = 'left', progress = 1, color = colors.ink ?? '#ffffff' } = settings;
    const overrides = Object.fromEntries(Object.entries({ size: fontSize, weight, style }).filter(([, v]) => v != null));
    ctx.save();
    ctx.font = theme?.font ? theme.font(role, overrides) : `${fontSize ?? 32}px ${bodyFont}`;
    ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    const glyphs = [...String(value).normalize('NFC')];
    const widths = glyphs.map((g) => ctx.measureText(g).width);
    const width = widths.reduce((a, b) => a + b, 0) + track * Math.max(0, glyphs.length - 1);
    let cx = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
    const left = cx;
    glyphs.forEach((g, i) => {
      const a = clamp(progress * 1.4 - (i / glyphs.length) * 0.4);
      const shown = 1 - Math.pow(1 - a, 3);
      ctx.save(); ctx.globalAlpha *= shown; ctx.fillText(g, cx, y + (1 - shown) * 6); ctx.restore();
      cx += widths[i] + track;
    });
    const metrics = ctx.measureText(glyphs.join(''));
    const ascent = metrics.actualBoundingBoxAscent || 0, descent = metrics.actualBoundingBoxDescent || 0;
    if (progress > 0.3) record('text', value, left, y - ascent, width, ascent + descent, 1, role);
    ctx.restore();
    return { x: left, y, width, baseline: y };
  }
  // Last call of every frame: vignette (`tokens.vignette`) and film grain (`tokens.grain`) seeded by frame time.
  function finish(t, settings = {}) {
    const { width, height } = size();
    const vignette = settings.vignette ?? tokens.vignette ?? 0, grain = settings.grain ?? tokens.grain ?? 0;
    if (vignette > 0) {
      const g = ctx.createRadialGradient(width / 2, height / 2, height * 0.35, width / 2, height / 2, height);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${vignette})`);
      ctx.save(); ctx.fillStyle = g; ctx.fillRect(0, 0, width, height); ctx.restore();
    }
    if (grain > 0) {
      const tile = noiseTile(ctx), frame = Math.floor(t * 24), ox = (frame * 197) % 512, oy = (frame * 331) % 512;
      ctx.save(); ctx.globalAlpha = grain; ctx.globalCompositeOperation = 'overlay';
      for (let gx = -ox; gx < width; gx += 512) for (let gy = -oy; gy < height; gy += 512) ctx.drawImage(tile, gx, gy);
      ctx.restore();
    }
  }
  // Data mark in the style: translucent lit-glass fill with a bright rim. `tone` is a theme colour name or
  // hex; 'accent' marks the one thing the beat is about and gets a soft bloom.
  function glassBlock(x, y, width, height, settings = {}) {
    const { tone = 'structure', alpha = 1, radius = Math.min((tokens.radius ?? 16) * 0.3, width / 2, height / 2) } = settings;
    if (!(width > 0) || !(height > 0) || !(alpha > 0)) return { x, y, width, height };
    const accent = tone === 'accent', rgb = hexRgb(colors[tone] ?? tone), fill = accent ? 0.78 : 0.3;
    const paint = () => {
      ctx.beginPath(); ctx.roundRect(x, y, width, height, radius);
      const body = ctx.createLinearGradient(0, y, 0, y + height);
      body.addColorStop(0, `rgba(${rgb},${Math.min(1, fill * 1.3)})`); body.addColorStop(1, `rgba(${rgb},${fill * 0.7})`);
      ctx.fillStyle = body; ctx.fill();
      const rim = ctx.createLinearGradient(0, y, 0, y + height);
      rim.addColorStop(0, `rgba(255,255,255,${accent ? 0.6 : 0.42})`); rim.addColorStop(1, 'rgba(255,255,255,0.08)');
      ctx.strokeStyle = rim; ctx.lineWidth = 1.5; ctx.stroke();
    };
    ctx.save(); ctx.globalAlpha *= alpha;
    if (accent) bloom(paint, { blur: 16, strength: 0.4 }); else paint();
    ctx.restore();
    return { x, y, width, height };
  }
  const marked = (highlight) => new Set([highlight].flat().filter((i) => i != null));
  // Bars on a shared baseline inside the box (x, y, width, height). `progress` 0..1 grows them left to right;
  // `highlight` (index or indices) takes the accent; `labels` writes each value above its bar in the data role.
  function bars(values, settings = {}) {
    const { x = 0, y = 0, width = 800, height = 400, max = Math.max(1e-9, ...values), gap = 0.28, progress = 1, highlight = [], labels = false, labelSize = 32, tone = 'structure', format = (v) => String(v) } = settings;
    const lit = marked(highlight), n = values.length, step = width / Math.max(1, n), barWidth = step * (1 - gap);
    return values.map((value, i) => {
      const grow = easeInOut(progress * n - i), h = height * Math.max(0, value) / max * grow;
      const bx = x + i * step + (step - barWidth) / 2, by = y + height - h;
      glassBlock(bx, by, barWidth, h, { tone: lit.has(i) ? 'accent' : tone });
      const shown = clamp((grow - 0.75) / 0.25);
      if (labels && shown > 0) {
        ctx.save(); ctx.globalAlpha *= shown;
        tracked(format(value), bx + barWidth / 2, by - labelSize * 0.45, { role: 'data', size: labelSize, align: 'center', color: lit.has(i) ? colors.accent : colors.ink });
        ctx.restore();
      }
      return { x: bx, y: by, width: barWidth, height: h, value };
    });
  }
  // Columns of unit cells: column i holds columns[i] cells. `origin: 'bottom'` stacks up from baseline y;
  // 'top' hangs cells down from y (a flipped copy that completes a staircase into a rectangle). `progress`
  // reveals columns left to right; `highlight` columns take the accent. Returns each column's box.
  function unitBlocks(columns, settings = {}) {
    const { x = 0, y = 0, unit = 24, gap = Math.max(1, unit * 0.12), columnGap = unit * 0.35, origin = 'bottom', progress = 1, highlight = [], tone = 'structure' } = settings;
    const lit = marked(highlight), n = columns.length;
    return columns.map((count, i) => {
      const shown = Math.round(count * easeInOut(progress * n - i));
      const cx = x + i * (unit + columnGap);
      for (let k = 0; k < shown; k++) {
        const cy = origin === 'top' ? y + k * unit : y - (k + 1) * unit;
        glassBlock(cx, cy + gap / 2, unit, unit - gap, { tone: lit.has(i) ? 'accent' : tone });
      }
      const h = shown * unit;
      return { x: cx, y: origin === 'top' ? y : y - h, width: unit, height: h, count: shown };
    });
  }
  // Round tokens (coins, people, days) in a grid filled row by row from (x, y). `progress` 0..1 drops them in;
  // `highlight` indices take the accent. Returns the grid box.
  function counters(count, settings = {}) {
    const { x = 0, y = 0, radius = 14, columns = 10, gap = radius * 0.6, progress = 1, highlight = [], tone = 'accent' } = settings;
    const lit = marked(highlight), pitch = radius * 2 + gap, visible = Math.round(count * clamp(progress));
    for (let i = 0; i < visible; i++) {
      const cx = x + radius + (i % columns) * pitch, cy = y + radius + Math.floor(i / columns) * pitch;
      const settle = clamp((progress * count - i) / 2), drop = (1 - easeInOut(settle)) * radius * 1.5;
      const rgb = hexRgb(colors[lit.has(i) ? 'accent' : tone] ?? tone);
      ctx.save(); ctx.globalAlpha *= 0.4 + 0.6 * settle;
      ctx.beginPath(); ctx.arc(cx, cy - drop, radius, 0, Math.PI * 2);
      const body = ctx.createRadialGradient(cx - radius * 0.35, cy - drop - radius * 0.35, radius * 0.1, cx, cy - drop, radius);
      body.addColorStop(0, `rgba(${rgb},0.95)`); body.addColorStop(1, `rgba(${rgb},0.55)`);
      ctx.fillStyle = body; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.restore();
    }
    const rows = Math.ceil(count / columns);
    return { x, y, width: Math.min(count, columns) * pitch - gap, height: rows * pitch - gap };
  }
  // Horizontal number line from min to max with ticks every `step` (labels every `labelEvery` ticks, data role)
  // and `marks` [{ value, label, tone }] as glowing dots with a label above. `progress` draws it left to right.
  function numberLine(settings = {}) {
    const { x = 0, y = 0, width = 1000, min = 0, max = 10, step = 1, labelEvery = 1, labels = true, labelSize = 26, marks = [], progress = 1, color = colors.muted ?? '#8a8f98' } = settings;
    const mapX = (v) => x + (v - min) * width / (max - min), end = x + width * clamp(progress);
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(end, y); ctx.stroke(); ctx.restore();
    const ticks = Math.floor((max - min) / step + 1e-9);
    for (let i = 0; i <= ticks; i++) {
      const v = min + i * step, px = mapX(v);
      if (px > end + 0.5) break;
      ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px, y - 8); ctx.lineTo(px, y + 8); ctx.stroke(); ctx.restore();
      if (labels && i % labelEvery === 0) tracked(String(Number(v.toPrecision(10))), px, y + 16 + labelSize, { role: 'data', size: labelSize, align: 'center', color });
    }
    for (const mark of marks) {
      const px = mapX(mark.value);
      if (px > end + 0.5) continue;
      const rgb = hexRgb(colors[mark.tone ?? 'accent'] ?? mark.tone);
      bloom(() => { ctx.beginPath(); ctx.arc(px, y, 9, 0, Math.PI * 2); ctx.fillStyle = `rgb(${rgb})`; ctx.fill(); }, { blur: 14, strength: 0.6 });
      if (mark.label != null) tracked(String(mark.label), px, y - 26, { role: 'data', size: mark.labelSize ?? labelSize + 6, align: 'center', color: `rgb(${rgb})` });
    }
    return { x, y, width, mapX };
  }
  // Ease between two numbers, or arrays/objects of numbers, at progress 0..1 (moves, morphs, counters).
  function tween(from, to, progress, easing = easeInOut) {
    const k = easing(progress);
    if (typeof from === 'number') return from + (to - from) * k;
    if (Array.isArray(from)) return from.map((value, i) => tween(value, to[i], progress, easing));
    return Object.fromEntries(Object.keys(from).map((key) => [key, tween(from[key], to[key], progress, easing)]));
  }
  const board = createBoard(ctx, { theme, record, frame, bodyFont, withoutShapes: options.withoutShapes });
  return { easing: { linear, easeInOut }, fade, crossfade, text, formula, formulaRow, measureFormula, axes, plot, arrow, highlight, light, backdrop, bloom, defocus, pane, recede, tracked, finish, glassBlock, bars, unitBlocks, counters, numberLine, tween, grid, anchor, layouts, theme, board };
}
