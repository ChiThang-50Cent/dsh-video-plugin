// Blackboard primitives (`api.board`): math text, equation steps, term morphs, in-place derivations,
// emphasis, arrows, axes, plots, number lines, tables and counting marks, all sized from the style's
// typography roles, coloured from its tokens and animated with one motion grammar. Motion follows Manim's
// conventions: `smooth` timing, draw-on strokes, writing left to right with a lag, fade-in with a short
// shift and terms that travel between expressions. A style whose `tokens.mathEngine` is "tex" sets every
// math term in TeX (MathJax, Computer Modern) instead of the body font; labels stay in the body font.

import { drawFormula, measureFormula } from './formula.mjs';

const clamp = (v) => Math.max(0, Math.min(1, v));
const sigmoid = (v) => 1 / (1 + Math.exp(-v));
const SMOOTH_EDGE = sigmoid(-5);
// Manim's `smooth` (inflection 10): slower start and end than smoothstep.
export const smooth = (p) => clamp((sigmoid(10 * (clamp(p) - 0.5)) - SMOOTH_EDGE) / (1 - 2 * SMOOTH_EDGE));
const FUNCTIONS = new Set(['sin', 'cos', 'tan', 'cot', 'log', 'ln', 'lim', 'exp', 'max', 'min', 'mod', 'gcd', 'lcm']);
const SUP_DIGITS = /^[0-9]+$/;

function normalizeMath(spec) {
  return String(spec).normalize('NFC')
    .replace(/<=/g, '≤').replace(/>=/g, '≥').replace(/!=/g, '≠')
    .replace(/\*/g, '×').replace(/-/g, '−');
}

