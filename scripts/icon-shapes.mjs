// The icon, described once as simple shapes in unit coordinates (0..1).
// make-icons.mjs rasterizes it to PNG and also writes it as SVG for the in-page button,
// so the two can't drift apart. Original artwork: not Strava's logo or exact brand orange.

export const ORANGE = '#ea580c';
export const WHITE = '#ffffff';

/** Rounded square background. */
export const BG = { x: 0.02, y: 0.02, w: 0.96, h: 0.96, r: 0.2, fill: ORANGE };

/** Runner, mid-stride: head + thick round-capped strokes. */
function runner({ dx, dy, k, w }) {
  const P = ([x, y]) => [dx + x * k, dy + y * k];
  return [
    { type: 'circle', c: P([0.6, 0.2]), r: 0.085 * k, fill: WHITE },
    ...[
      [[0.56, 0.31], [0.47, 0.53]], // torso
      [[0.55, 0.34], [0.66, 0.44], [0.75, 0.37]], // front arm
      [[0.54, 0.35], [0.41, 0.37], [0.33, 0.47]], // back arm
      [[0.47, 0.53], [0.6, 0.65], [0.55, 0.82]], // front leg
      [[0.47, 0.53], [0.36, 0.66], [0.22, 0.67]], // back leg
    ].map((pts) => ({ type: 'line', pts: pts.map(P), w: w * k, stroke: WHITE })),
  ];
}

/** One thumbs-up, centred on (cx, cy), about `s` wide. */
function thumb(cx, cy, s) {
  const X = (u) => cx + u * s;
  const Y = (v) => cy + v * s;
  return [
    { type: 'rect', x: X(-0.5), y: Y(-0.12), w: 0.2 * s, h: 0.62 * s, r: 0.05 * s, fill: WHITE }, // cuff
    { type: 'rect', x: X(-0.22), y: Y(-0.2), w: 0.72 * s, h: 0.7 * s, r: 0.14 * s, fill: WHITE }, // fist
    { type: 'line', pts: [[X(-0.08), Y(-0.14)], [X(0.06), Y(-0.62)]], w: 0.15 * s, stroke: WHITE }, // thumb
  ];
}

/**
 * 'full': runner above three thumbs-up (one kudos for everyone).
 * 'small': runner only, for 16/32 px where three thumbs would blur into a smudge.
 */
export function iconShapes(variant) {
  if (variant === 'small') return runner({ dx: -0.02, dy: -0.01, k: 1.04, w: 0.075 });
  return [
    ...runner({ dx: 0.18, dy: -0.02, k: 0.66, w: 0.075 }),
    ...thumb(0.26, 0.79, 0.22),
    ...thumb(0.51, 0.79, 0.22),
    ...thumb(0.76, 0.79, 0.22),
  ];
}

/** SVG markup (no text nodes, so it never changes a button's textContent). */
export function iconSvg(variant, size) {
  const n = (v) => +v.toFixed(4);
  const parts = [
    `<rect x="${BG.x}" y="${BG.y}" width="${BG.w}" height="${BG.h}" rx="${BG.r}" fill="${BG.fill}"/>`,
  ];
  for (const s of iconShapes(variant)) {
    if (s.type === 'circle') parts.push(`<circle cx="${n(s.c[0])}" cy="${n(s.c[1])}" r="${n(s.r)}" fill="${s.fill}"/>`);
    else if (s.type === 'rect')
      parts.push(`<rect x="${n(s.x)}" y="${n(s.y)}" width="${n(s.w)}" height="${n(s.h)}" rx="${n(s.r)}" fill="${s.fill}"/>`);
    else
      parts.push(
        `<polyline points="${s.pts.map((p) => p.map(n).join(',')).join(' ')}" fill="none" stroke="${s.stroke}" stroke-width="${n(2 * s.w)}" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" width="${size}" height="${size}" aria-hidden="true" focusable="false">${parts.join('')}</svg>`;
}