// Words of two or more Latin letters (Vietnamese included; not Greek, ×, ÷) set upright in TeX.
const WORD = /[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u1E00-\u1EFF]{2,}/g;
// One space-separated term of a math spec as TeX: words upright (\sin for function names), TeX's
// special characters escaped, `√x` as a root over its operand, a decimal comma kept tight, `^`/`_`
// scripts passed through.
function texOf(term) {
  return term
    .replace(/[%#&$]/g, (c) => `\\${c}`)
    .replace(WORD, (word) => (FUNCTIONS.has(word) ? `\\${word} ` : `\\text{${word}}`))
    .replace(/√(\{[^}]*\}|\d+(?:[.,]\d+)?|[A-Za-z])/g, (_, operand) => `\\sqrt{${operand.replace(/^\{|\}$/g, '')}}`)
    .replace(/(\d),(?=\d)/g, '$1{,}');
}

function mixColor(a, b, p) {
  const rgb = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  if (a === b || !/^#[0-9a-f]{6}$/i.test(a) || !/^#[0-9a-f]{6}$/i.test(b)) return p < 0.5 ? a : b;
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * p).toString(16).padStart(2, '0')).join('')}`;
}

// Split a math spec into styled runs. `^x`, `^{..}` raise and `_x`, `_{..}` lower a run; single Latin
// letters are italic variables; numbers, operators, function names and words stay upright.
function mathRuns(spec) {
  const text = normalizeMath(spec);
  const runs = [];
  const push = (value, script) => {
    for (const token of value.match(/[A-Za-z]+|[^A-Za-z]+/g) ?? []) {
      const variable = /^[A-Za-z]$/.test(token) && !FUNCTIONS.has(token);
      runs.push({ text: token, role: variable ? 'math' : 'data', script });
    }
  };
  let i = 0, plain = '';
  while (i < text.length) {
    const ch = text[i];
    if ((ch === '^' || ch === '_') && i + 1 < text.length) {
      if (plain) { push(plain, null); plain = ''; }
      let body;
      if (text[i + 1] === '{') {
        const end = text.indexOf('}', i + 2);
        body = text.slice(i + 2, end < 0 ? text.length : end);
        i = end < 0 ? text.length : end + 1;
      } else {
        const rest = text.slice(i + 1);
        body = rest.match(/^[0-9]+/)?.[0] ?? [...rest][0];
        i += 1 + body.length;
      }
      push(body, ch === '^' ? 'sup' : 'sub');
      continue;
    }
    plain += ch;
    i += 1;
  }
  if (plain) push(plain, null);
  return runs;
}

export function createBoard(ctx, options) {
  const { theme, record, frame, bodyFont = theme?.bodyFont ?? 'sans-serif', withoutShapes = (fn) => fn } = options;
  const colors = theme?.colors ?? {};
  const type = theme?.typography ?? {};
  const tokens = theme?.tokens ?? {};
  const unit = Math.min(frame.width, frame.height) / 1080;
  // Spacing scale in Manim frame units (frame height = 8 units): small, medium-small, medium-large, large.
  const [SMALL, MED_SMALL, MED_LARGE, LARGE] = (tokens.buff ?? [14, 34, 68, 135]).map((v) => v * unit);
  const lineWidth = (tokens.lineWidth ?? 2.5) * unit;
  const axisWidth = (tokens.axisWidth ?? lineWidth / unit) * unit;
  const accentWidth = (tokens.accentWidth ?? 3) * unit;
  const [headLength, headWidth] = (tokens.arrowHead ?? [14, 8]).map((v) => v * unit);
  const pointRadius = (tokens.pointRadius ?? 6) * unit;
  const sizeOf = (role) => (type[role]?.size ?? type.body?.size ?? 44) * unit;
  const tone = (value, fallback) => (value == null ? fallback : colors[value] ?? value);
  const font = (role, size) => (theme?.font ? theme.font(role, { size }) : `${size}px sans-serif`);
  const texEngine = tokens.mathEngine === 'tex';
  // TeX glyphs are filled outlines; the layout checker judges them as the text boxes recorded below, not as shapes.
  const inkTex = withoutShapes((tex, x, top, size, color) => drawFormula(ctx, tex, x, top, { size, color, bodyFont }));
  const self = {};

  // ---- timing --------------------------------------------------------------------------------------
  /** Progress 0..1 of an action that starts at `start` and runs `duration` seconds, eased by `smooth`. */
  function phase(t, start, duration = 1) {
    return duration <= 0 ? Number(t >= start) : smooth((t - start) / duration);
  }
  /** Per-item progress for `count` items sharing one action, each delayed by `lag` of the run time. */
  function stagger(t, start, count, settings = {}) {
    const { duration = 1, lag = 0.2 } = settings;
    if (count <= 0) return [];
    const span = duration / (1 + lag * (count - 1));
    return Array.from({ length: count }, (_, i) => phase(t, start + i * lag * span, span));
  }
  /** 0 → 1 → 0 over `duration` (Manim's there_and_back): pulses, indications. */
  function pulse(t, start, duration = 1) {
    const p = clamp((t - start) / duration);
    return smooth(p < 0.5 ? p * 2 : 2 - p * 2);
  }
  /** Fade in with a short travel: `{ alpha, dx, dy }` to apply to what enters. */
  function enter(t, start, settings = {}) {
    const { duration = 0.6, dx = 0, dy = MED_SMALL * 0.6 } = settings;
    const p = phase(t, start, duration);
    return { alpha: p, dx: (1 - p) * dx, dy: (1 - p) * dy };
  }
  /** Fade out with a short travel. */
  function exit(t, start, settings = {}) {
    const { duration = 0.5, dx = 0, dy = -MED_SMALL * 0.4 } = settings;
    const p = phase(t, start, duration);
    return { alpha: 1 - p, dx: p * dx, dy: p * dy };
  }

  // ---- text and math -------------------------------------------------------------------------------
  // Lay out runs into glyphs with pen positions (prefix widths keep the font's kerning).
  // Math spacing: a space is at least `space` × size wide, so a ring or arrow fits between terms.
  function layoutRuns(runs, size, space = 0.36) {
    const glyphs = [];
    let x = 0;
    for (const run of runs) {
      const scale = run.script ? 0.6 : 1;
      const runSize = size * scale;
      const rise = run.script === 'sup' ? -0.42 * size : run.script === 'sub' ? 0.2 * size : 0;
      ctx.font = font(run.role, runSize);
      let prefix = '', extra = 0;
      for (const ch of run.text) {
        const left = ctx.measureText(prefix).width + extra;
        prefix += ch;
        let width = ctx.measureText(prefix).width + extra - left;
        if (ch === ' ' && width < space * size) { extra += space * size - width; width = space * size; }
        glyphs.push({ ch, role: run.role, size: runSize, x: x + left, width, rise });
      }
      x += ctx.measureText(run.text).width + extra;
    }
    return { glyphs, width: x };
  }
  // A math spec as glyphs. With the TeX engine each space-separated term is one glyph set by MathJax
  // (`tex`, its own ascent and descent); each space between terms is 0.3 × size wide. A term that is
  // only a word is set as text: MathJax measures letters outside its fonts (Vietnamese diacritics)
  // wider than the fallback font draws them, which left wide holes around words such as "tài sản".
  function layoutMath(spec, size) {
    if (!texEngine) return layoutRuns(mathRuns(spec), size);
    const glyphs = [];
    let x = 0;
    for (const piece of normalizeMath(spec).trim().split(/( +)/).filter(Boolean)) {
      if (piece[0] === ' ') {
        const width = size * 0.3 * piece.length;
        glyphs.push({ ch: ' ', role: 'data', size, x, width, rise: 0 });
        x += width;
        continue;
      }
      if (/^\p{L}{2,}$/u.test(piece) && !FUNCTIONS.has(piece)) {
        const run = layoutRuns([{ text: piece, role: 'data', script: null }], size);
        for (const g of run.glyphs) glyphs.push({ ...g, x: x + g.x });
        x += run.width;
        continue;
      }
      const tex = texOf(piece);
      const m = measureFormula(tex, size);
      glyphs.push({ ch: mathRuns(piece).map((run) => run.text).join(''), tex, role: 'data', size, x, width: m.width, rise: 0, ascent: m.ascent, descent: m.height - m.ascent });
      x += m.width;
    }
    return { glyphs, width: x };
  }
  // Text of a glyph run and, for each of its characters, the glyph it belongs to (a TeX glyph is a whole term).
  function charsOf(glyphs) {
    let text = '';
    const owner = [];
    glyphs.forEach((g, i) => { for (const ch of g.ch) { text += ch; owner.push(i); } });
    return { text, owner };
  }
  // Colour of each glyph: `tones` maps a term (as written in the spec) to a colour token for that term.
  function paint(glyphs, base, tones) {
    const keys = Object.entries(tones ?? {}).map(([term, value]) => [mathRuns(term).map((run) => run.text).join(''), tone(value, base)]);
    if (!keys.length) return () => base;
    const colorsOf = [];
    let start = 0;
    glyphs.forEach((g, i) => {
      if (g.ch !== ' ' && i < glyphs.length - 1 && glyphs[i + 1].ch !== ' ') return;
      const end = g.ch === ' ' ? i : i + 1;
      const text = glyphs.slice(start, end).map((item) => item.ch).join('');
      const found = keys.find(([term]) => term === text)?.[1] ?? base;
      for (let k = start; k < end; k++) colorsOf[k] = found;
      if (g.ch === ' ') colorsOf[i] = base;
      start = i + 1;
    });
    return (i) => colorsOf[i] ?? base;
  }
  function metricsFor(size) {
    ctx.font = font('data', size);
    const m = ctx.measureText('0Ag(');
    return { ascent: m.actualBoundingBoxAscent || size * 0.75, descent: m.actualBoundingBoxDescent || size * 0.25 };
  }
  function place(glyphs, width, x, y, align, size) {
    const left = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
    const { ascent, descent } = metricsFor(size);
    const top = y - ascent - (glyphs.some((g) => g.rise < 0) ? size * 0.2 : 0);
    const bottom = y + descent;
    return { left, top, bottom };
  }
  function boxOf(glyphs, left, y, size) {
    const { ascent, descent } = metricsFor(size);
    if (!glyphs.length) return { x: left, y: y - ascent, width: 0, height: ascent + descent };
    const x0 = left + Math.min(...glyphs.map((g) => g.x)), x1 = left + Math.max(...glyphs.map((g) => g.x + g.width));
    const y0 = Math.min(...glyphs.map((g) => y + g.rise - (g.ascent ?? ascent * (g.size / size))));
    const y1 = Math.max(...glyphs.map((g) => y + g.rise + (g.descent ?? descent * (g.size / size))));
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  }
  // `color` is one colour or a function of the glyph index.
  function drawGlyphs(glyphs, left, y, color, alphaAt, liftAt) {
    const colorAt = typeof color === 'function' ? color : () => color;
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    glyphs.forEach((g, i) => {
      const a = alphaAt(i);
      if (a <= 0.002 || g.ch === ' ') return;
      ctx.save();
      ctx.globalAlpha *= a;
      const baseline = y + g.rise + liftAt(i);
      if (g.tex) inkTex(g.tex, left + g.x, baseline - g.ascent, g.size, colorAt(i));
      else {
        ctx.fillStyle = colorAt(i);
        ctx.font = font(g.role, g.size);
        ctx.fillText(g.ch, left + g.x, baseline);
      }
      ctx.restore();
    });
    ctx.restore();
  }
  // Written reveal: glyph i fades in and rises inside its own window; windows start across the first 60%.
  const writeAlpha = (progress, count) => (i) => smooth((clamp(progress) - (0.6 * i) / Math.max(1, count)) / 0.4);
  const writeLift = (progress, count, size) => (i) => (1 - writeAlpha(progress, count)(i)) * size * 0.12;
  function finder(glyphs, left, y, size) {
    const { text, owner } = charsOf(glyphs);
    return (part, nth = 0) => {
      const needle = mathRuns(part).map((run) => run.text).join('');
      let from = -1;
      for (let k = 0; k <= nth; k++) { from = text.indexOf(needle, from + 1); if (from < 0) return null; }
      const first = owner[from], last = owner[from + needle.length - 1];
      return boxOf(glyphs.slice(first, last + 1), left, y, size);
    };
  }
  // Boxes of the space-separated terms, so the layout check can tell a ring around a term from one through it.
  function termBoxes(glyphs, left, y, size) {
    const terms = [];
    let current = [];
    for (const g of [...glyphs, { ch: ' ' }]) {
      if (g.ch === ' ') { if (current.length) terms.push(boxOf(current, left, y, size)); current = []; } else current.push(g);
    }
    return terms;
  }

  /**
   * Math or a short expression on baseline y. Single Latin letters are italic variables; `^2`, `^{n+1}`
   * and `_0` set scripts; `-` becomes a minus sign and `*` a times sign. `progress` writes it left to
   * right. `tones` colours terms by meaning ({ '(-1)': 'secondary', '1': 'accent' }). Returns its box,
   * `baseline` and `find(part, nth)` for the box of a sub-expression.
   */
  function math(spec, x, y, settings = {}) {
    const { role = 'data', size: sizeSetting, scale = 1, align = 'left', color, tones, progress = 1, alpha = 1 } = settings;
    const size = (sizeSetting != null ? sizeSetting * unit : sizeOf(role)) * scale;
    const { glyphs, width } = layoutMath(spec, size);
    const { left } = place(glyphs, width, x, y, align, size);
    const box = boxOf(glyphs, left, y, size);
    if (progress > 0 && alpha > 0) {
      ctx.save();
      ctx.globalAlpha *= alpha;
      drawGlyphs(glyphs, left, y, paint(glyphs, tone(color, colors.ink ?? '#fff'), tones), writeAlpha(progress, glyphs.length), writeLift(progress, glyphs.length, size));
      ctx.font = font('data', size);
      if (progress > 0.3) record('text', normalizeMath(spec), box.x, box.y, box.width, box.height, 1, role, termBoxes(glyphs, left, y, size));
      ctx.restore();
    }
    return { ...box, baseline: y, size, find: finder(glyphs, left, y, size) };
  }

  /** Plain words (no italics) in a typography role, `muted` unless a colour is given. */
  function label(value, x, y, settings = {}) {
    const { role = 'label', size: sizeSetting, align = 'left', color = 'muted', progress = 1, alpha = 1 } = settings;
    const size = sizeSetting != null ? sizeSetting * unit : sizeOf(role);
    const { glyphs, width } = layoutRuns([{ text: String(value).normalize('NFC'), role, script: null }], size, 0);
    const { left } = place(glyphs, width, x, y, align, size);
    const box = boxOf(glyphs, left, y, size);
    if (progress > 0 && alpha > 0) {
      ctx.save();
      ctx.globalAlpha *= alpha;
      drawGlyphs(glyphs, left, y, tone(color, colors.muted), writeAlpha(progress, glyphs.length), writeLift(progress, glyphs.length, size));
      ctx.font = font(role, size);
      if (progress > 0.3) record('text', String(value), box.x, box.y, box.width, box.height, 1, role);
      ctx.restore();
    }
    return { ...box, baseline: y, size };
  }

  /**
   * An equation chain: one expression per line, aligned on their first `=` (or `align` text), rows
   * `pitch` × size apart. `progress` is a number (lines written one after another) or one value per line.
   * Lines other than `focus` are muted once a later line exists; `tones` colour the focused line's terms.
   * Returns each line's math box.
   */
  function steps(lines, settings = {}) {
    const { x = frame.width / 2, y = frame.height / 2, role = 'data', scale = 1, pitch = 1.5, align = '=', progress = 1, focus = null, color, tones, alpha = 1 } = settings;
    const size = sizeOf(role) * scale;
    const laid = lines.map((line) => {
      const { glyphs, width } = layoutMath(line, size);
      const { text, owner } = charsOf(glyphs);
      const at = text.indexOf(normalizeMath(align));
      const anchor = at >= 0 ? glyphs[owner[at]].x : width / 2;
      return { anchor, width };
    });
    const each = Array.isArray(progress) ? progress : lines.map((_, i) => clamp(progress * lines.length - i));
    const lastShown = each.reduce((last, p, i) => (p > 0 ? i : last), -1);
    return lines.map((line, i) => {
      const left = x - laid[i].anchor;
      const muted = focus == null ? i < lastShown : i !== focus;
      return math(line, left, y + i * pitch * size, { role, size: size / unit, progress: each[i], color: muted ? 'muted' : color, tones: muted ? undefined : tones, alpha });
    });
  }

  /**
   * Move between two expressions: terms (space-separated tokens) present in both travel to their new
   * place along a shallow arc, the rest fade out early or in late. `keyMap` pairs differing terms
   * ({ '+': '−' } lets a plus become a minus as it moves). `tones` colour the incoming terms and
   * `fromTones` (default `tones`) the outgoing ones; a travelling term blends between the two.
   * Returns the box of the incoming expression.
   */
  function morph(fromSpec, toSpec, progress, settings = {}) {
    const { x = frame.width / 2, y = frame.height / 2, role = 'data', scale = 1, align = 'center', color, tones, fromTones = tones, keyMap = {}, alpha = 1 } = settings;
    const size = sizeOf(role) * scale;
    const p = smooth(progress);
    const tokenize = (spec) => {
      const { glyphs, width } = layoutMath(spec, size);
      const { left } = place(glyphs, width, x, y, align, size);
      const tokens = [];
      let current = null;
      glyphs.forEach((g) => {
        if (g.ch === ' ') { current = null; return; }
        if (!current) tokens.push(current = { glyphs: [], text: '' });
        current.glyphs.push(g);
        current.text += g.ch;
      });
      return { tokens, left, spec };
    };
    const from = tokenize(fromSpec), to = tokenize(toSpec);
    const used = new Set();
    const pairs = to.tokens.map((token) => {
      const key = (text) => normalizeMath(keyMap[text] ?? text);
      const index = from.tokens.findIndex((candidate, i) => !used.has(i) && (candidate.text === token.text || key(candidate.text) === token.text));
      if (index >= 0) used.add(index);
      return index;
    });
    const ink = tone(color, colors.ink ?? '#fff');
    const toneOf = (map, text) => tone(Object.entries(map ?? {}).find(([term]) => mathRuns(term).map((run) => run.text).join('') === text)?.[1], ink);
    ctx.save();
    ctx.globalAlpha *= alpha;
    from.tokens.forEach((token, i) => {
      if (used.has(i)) return;
      const a = 1 - smooth(progress * 2);
      drawGlyphs(token.glyphs, from.left, y, toneOf(fromTones, token.text), () => a, () => 0);
    });
    // A term that changes order with another travels over it on an arc a line high; the shorter mover of
    // each crossing pair stays on the baseline, so the two never meet.
    const moves = to.tokens.map((token, j) => pairs[j] < 0 ? null : {
      sx: from.left + from.tokens[pairs[j]].glyphs[0].x,
      tx: to.left + token.glyphs[0].x,
    });
    const arcs = moves.map((move, j) => move && moves.some((other, k) => other && k !== j
      && Math.sign(other.sx - move.sx) !== Math.sign(other.tx - move.tx)
      && Math.abs(move.tx - move.sx) > Math.abs(other.tx - other.sx)));
    to.tokens.forEach((token, j) => {
      const i = pairs[j];
      if (i < 0) {
        const a = smooth(progress * 2 - 1);
        drawGlyphs(token.glyphs, to.left, y, toneOf(tones, token.text), () => a, () => (1 - a) * size * 0.12);
        return;
      }
      const source = from.tokens[i];
      const { sx, tx } = moves[j];
      const dx = (tx - sx) * p;
      const lift = arcs[j] ? -Math.sin(Math.PI * p) * size * 1.1 : 0;
      const before = toneOf(fromTones, source.text), after = toneOf(tones, token.text);
      if (source.text === token.text) {
        drawGlyphs(source.glyphs, from.left + dx, y + lift, mixColor(before, after, p), () => 1, () => 0);
      } else {
        // A changing term swaps cleanly: the old glyphs leave in the first half, the new arrive in the second.
        drawGlyphs(source.glyphs, from.left + dx, y + lift, before, () => 1 - smooth(progress * 2), () => 0);
        const shift = sx + dx - tx;
        drawGlyphs(token.glyphs, to.left + shift, y + lift, after, () => smooth(progress * 2 - 1), () => 0);
      }
    });
    ctx.restore();
    const shown = progress < 0.5 ? from : to;
    const glyphs = shown.tokens.flatMap((token) => token.glyphs);
    const box = boxOf(glyphs, shown.left, y, size);
    // Recorded at the opacity of the terms that change, so the layout check sees a morph in flight as
    // not yet readable: the old form fades out in the first half, the new terms fade in during the second.
    const changes = to.tokens.some((token, j) => pairs[j] < 0 || from.tokens[pairs[j]].text !== token.text);
    const readable = !changes ? 1 : progress < 0.5 ? 1 - smooth(progress * 2) : smooth(progress * 2 - 1);
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.font = font('data', size);
    record('text', normalizeMath(shown.spec), box.x, box.y, box.width, box.height, readable, role, shown.tokens.map((token) => boxOf(token.glyphs, shown.left, y, size)));
    ctx.restore();
    const target = tokenize(toSpec);
    const targetGlyphs = target.tokens.flatMap((token) => token.glyphs);
    return { ...boxOf(targetGlyphs, target.left, y, size), baseline: y, size, find: finder(layoutMath(toSpec, size).glyphs, target.left, y, size) };
  }

  // ---- strokes -------------------------------------------------------------------------------------
  function strokeStyle(color, width, dash) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash ? dash.map((v) => v * unit) : []);
  }
  function filledHead(x, y, angle, color) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - headLength * Math.cos(angle) + (headWidth / 2) * Math.sin(angle), y - headLength * Math.sin(angle) - (headWidth / 2) * Math.cos(angle));
    ctx.lineTo(x - headLength * Math.cos(angle) - (headWidth / 2) * Math.sin(angle), y - headLength * Math.sin(angle) + (headWidth / 2) * Math.cos(angle));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  // Point on a box edge facing (tx, ty), pushed out by `gap`.
  function edgePoint(box, tx, ty, gap) {
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const dx = tx - cx, dy = ty - cy;
    if (!dx && !dy) return { x: cx, y: cy };
    const sx = dx ? (box.width / 2 + gap) / Math.abs(dx) : Infinity, sy = dy ? (box.height / 2 + gap) / Math.abs(dy) : Infinity;
    const s = Math.min(sx, sy);
    return { x: cx + dx * s, y: cy + dy * s };
  }
  const isBox = (v) => v && typeof v === 'object' && 'width' in v && 'height' in v;
  const centre = (v) => (isBox(v) ? { x: v.x + v.width / 2, y: v.y + v.height / 2 } : v);

  /** A straight segment that draws on from (x1, y1). `dash` is [on, off] in px. */
  function line(x1, y1, x2, y2, settings = {}) {
    const { progress = 1, color = 'structure', width, dash = null, alpha = 1 } = settings;
    const p = clamp(progress);
    if (p <= 0) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    strokeStyle(tone(color), width != null ? width * unit : lineWidth, dash);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 + (x2 - x1) * p, y1 + (y2 - y1) * p);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * An arrow from `from` to `to`; either may be a point { x, y } or a box, in which case the arrow stops
   * a medium-small gap outside it. `bend` curves it (fraction of its length, positive bends left). The
   * filled head rides the tip as it draws on. Returns { start, end, mid } points.
   */
  function arrow(from, to, settings = {}) {
    const { progress = 1, color = 'ink', width, bend = 0, gap = MED_SMALL * 0.7, dash = null, alpha = 1 } = settings;
    const a = centre(from), b = centre(to);
    const start = isBox(from) ? edgePoint(from, b.x, b.y, gap) : a;
    const end = isBox(to) ? edgePoint(to, a.x, a.y, gap) : b;
    const len = Math.hypot(end.x - start.x, end.y - start.y) || 1;
    const nx = -(end.y - start.y) / len, ny = (end.x - start.x) / len;
    const control = { x: (start.x + end.x) / 2 - nx * bend * len, y: (start.y + end.y) / 2 - ny * bend * len };
    const at = (u) => ({ x: (1 - u) ** 2 * start.x + 2 * (1 - u) * u * control.x + u * u * end.x, y: (1 - u) ** 2 * start.y + 2 * (1 - u) * u * control.y + u * u * end.y });
    const p = clamp(progress);
    const mid = at(0.5);
    if (p <= 0) return { start, end, mid };
    const ink = tone(color, colors.ink);
    ctx.save();
    ctx.globalAlpha *= alpha;
    strokeStyle(ink, width != null ? width * unit : accentWidth, dash);
    const tip = at(p), back = at(Math.max(0, p - 0.02));
    const angle = Math.atan2(tip.y - back.y, tip.x - back.x);
    const shaftEnd = { x: tip.x - Math.cos(angle) * headLength * 0.6, y: tip.y - Math.sin(angle) * headLength * 0.6 };
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    const steps = 32;
    for (let i = 1; i <= steps; i++) {
      const u = (p * i) / steps;
      const point = i === steps ? shaftEnd : at(u);
      ctx.lineTo(point.x, point.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    filledHead(tip.x, tip.y, angle, ink);
    ctx.restore();
    return { start, end, mid };
  }

  /**
   * Emphasis ellipse around a box, a small gap clear of every glyph, drawn on like a pen circling a
   * number and closing with a slight overlap. Returns the ellipse's box.
   */
  function ring(box, settings = {}) {
    const { progress = 1, color = 'highlight', width, clearance = SMALL, alpha = 1 } = settings;
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    // Vertical gap `clearance`; then the narrowest ellipse that still clears the box corners by half of it.
    const ry = box.height / 2 + clearance;
    const rx = Math.max((box.width / 2) / Math.sqrt(1 - ((box.height / 2) / ry) ** 2) + clearance / 2, ry * 0.8);
    const p = clamp(progress);
    if (p > 0) {
      ctx.save();
      ctx.globalAlpha *= alpha;
      strokeStyle(tone(color), width != null ? width * unit : lineWidth);
      const start = -Math.PI * 0.6, sweep = Math.PI * 2.08 * p;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, -0.06, start, start + sweep);
      ctx.stroke();
      ctx.restore();
    }
    return { x: cx - rx, y: cy - ry, width: rx * 2, height: ry * 2 };
  }

  /**
   * Manim's SurroundingRectangle: a rounded frame `buff` clear of a box (or of every box in an array),
   * drawn on clockwise from its top-left corner. Returns the frame's box.
   */
  function surround(target, settings = {}) {
    const { progress = 1, color = 'highlight', width, buff: buffSetting, alpha = 1 } = settings;
    const buff = buffSetting != null ? buffSetting * unit : SMALL * 1.6;
    const boxes = [target].flat().filter(Boolean);
    if (!boxes.length) return null;
    const x0 = Math.min(...boxes.map((b) => b.x)) - buff, x1 = Math.max(...boxes.map((b) => b.x + b.width)) + buff;
    const y0 = Math.min(...boxes.map((b) => b.y)) - buff, y1 = Math.max(...boxes.map((b) => b.y + b.height)) + buff;
    const p = clamp(progress);
    if (p > 0) {
      const r = Math.min(SMALL * 0.6, (x1 - x0) / 2, (y1 - y0) / 2);
      const pts = [];
      const corner = (cx, cy, a0) => { for (let i = 0; i <= 6; i++) { const a = a0 + (i / 6) * (Math.PI / 2); pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } };
      corner(x0 + r, y0 + r, Math.PI); corner(x1 - r, y0 + r, -Math.PI / 2); corner(x1 - r, y1 - r, 0); corner(x0 + r, y1 - r, Math.PI / 2);
      pts.push(pts[0]);
      const lengths = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]));
      let left = lengths.reduce((sum, v) => sum + v, 0) * p;
      ctx.save();
      ctx.globalAlpha *= alpha;
      strokeStyle(tone(color), width != null ? width * unit : accentWidth);
      ctx.beginPath();
      ctx.moveTo(...pts[0]);
      for (let i = 0; i < lengths.length && left > 0; i++) {
        const f = Math.min(1, left / (lengths[i] || 1));
        ctx.lineTo(pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f);
        left -= lengths[i];
      }
      ctx.stroke();
      ctx.restore();
    }
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  }

  /**
   * A derivation shown in place, Manim style: one expression centred on (x, y), each step morphing into
   * the next at its `at` second over `duration`. Steps: { spec, at, note?, keyMap?, tones?, mark? }.
   * `note` names the move in a few muted words under the expression while its step is current;
   * `mark: { at, find?, color? }` surrounds the term `find` (or the whole expression) from `at` until
   * the next step. Steps use the shared `tones` unless they give their own. The expression shrinks to fit
   * the frame. Returns the current expression's box with `find`, or null before the first step.
   */
  function transform(list, t, settings = {}) {
    const { x = frame.width / 2, y = frame.height / 2, role = 'headline', scale = 1.7, duration = 1, tones, alpha = 1 } = settings;
    const k = list.findLastIndex((step) => t >= step.at);
    if (k < 0) return null;
    const widest = Math.max(...list.map((step) => layoutMath(step.spec, sizeOf(role) * scale).width));
    const fit = scale * Math.min(1, (frame.width * 0.84) / widest);
    const step = list[k];
    const box = k === 0
      ? math(step.spec, x, y, { role, scale: fit, align: 'center', tones: step.tones ?? tones, progress: phase(t, step.at, duration), alpha })
      : morph(list[k - 1].spec, step.spec, clamp((t - step.at) / duration), { x, y, role, scale: fit, align: 'center', keyMap: step.keyMap, tones: step.tones ?? tones, fromTones: list[k - 1].tones ?? tones, alpha });
    const leaving = alpha * (1 - phase(t, (list[k + 1]?.at ?? Infinity) - 0.35, 0.3));
    if (step.note) label(step.note, x, y + sizeOf(role) * fit * 0.5 + MED_LARGE + sizeOf('body') * 0.8, { role: 'body', align: 'center', progress: phase(t, step.at + 0.2, 0.6), alpha: leaving });
    if (step.mark) surround(step.mark.find ? box.find(step.mark.find) : box, { progress: phase(t, step.mark.at, 0.8), color: step.mark.color ?? 'highlight', alpha: leaving });
    return box;
  }

  /** A deliberate cross-out through a box (a cancelled term), drawn on left to right. */
  function strike(box, settings = {}) {
    const { progress = 1, color = 'error', width, alpha = 1 } = settings;
    const p = clamp(progress);
    if (p <= 0) return;
    const x1 = box.x - SMALL * 0.5, y1 = box.y + box.height * 0.8, x2 = box.x + box.width + SMALL * 0.5, y2 = box.y + box.height * 0.2;
    ctx.save();
    ctx.globalAlpha *= alpha;
    strokeStyle(tone(color), width != null ? width * unit : accentWidth);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 + (x2 - x1) * p, y1 + (y2 - y1) * p);
    ctx.stroke();
    ctx.restore();
  }

  /** A line a small gap under a box, drawn on left to right. */
  function underline(box, settings = {}) {
    const { progress = 1, color = 'accent', width, alpha = 1 } = settings;
    const y = box.y + box.height + SMALL;
    line(box.x, y, box.x + box.width, y, { progress, color, width: width ?? accentWidth / unit, alpha });
  }

  /** Curly brace along one side of a box (`bottom`, `top`, `left`, `right`) with an optional label at its tip. */
  function brace(box, settings = {}) {
    const { side = 'bottom', progress = 1, color = 'muted', text = null, labelRole = 'label', labelColor, alpha = 1 } = settings;
    const p = clamp(progress);
    const depth = MED_SMALL * 0.55;
    const horizontal = side === 'bottom' || side === 'top';
    const sign = side === 'bottom' || side === 'right' ? 1 : -1;
    const a0 = horizontal ? box.x : box.y, a1 = horizontal ? box.x + box.width : box.y + box.height;
    const base = (horizontal ? (side === 'bottom' ? box.y + box.height : box.y) : (side === 'right' ? box.x + box.width : box.x)) + sign * SMALL;
    const mid = (a0 + a1) / 2;
    const pt = (along, off) => (horizontal ? [along, base + sign * off] : [base + sign * off, along]);
    if (p > 0) {
      ctx.save();
      ctx.globalAlpha *= alpha * p;
      strokeStyle(tone(color), lineWidth);
      ctx.beginPath();
      ctx.moveTo(...pt(a0, 0));
      ctx.quadraticCurveTo(...pt(a0, depth * 0.5), ...pt(a0 + depth * 0.5, depth * 0.5));
      ctx.lineTo(...pt(mid - depth * 0.5, depth * 0.5));
      ctx.quadraticCurveTo(...pt(mid, depth * 0.5), ...pt(mid, depth));
      ctx.quadraticCurveTo(...pt(mid, depth * 0.5), ...pt(mid + depth * 0.5, depth * 0.5));
      ctx.lineTo(...pt(a1 - depth * 0.5, depth * 0.5));
      ctx.quadraticCurveTo(...pt(a1, depth * 0.5), ...pt(a1, 0));
      ctx.stroke();
      ctx.restore();
    }
    let labelBox = null;
    if (text != null) {
      const [tx, ty] = pt(mid, depth + SMALL);
      const size = sizeOf(labelRole);
      const ly = horizontal ? (sign > 0 ? ty + size * 0.8 : ty - size * 0.25) : ty + size * 0.3;
      labelBox = label(text, tx, ly, { role: labelRole, align: horizontal ? 'center' : sign > 0 ? 'left' : 'right', color: labelColor ?? color, progress: p, alpha });
    }
    return { tip: pt(mid, depth), label: labelBox };
  }

  /** Dimension line between two points with end ticks and a label at its middle, offset to its left side. */
  function dimension(a, b, settings = {}) {
    const { text = null, offset = MED_SMALL, progress = 1, color = 'muted', alpha = 1 } = settings;
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    const p1 = { x: a.x + nx * offset, y: a.y + ny * offset }, p2 = { x: b.x + nx * offset, y: b.y + ny * offset };
    const tick = SMALL * 0.6;
    line(p1.x, p1.y, p2.x, p2.y, { progress, color, width: 1.5, alpha });
    line(p1.x - nx * tick, p1.y - ny * tick, p1.x + nx * tick, p1.y + ny * tick, { progress: progress > 0 ? 1 : 0, color, width: 1.5, alpha });
    line(p2.x - nx * tick, p2.y - ny * tick, p2.x + nx * tick, p2.y + ny * tick, { progress: progress >= 1 ? 1 : 0, color, width: 1.5, alpha });
    if (text != null) {
      const size = sizeOf('label');
      const mx = (p1.x + p2.x) / 2 + nx * (SMALL + size * 0.5), my = (p1.y + p2.y) / 2 + ny * (SMALL + size * 0.5);
      return math(text, mx, my + size * 0.35, { role: 'data', size: size / unit, align: 'center', color, progress, alpha });
    }
    return null;
  }

  /** Open circle point (Manim's dot as a ring): stroke in its colour, background fill, radius from tokens. */
  function point(x, y, settings = {}) {
    const { progress = 1, color = 'ink', filled = false, radius = pointRadius / unit, alpha = 1 } = settings;
    const p = smooth(progress);
    if (p <= 0) return;
    ctx.save();
    ctx.globalAlpha *= alpha * Math.min(1, p * 1.5);
    ctx.beginPath();
    ctx.arc(x, y, radius * unit * (0.6 + 0.4 * p), 0, Math.PI * 2);
    ctx.fillStyle = filled ? tone(color) : colors.panel ?? '#000';
    ctx.fill();
    strokeStyle(tone(color), lineWidth);
    ctx.stroke();
    ctx.restore();
  }

  /** Polygon or curve outline through `points`, drawn on along its perimeter; `fill` fades in once it closes. */
  function shape(points, settings = {}) {
    const { progress = 1, color = 'ink', fill = null, fillAlpha = 1, closed = true, width, dash = null, alpha = 1 } = settings;
    const p = clamp(progress);
    if (p <= 0 || points.length < 2) return;
    const path = closed ? [...points, points[0]] : points;
    const lengths = path.slice(1).map((q, i) => Math.hypot(q.x - path[i].x, q.y - path[i].y));
    const total = lengths.reduce((s, v) => s + v, 0);
    ctx.save();
    ctx.globalAlpha *= alpha;
    if (fill && closed) {
      const f = smooth((p - 0.6) / 0.4);
      if (f > 0) {
        ctx.save();
        ctx.globalAlpha *= f * fillAlpha;
        ctx.beginPath();
        points.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.closePath();
        ctx.fillStyle = tone(fill);
        ctx.fill();
        ctx.restore();
      }
    }
    strokeStyle(tone(color), width != null ? width * unit : lineWidth, dash);
    ctx.beginPath();
    ctx.moveTo(path[0].x, path[0].y);
    let left = total * p;
    for (let i = 1; i < path.length && left > 0; i++) {
      const seg = lengths[i - 1], k = Math.min(1, left / (seg || 1));
      ctx.lineTo(path[i - 1].x + (path[i].x - path[i - 1].x) * k, path[i - 1].y + (path[i].y - path[i - 1].y) * k);
      left -= seg;
    }
    ctx.stroke();
    ctx.restore();
  }

  /** Circle drawn on from the top, clockwise; optional fill fades in once it closes. */
  function circle(cx, cy, r, settings = {}) {
    const { progress = 1, color = 'ink', fill = null, fillAlpha = 1, width, alpha = 1 } = settings;
    const p = clamp(progress);
    if (p <= 0) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    if (fill) {
      const f = smooth((p - 0.6) / 0.4);
      if (f > 0) { ctx.save(); ctx.globalAlpha *= f * fillAlpha; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = tone(fill); ctx.fill(); ctx.restore(); }
    }
    strokeStyle(tone(color), width != null ? width * unit : lineWidth);
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
    ctx.stroke();
    ctx.restore();
  }

  // ---- diagrams ------------------------------------------------------------------------------------
  const fmt = (v, decimal) => {
    const s = String(Number(Number(v).toPrecision(10)));
    return (decimal === ',' ? s.replace('.', ',') : s).replace('-', '−');
  };

  /**
   * Axes in a box: filled arrowheads, few labelled ticks in the `tick` role, 0 labelled once at the
   * origin, optional axis names in italic at the arrow ends. `x`/`y` are { min, max, ticks: [values],
   * name }. `progress` draws the x axis, then the y axis, then the labels. Returns mapX, mapY and the box.
   */
  function axes(settings = {}) {
    const { box = { x: frame.width * 0.15, y: frame.height * 0.15, width: frame.width * 0.6, height: frame.height * 0.65 }, x: xs = {}, y: ys = {}, progress = 1, color = 'structure', labelColor = 'muted', decimal = ',', alpha = 1 } = settings;
    const X = { min: 0, max: 10, ticks: [], ...xs }, Y = { min: 0, max: 10, ticks: [], ...ys };
    const mapX = (v) => box.x + ((v - X.min) / (X.max - X.min)) * box.width;
    const mapY = (v) => box.y + box.height - ((v - Y.min) / (Y.max - Y.min)) * box.height;
    const ox = mapX(Math.max(X.min, Math.min(X.max, 0))), oy = mapY(Math.max(Y.min, Math.min(Y.max, 0)));
    const ink = tone(color);
    const px = smooth(progress * 3), py = smooth(progress * 3 - 1), pl = smooth(progress * 3 - 2);
    const extra = MED_SMALL;
    ctx.save();
    ctx.globalAlpha *= alpha;
    if (px > 0) {
      strokeStyle(ink, axisWidth);
      ctx.beginPath(); ctx.moveTo(box.x, oy); ctx.lineTo(box.x + (box.width + extra) * px, oy); ctx.stroke();
      if (px > 0.98) filledHead(box.x + box.width + extra, oy, 0, ink);
    }
    if (py > 0) {
      strokeStyle(ink, axisWidth);
      ctx.beginPath(); ctx.moveTo(ox, box.y + box.height); ctx.lineTo(ox, box.y + box.height - (box.height + extra) * py); ctx.stroke();
      if (py > 0.98) filledHead(ox, box.y - extra, -Math.PI / 2, ink);
    }
    if (pl > 0) {
      const tick = SMALL * 0.7, tickSize = sizeOf('tick');
      strokeStyle(ink, axisWidth);
      for (const v of X.ticks) { if (v === 0) continue; const p = mapX(v); ctx.beginPath(); ctx.moveTo(p, oy - tick); ctx.lineTo(p, oy + tick); ctx.stroke(); label(fmt(v, decimal), p, oy + tick + SMALL + tickSize * 0.8, { role: 'tick', align: 'center', color: labelColor, progress: pl }); }
      for (const v of Y.ticks) { if (v === 0) continue; const p = mapY(v); ctx.beginPath(); ctx.moveTo(ox - tick, p); ctx.lineTo(ox + tick, p); ctx.stroke(); label(fmt(v, decimal), ox - tick - SMALL, p + tickSize * 0.35, { role: 'tick', align: 'right', color: labelColor, progress: pl }); }
      if (X.min <= 0 && Y.min <= 0 && settings.origin !== false) label('0', ox - SMALL, oy + SMALL + tickSize * 0.8, { role: 'tick', align: 'right', color: labelColor, progress: pl });
      if (X.name) math(X.name, box.x + box.width + extra, oy + tick + SMALL + tickSize * 0.8, { role: 'math', size: tickSize / unit, align: 'center', color: labelColor, progress: pl });
      if (Y.name) math(Y.name, ox + SMALL * 1.5, box.y - extra + tickSize * 0.35, { role: 'math', size: tickSize / unit, align: 'left', color: labelColor, progress: pl });
    }
    ctx.restore();
    return { box, mapX, mapY, origin: { x: ox, y: oy }, x: X, y: Y };
  }

  /** Graph of fn over [from, to] on axes from `axes()`, drawn on left to right and clipped to the plot box. */
  function plot(frameAxes, fn, settings = {}) {
    const { progress = 1, color = 'ink', width, from, to, samples = 240, dash = null, alpha = 1 } = settings;
    const { box, mapX, mapY } = frameAxes;
    const p = clamp(progress);
    if (p <= 0) return;
    const a = from ?? frameAxes.x.min, b = to ?? frameAxes.x.max;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.beginPath(); ctx.rect(box.x - SMALL, box.y - MED_SMALL, box.width + MED_SMALL, box.height + MED_SMALL); ctx.clip();
    strokeStyle(tone(color), width != null ? width * unit : lineWidth, dash);
    ctx.beginPath();
    let started = false;
    const n = Math.max(2, Math.floor(samples * p));
    for (let i = 0; i <= n; i++) {
      const v = a + ((b - a) * p * i) / n, w = fn(v);
      if (!Number.isFinite(w)) { started = false; continue; }
      if (started) ctx.lineTo(mapX(v), mapY(w)); else { ctx.moveTo(mapX(v), mapY(w)); started = true; }
    }
    ctx.stroke();
    ctx.restore();
  }
  /**
   * Number line from min to max: filled arrowhead at the right end (`arrows: 'both'` for both), ticks at
   * `ticks` (default every `step`), labels in the `tick` role under them. Returns mapX and its ends.
   */
  function numberLine(settings = {}) {
    const { x = frame.width * 0.15, y = frame.height * 0.6, width = frame.width * 0.7, min = -3, max = 3, step = 1, ticks: tickList, labels = true, arrows = 'right', progress = 1, color = 'structure', labelColor = 'muted', decimal = ',', alpha = 1 } = settings;
    const mapX = (v) => x + ((v - min) / (max - min)) * width;
    const ink = tone(color);
    const pl = smooth(progress * 2), pt = smooth(progress * 2 - 1);
    const extra = MED_SMALL;
    const values = tickList ?? Array.from({ length: Math.floor((max - min) / step + 1e-9) + 1 }, (_, i) => min + i * step);
    ctx.save();
    ctx.globalAlpha *= alpha;
    if (pl > 0) {
      const left = arrows === 'both' ? x - extra : x;
      strokeStyle(ink, axisWidth);
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + (x + width + extra - left) * pl, y); ctx.stroke();
      if (pl > 0.98) { filledHead(x + width + extra, y, 0, ink); if (arrows === 'both') filledHead(x - extra, y, Math.PI, ink); }
    }
    if (pt > 0) {
      const tick = SMALL * 0.7, tickSize = sizeOf('tick');
      strokeStyle(ink, axisWidth);
      for (const v of values) {
        const p = mapX(v);
        ctx.save(); ctx.globalAlpha *= pt; ctx.beginPath(); ctx.moveTo(p, y - tick); ctx.lineTo(p, y + tick); ctx.stroke(); ctx.restore();
        const shown = labels === true || (Array.isArray(labels) && labels.includes(v));
        if (shown) label(fmt(v, decimal), p, y + tick + SMALL + tickSize * 0.8, { role: 'tick', align: 'center', color: labelColor, progress: pt });
      }
    }
    ctx.restore();
    return { mapX, y, x0: x, x1: x + width };
  }

  /**
   * Table with a T-shaped divider: header in italic `math` (muted), values in `data`, row pitch 1.5 ×
   * size. `progress` writes the header then rows one after another (or pass one value per row);
   * `focus` (row index) stays ink while other rows are muted. `x` is the divider's centre unless `align`
   * is 'left'. Returns { cell(row, col) → box, rows: row boxes, box }.
   */
  function table(header, rows, settings = {}) {
    const { x = frame.width / 2, y = frame.height * 0.3, role = 'data', scale = 1, pitch = 1.5, colWidth, progress = 1, focus = null, align = 'center', color, alpha = 1 } = settings;
    const size = sizeOf(role) * scale;
    const cols = header.length;
    ctx.font = font(role, size);
    const widest = Math.max(...[header, ...rows].flat().map((cell) => layoutMath(String(cell), size).width));
    const cw = colWidth != null ? colWidth * unit : widest + MED_LARGE * 1.2;
    const left = align === 'center' ? x - (cw * cols) / 2 : x;
    const headerY = y + size;
    const ruleY = headerY + size * 0.45;
    const each = Array.isArray(progress) ? progress : [header, ...rows].map((_, i) => clamp(progress * (rows.length + 1) - i));
    const bottom = ruleY + pitch * size * rows.length + size * 0.2;
    const rule = tone('line', colors.muted);
    ctx.save();
    ctx.globalAlpha *= alpha;
    const pr = smooth(each[0]);
    if (pr > 0) {
      strokeStyle(rule, 2 * unit);
      ctx.beginPath(); ctx.moveTo(left, ruleY); ctx.lineTo(left + cw * cols * pr, ruleY); ctx.stroke();
      for (let c = 1; c < cols; c++) { const vx = left + cw * c; ctx.beginPath(); ctx.moveTo(vx, headerY - size * 1.1); ctx.lineTo(vx, headerY - size * 1.1 + (bottom - headerY + size * 1.1) * pr); ctx.stroke(); }
    }
    header.forEach((cell, c) => math(String(cell), left + cw * c + cw / 2, headerY, { role: 'math', size: size / unit, align: 'center', color: 'muted', progress: each[0] }));
    const rowBoxes = rows.map((row, r) => {
      const ry = ruleY + pitch * size * (r + 0.5) + size * 0.4;
      const muted = focus == null ? false : r !== focus;
      const boxes = row.map((cell, c) => math(String(cell), left + cw * c + cw / 2, ry, { role, size: size / unit, align: 'center', color: muted ? 'muted' : color, progress: each[r + 1] ?? 0 }));
      return boxes;
    });
    ctx.restore();
    return { cell: (r, c) => rowBoxes[r]?.[c] ?? null, rows: rowBoxes, box: { x: left, y: y, width: cw * cols, height: bottom - y }, colWidth: cw };
  }

  /** Counting marks: `count` circles in a grid from (x, y), dropped in one after another. */
  function dots(count, settings = {}) {
    const { x = 0, y = 0, columns = 10, radius = 14, gap, progress = 1, color = 'ink', filled = false, highlight = [], highlightColor = 'accent', alpha = 1 } = settings;
    const r = radius * unit, pitch = r * 2 + (gap != null ? gap * unit : r * 1.2);
    const lit = new Set([highlight].flat());
    const each = stagger(progress, 0, count, { duration: 1, lag: 0.15 });
    for (let i = 0; i < count; i++) {
      const p = each[i];
      if (p <= 0) continue;
      const cx = x + r + (i % columns) * pitch, cy = y + r + Math.floor(i / columns) * pitch;
      const c = lit.has(i) ? highlightColor : color;
      ctx.save();
      ctx.globalAlpha *= alpha * p;
      ctx.beginPath(); ctx.arc(cx, cy, r * (0.7 + 0.3 * p), 0, Math.PI * 2);
      ctx.fillStyle = filled || lit.has(i) ? tone(c) : colors.panel ?? '#000';
      ctx.fill();
      strokeStyle(tone(c), lineWidth);
      ctx.stroke();
      ctx.restore();
    }
    const rowsCount = Math.ceil(count / columns);
    return { x, y, width: Math.min(count, columns) * pitch - (pitch - 2 * r), height: rowsCount * pitch - (pitch - 2 * r), centre: (i) => ({ x: x + r + (i % columns) * pitch, y: y + r + Math.floor(i / columns) * pitch }) };
  }

  Object.assign(self, {
    smooth, phase, stagger, pulse, enter, exit,
    math, label, steps, morph, transform,
    line, arrow, ring, surround, strike, underline, brace, dimension, point, shape, circle,
    axes, plot, numberLine, table, dots,
    space: { small: SMALL, mediumSmall: MED_SMALL, mediumLarge: MED_LARGE, large: LARGE },
    size: sizeOf,
  });
  return self;
}
