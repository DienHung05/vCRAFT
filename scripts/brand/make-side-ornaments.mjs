/**
 * Draws the hoa lam ornaments that stand in the empty side gutters of wide screens (DESIGN.md, "Side
 * ornaments") and writes them to `apps/web/public/ornaments/*.webp`. Run it by hand after changing the art:
 *
 *   node scripts/brand/make-side-ornaments.mjs
 *
 * Everything is an original drawing: strokes are tapered brush presses, painted in greys on white like cobalt
 * on a raw pot. The last filter turns darkness into alpha, because the web uses the files as CSS masks and
 * paints them in the theme's glaze blue. They are pre-rendered so the browser never runs the brush filters.
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const sharp = createRequire(new URL('../../apps/worker/package.json', import.meta.url))('sharp');
const OUT = fileURLToPath(new URL('../../apps/web/public/ornaments/', import.meta.url));

/* ── Brush ─────────────────────────────────────────────────────────────── */

let seed = 7;
const rand = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const jitter = (amount) => (rand() - 0.5) * 2 * amount;
const f = (n) => n.toFixed(1);
/** Ink strength 0..1 as a grey: 1 is full cobalt, 0 is bare paper (and hides what is under it). */
const ink = (a) => {
  const g = Math.round(255 * (1 - a));
  return `rgb(${g},${g},${g})`;
};
const poly = (pts) => `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`;
const fill = (pts, paint) => `<path d="${poly(pts)}" fill="${paint}"/>`;

/** Points along a Catmull-Rom spline through `pts`. */
function spline(pts, per = 14) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p = [pts[i - 1] ?? pts[i], pts[i], pts[i + 1], pts[i + 2] ?? pts[i + 1]];
    for (let s = 0; s < per; s++) {
      const t = s / per;
      out.push(
        [0, 1].map(
          (k) =>
            0.5 *
            (2 * p[1][k] +
              (p[2][k] - p[0][k]) * t +
              (2 * p[0][k] - 5 * p[1][k] + 4 * p[2][k] - p[3][k]) * t * t +
              (3 * p[1][k] - p[0][k] - 3 * p[2][k] + p[3][k]) * t * t * t),
        ),
      );
    }
  }
  out.push(pts.at(-1));
  return out;
}

/** One press of the brush along `pts`: `w` at its fullest, thinning to `a` and `b` of that at the ends. */
function press(pts, w, { a = 0.15, b = 0.05, tone = 0.95, peak = 0.4 } = {}) {
  const line = spline(pts);
  const left = [];
  const right = [];
  line.forEach(([x, y], i) => {
    const t = i / (line.length - 1);
    const rise = t < peak ? a + (1 - a) * Math.sin((t / peak) * (Math.PI / 2)) : 1;
    const fall = t > peak ? b + (1 - b) * Math.cos(((t - peak) / (1 - peak)) * (Math.PI / 2)) : 1;
    const half = (w / 2) * Math.min(rise, fall) * (1 + jitter(0.06));
    const [px, py] = line[Math.max(0, i - 1)];
    const [nx, ny] = line[Math.min(line.length - 1, i + 1)];
    const len = Math.hypot(nx - px, ny - py) || 1;
    left.push([x - ((ny - py) / len) * half, y + ((nx - px) / len) * half]);
    right.unshift([x + ((ny - py) / len) * half, y - ((nx - px) / len) * half]);
  });
  return fill([...left, ...right], ink(tone));
}

const place = ([ox, oy], deg, scale = 1) => {
  const c = Math.cos((deg * Math.PI) / 180) * scale;
  const s = Math.sin((deg * Math.PI) / 180) * scale;
  return ([x, y]) => [ox + x * c - y * s, oy + x * s + y * c];
};

let gradients = 0;
const defs = [];
/** A wash from `from` (ink `a0`) to `to` (ink `a1`), as a paint. */
function wash(from, to, a0, a1) {
  const id = `g${gradients++}`;
  defs.push(
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(from[0])}" y1="${f(from[1])}" x2="${f(to[0])}" y2="${f(to[1])}"><stop offset="0" stop-color="${ink(a0)}"/><stop offset="1" stop-color="${ink(a1)}"/></linearGradient>`,
  );
  return `url(#${id})`;
}

/* ── Lotus pond ────────────────────────────────────────────────────────── */

/** A pointed petal from `base` along `deg` (0 is up), bending sideways by `curl`. */
function petal(base, deg, len, width, curl = 0, { tip = 0.62, veins = 3, line = 3 } = {}) {
  const at = place(base, deg);
  const edge = (side) =>
    Array.from({ length: 13 }, (_, i) => {
      const t = i / 12;
      const spread = Math.sin(Math.PI * t ** 0.78) ** 0.85 * (1 - 0.18 * t);
      return at([side * (width / 2) * spread + curl * t * t, -len * t]);
    });
  const l = edge(-1);
  const r = edge(1);
  let s = fill(
    [...l, ...r.toReversed()],
    wash(at([curl, -len]), at([curl * 0.1, -len * 0.25]), tip, 0.04),
  );
  for (let v = 0; v < veins; v++) {
    const k = veins === 1 ? 0 : (v / (veins - 1) - 0.5) * 0.62;
    s += press(
      [0.93, 0.7, 0.42].map((t) =>
        at([k * width * Math.sin(Math.PI * t ** 0.78) + curl * t * t, -len * t]),
      ),
      1.3,
      { tone: 0.6 },
    );
  }
  return s + press(l, line, { peak: 0.7, b: 0.5 }) + press(r, line * 0.8, { peak: 0.7, b: 0.5 });
}

function lotus([x, y], size, deg = 0) {
  const at = place([x, y], deg);
  const p = (dx, dy, a, len, w, curl, o) =>
    petal(at([dx * size, dy * size]), a + deg, len * size, w * size, curl * size, o);
  return [
    p(-0.1, 0, -36, 0.98, 0.4, 0.05),
    p(0.1, 0, 36, 0.98, 0.4, -0.05),
    p(-0.05, 0, -17, 1.08, 0.42, 0.02),
    p(0.05, 0, 18, 1.06, 0.42, -0.02),
    p(0, 0, 0, 1.12, 0.46, 0.03),
    p(-0.14, 0.04, -78, 0.98, 0.34, 0.2, { veins: 2 }),
    p(0.14, 0.04, 80, 0.95, 0.34, -0.2, { veins: 2 }),
    p(-0.1, 0.05, -52, 0.94, 0.4, 0.12),
    p(0.1, 0.05, 54, 0.92, 0.4, -0.12),
    p(-0.06, 0.07, -24, 0.8, 0.42, 0.06),
    p(0.07, 0.07, 27, 0.78, 0.42, -0.05),
    p(0, 0.09, 2, 0.68, 0.44, 0),
  ].join('');
}

function lotusBud([x, y], size, deg) {
  const at = place([x, y], deg);
  return (
    petal(at([-0.1 * size, 0]), deg - 9, size, 0.42 * size, 0.08 * size) +
    petal(at([0.1 * size, 0]), deg + 9, size, 0.42 * size, -0.08 * size) +
    petal(at([0, 0.03 * size]), deg, 0.92 * size, 0.44 * size, 0)
  );
}

/** A lotus leaf seen from the side: dark wash, veins left as bare paper, the near lip folded over. */
function lotusLeaf([x, y], rx, ry, deg, wave = 0) {
  const at = place([x, y], deg);
  const rim = (t, k = 1) => {
    const r = k * (1 + 0.055 * Math.sin(5 * t + wave) + 0.03 * Math.sin(9 * t + wave * 2));
    return at([rx * r * Math.cos(t), ry * r * Math.sin(t)]);
  };
  const ring = Array.from({ length: 72 }, (_, i) => rim((i / 72) * 2 * Math.PI));
  const heart = at([0, -ry * 0.12]);
  let s = fill(ring, wash(at([0, -ry]), at([0, ry]), 0.72, 0.4));
  for (let v = 0; v < 13; v++) {
    const t = (v / 13) * 2 * Math.PI + 0.12;
    const end = rim(t, 0.93);
    const mid = [(heart[0] + end[0]) / 2 + jitter(3), (heart[1] + end[1]) / 2 + ry * 0.05];
    s += press([heart, mid, end], 3, { tone: 0.02, a: 0.8, peak: 0.1 });
  }
  const lip = Array.from({ length: 25 }, (_, i) => 0.16 + (i / 24) * (Math.PI - 0.32));
  const fold = lip.map((t) => {
    const [px, py] = [rx * 0.94 * Math.cos(t), ry * (0.98 * Math.sin(t) - 0.42 * Math.sin(t) ** 2)];
    return at([px, py]);
  });
  const front = lip.map((t) => rim(t));
  s += fill([...front, ...fold.toReversed()], wash(at([0, ry * 0.5]), at([0, ry]), 0.3, 0.08));
  for (let v = 2; v < 23; v += 3) s += press([fold[v], front[v]], 1.6, { tone: 0.55 });
  s += press(fold, 2.6, { tone: 0.9 });
  for (let i = 0; i < 4; i++) {
    const from = i * 18;
    s += press(
      Array.from({ length: 7 }, (_, k) => ring[(from + k * 3) % 72]),
      4.4,
      { a: 0.4, b: 0.35 },
    );
  }
  return s;
}

function seedPod([x, y], size, deg) {
  const at = place([x, y], deg, size);
  const cone = spline(
    [
      [-0.12, 0],
      [-0.3, -0.36],
      [-0.5, -0.62],
      [0.5, -0.62],
      [0.3, -0.36],
      [0.12, 0],
    ],
    6,
  ).map(at);
  const cap = Array.from({ length: 28 }, (_, i) => {
    const t = (i / 28) * 2 * Math.PI;
    return at([0.52 * Math.cos(t), -0.62 + 0.17 * Math.sin(t)]);
  });
  let s = fill(cone, wash(at([-0.5, 0]), at([0.5, 0]), 0.7, 0.25)) + fill(cap, ink(0.12));
  for (const [dx, dy] of [
    [-0.3, 0],
    [-0.1, -0.07],
    [0.12, -0.08],
    [0.32, -0.01],
    [-0.12, 0.07],
    [0.12, 0.07],
  ])
    s += press([at([dx - 0.045, -0.62 + dy]), at([dx + 0.045, -0.62 + dy])], 0.09 * size, {
      a: 0.8,
      b: 0.8,
    });
  return (
    s +
    press([...cap.slice(0, 15)], 3) +
    press([...cap.slice(14), cap[0]], 2.4) +
    press(
      [
        [-0.5, -0.6],
        [-0.3, -0.34],
        [-0.1, 0],
      ].map(at),
      3,
    ) +
    press(
      [
        [0.5, -0.6],
        [0.3, -0.34],
        [0.1, 0],
      ].map(at),
      2.6,
    )
  );
}

function stem(pts, w = 7) {
  let s = press(pts, w + 2.4, { a: 0.8, b: 0.7, tone: 0.92 });
  s += press(
    pts.map(([x, y]) => [x + 0.6, y]),
    w - 2.2,
    { a: 0.8, b: 0.6, tone: 0.3 },
  );
  const line = spline(pts, 8);
  for (let i = 4; i < line.length - 3; i += 5) {
    const side = i % 2 ? 1 : -1;
    s += press([line[i], [line[i][0] + side * (w * 0.5 + 3.5), line[i][1] - 2.5]], 2.4, { a: 1 });
  }
  return s;
}

function dragonfly([x, y], size, deg) {
  const at = place([x, y], deg, size);
  let s = '';
  for (const [a, len, w] of [
    [-62, 0.8, 0.2],
    [-104, 0.7, 0.19],
    [62, 0.8, 0.2],
    [104, 0.7, 0.19],
  ])
    s += petal(at([0, a < -90 || a > 90 ? 0.13 : 0.02]), deg + a, len * size, w * size, 0, {
      tip: 0.3,
      veins: 1,
      line: 1.9,
    });
  s += press(
    [
      [0, -0.12],
      [0, 0.22],
    ].map(at),
    0.13 * size,
    { a: 0.8, b: 0.6 },
  );
  s += press(
    [
      [0, 0.2],
      [0.03, 0.55],
      [0.1, 0.95],
    ].map(at),
    0.055 * size,
    { a: 0.9, b: 0.7 },
  );
  return (
    s +
    press(
      [
        [-0.06, -0.17],
        [0.06, -0.17],
      ].map(at),
      0.11 * size,
      { a: 0.9, b: 0.9 },
    )
  );
}

/** Overlapping rows of water; every row runs a little further out, so the pond ends in a stepped shore. */
function water(width, top, rows, step) {
  let s = '';
  for (let r = 0; r < rows; r++) {
    const y = top + r * step;
    const pitch = 74;
    for (let k = -1; k < 6; k++) {
      const x = k * pitch + (r % 2) * (pitch / 2);
      if (x + pitch > width - (rows - 1 - r) * (pitch / 2)) break;
      const crest = (h, dy) => [
        [x - 4, y + 20 + dy],
        [x + 14, y + 7 + dy],
        [x + 36, y - h + dy],
        [x + 58, y + 5 + dy],
        [x + 79, y + 20 + dy],
      ];
      const body = [...spline(crest(4, 0), 6), [x + 79, y + 46], [x - 4, y + 46]];
      s += fill(body, wash([x, y - 4], [x, y + 34], 0.34, 0.03));
      s += press(crest(4, 0), 4, { a: 0.3, b: 0.3 });
      s += press(crest(3, 9), 1.9, { tone: 0.65 });
      s += press(crest(2, 17), 1.5, { tone: 0.45 });
    }
  }
  return s;
}

function lotusPond() {
  const reed = (x, y, dx, h, w = 7) =>
    press(
      [
        [x, y],
        [x + dx * 0.15, y - h * 0.45],
        [x + dx * 0.5, y - h * 0.8],
        [x + dx, y - h],
      ],
      w,
      { a: 0.7, tone: 0.72, peak: 0.3 },
    );
  return [
    reed(20, 930, 60, 520),
    reed(34, 930, -22, 610, 8),
    reed(8, 930, 26, 420),
    reed(232, 940, 58, 330),
    reed(246, 940, 24, 420, 6),
    stem([
      [60, 930],
      [76, 760],
      [50, 560],
      [66, 400],
      [92, 292],
    ]),
    stem([
      [150, 940],
      [168, 800],
      [214, 660],
      [236, 548],
    ]),
    stem(
      [
        [122, 940],
        [112, 820],
        [146, 720],
        [150, 640],
      ],
      6,
    ),
    stem(
      [
        [196, 940],
        [226, 850],
        [272, 790],
        [288, 742],
      ],
      6,
    ),
    lotusLeaf([64, 585], 104, 54, -13, 1),
    seedPod([150, 644], 54, 8),
    lotusBud([238, 552], 92, 13),
    lotus([92, 296], 128, -7),
    lotusLeaf([252, 768], 84, 40, 9, 2.4),
    lotusLeaf([92, 846], 118, 50, -5, 4),
    dragonfly([224, 382], 62, 38),
    water(352, 902, 4, 25),
  ].join('');
}

/* ── Apricot branch and swallows ───────────────────────────────────────── */

function blossom([x, y], r, deg, open = 1) {
  let s = '';
  for (let i = 0; i < 5; i++) {
    const at = place([x, y], deg + i * 72);
    const outline = Array.from({ length: 22 }, (_, k) => {
      const t = (k / 22) * 2 * Math.PI;
      const rr = r * (0.46 + 0.03 * Math.sin(3 * t + i));
      return at([rr * Math.sin(t) * 1.05, -r * 0.52 * open + rr * Math.cos(t) * open]);
    });
    s += fill(outline, wash(at([0, -r * open]), at([0, -r * 0.2]), 0.5, 0.03));
    s += press([...outline.slice(2, 21)], Math.max(1.8, r * 0.1), { a: 0.35, b: 0.35 });
  }
  for (let i = 0; i < 9; i++) {
    const at = place([x, y], deg + 20 + i * 40);
    const len = r * (0.4 + 0.12 * (i % 2)) * open;
    s += press([at([0, 0]), at([r * 0.03, -len])], 1.4, { tone: 0.85 });
    s += press([at([-1.2, -len]), at([1.4, -len - 0.6])], 3.2, { a: 0.8, b: 0.8 });
  }
  return s;
}

function budOn([x, y], r, deg) {
  const at = place([x, y], deg, r);
  const ball = Array.from({ length: 18 }, (_, k) => {
    const t = (k / 18) * 2 * Math.PI;
    return at([0.72 * Math.sin(t), -0.9 + 0.85 * Math.cos(t)]);
  });
  return (
    fill(ball, wash(at([0, -1.7]), at([0, -0.2]), 0.62, 0.12)) +
    press(ball.slice(1, 18), 2) +
    press(
      [
        [-0.55, -0.35],
        [0, 0.1],
        [0.55, -0.35],
      ].map(at),
      r * 0.5,
      { a: 0.3, b: 0.3 },
    )
  );
}

/** Bark: a dark contour, a pale body and a dry second stroke along the shaded side. */
function branch(pts, w, end = 0.25) {
  const o = { a: 0.95, b: end, peak: 0.05 };
  let s = press(pts, w + 3.6, { ...o, tone: 0.95 }) + press(pts, w - 0.6, { ...o, tone: 0.42 });
  s += press(
    pts.map(([x, y]) => [x + w * 0.2, y + w * 0.16]),
    w * 0.42,
    { ...o, tone: 0.85 },
  );
  const line = spline(pts, 9);
  if (w > 9)
    for (let i = 3; i < line.length - 4; i += 6)
      s += press(
        [
          [line[i][0] - w * 0.3, line[i][1] - w * 0.2],
          [line[i][0] + w * 0.05, line[i][1] + w * 0.12],
        ],
        2.4,
        { a: 0.6, tone: 0.95 },
      );
  return s;
}

function leafSprig(base, deg, len) {
  return petal(base, deg, len, len * 0.34, len * 0.1, { tip: 0.85, veins: 1, line: 2.2 });
}

/** A swallow in flight, head along +x before turning by `deg`; `flip` mirrors it. */
function swallow([x, y], size, deg, flip = 1) {
  const turn = place([x, y], deg, size);
  const at = ([px, py]) => turn([px, py * flip]);
  const shape = (pts, paint, per = 8) => fill(spline(pts, per).map(at), paint);
  let s = '';
  // Far wing, tail streamers, then the body over their roots and the near wing on top.
  s += shape(
    [
      [0.2, 0.02],
      [0.12, 0.36],
      [-0.16, 0.72],
      [-0.52, 0.98],
      [-0.34, 0.6],
      [-0.18, 0.3],
      [-0.1, 0.06],
    ],
    ink(0.6),
  );
  s += press(
    [
      [-0.36, 0.0],
      [-0.72, -0.05],
      [-1.2, -0.22],
    ].map(at),
    0.085 * size,
    { a: 1, tone: 0.95 },
  );
  s += press(
    [
      [-0.36, 0.05],
      [-0.74, 0.11],
      [-1.16, 0.14],
    ].map(at),
    0.085 * size,
    { a: 1, tone: 0.95 },
  );
  s += shape(
    [
      [0.62, 0.02],
      [0.46, -0.13],
      [0.1, -0.16],
      [-0.42, -0.05],
      [-0.5, 0.03],
      [-0.3, 0.12],
      [0.1, 0.2],
      [0.44, 0.15],
      [0.62, 0.02],
    ],
    ink(0.05),
  );
  s += shape(
    [
      [0.62, 0.0],
      [0.46, -0.14],
      [0.1, -0.18],
      [-0.44, -0.06],
      [-0.52, 0.03],
      [-0.1, 0.03],
      [0.24, 0.02],
      [0.42, 0.05],
      [0.62, 0.0],
    ],
    ink(0.95),
  );
  s += press(
    [
      [-0.3, 0.12],
      [0.1, 0.2],
      [0.42, 0.15],
      [0.58, 0.05],
    ].map(at),
    0.03 * size,
  );
  s += press(
    [
      [0.6, 0.0],
      [0.74, 0.04],
    ].map(at),
    0.05 * size,
    { a: 1 },
  );
  s += shape(
    [
      [0.3, -0.08],
      [0.2, -0.44],
      [-0.1, -0.86],
      [-0.56, -1.22],
      [-0.42, -0.84],
      [-0.34, -0.5],
      [-0.18, -0.14],
      [0.02, -0.04],
    ],
    ink(0.95),
  );
  for (const [a, b] of [
    [
      [0.0, -0.18],
      [-0.42, -1.0],
    ],
    [
      [0.08, -0.22],
      [-0.24, -0.86],
    ],
    [
      [-0.1, -0.16],
      [-0.4, -0.72],
    ],
  ])
    s += press([at(a), at(b)], 0.022 * size, { tone: 0.05 });
  const eye = at([0.47, -0.04]);
  return `${s}<circle cx="${f(eye[0])}" cy="${f(eye[1])}" r="${f(0.028 * size)}" fill="#fff"/>`;
}

function apricotBranch() {
  const drop = (x, y, r, deg) =>
    petal([x, y], deg, r, r * 0.7, r * 0.15, { tip: 0.45, veins: 1, line: 1.6 });
  return [
    branch(
      [
        [268, 204],
        [196, 236],
        [150, 224],
        [96, 262],
      ],
      7,
    ),
    branch(
      [
        [226, 330],
        [262, 392],
        [250, 452],
        [286, 520],
      ],
      7,
    ),
    branch(
      [
        [158, 424],
        [108, 428],
        [72, 470],
        [30, 476],
      ],
      6,
    ),
    branch(
      [
        [330, 96],
        [280, 112],
        [236, 88],
        [188, 104],
      ],
      7,
    ),
    branch(
      [
        [134, 560],
        [160, 612],
        [146, 664],
        [164, 716],
      ],
      4.5,
      0.15,
    ),
    branch(
      [
        [372, -10],
        [338, 74],
        [282, 150],
        [262, 226],
        [206, 312],
        [176, 396],
        [136, 470],
        [138, 560],
        [96, 634],
      ],
      19,
      0.14,
    ),
    leafSprig([112, 252], -128, 40),
    leafSprig([284, 512], 150, 42),
    leafSprig([148, 700], 200, 38),
    leafSprig([236, 90], 22, 36),
    leafSprig([98, 628], 214, 40),
    leafSprig([74, 466], 24, 34),
    budOn([188, 104], 12, -78),
    budOn([210, 96], 9, -20),
    budOn([92, 264], 12, -112),
    budOn([30, 476], 12, -92),
    budOn([50, 474], 9, 170),
    budOn([286, 520], 12, 165),
    budOn([252, 446], 9, -84),
    budOn([164, 716], 10, 176),
    budOn([148, 664], 8, 258),
    budOn([96, 634], 11, 206),
    budOn([134, 530], 9, 74),
    blossom([264, 100], 30, 12),
    blossom([150, 224], 34, 40),
    blossom([276, 176], 27, 60, 0.86),
    blossom([204, 306], 38, 6),
    blossom([258, 404], 30, 30),
    blossom([104, 432], 32, 52),
    blossom([176, 386], 24, 20, 0.8),
    blossom([138, 486], 35, 18),
    blossom([148, 620], 25, 44, 0.9),
    drop(60, 560, 17, 70),
    drop(214, 610, 16, 130),
    drop(256, 690, 15, 40),
    drop(74, 746, 16, 110),
    drop(190, 800, 14, 200),
    swallow([226, 778], 74, 152, -1),
    swallow([116, 868], 58, 172, -1),
  ].join('');
}

/* ── Chrysanthemum scroll (narrow gutters) ─────────────────────────────── */

function chrysanthemum([x, y], r) {
  let s = '';
  for (const [n, len, w, off] of [
    [14, 1, 0.34, 0],
    [11, 0.74, 0.3, 0.2],
    [8, 0.48, 0.26, 0.4],
  ])
    for (let i = 0; i < n; i++)
      s += petal([x, y], ((i + off) / n) * 360, r * len, r * w, 0, {
        tip: 0.6,
        veins: 0,
        line: 1.5,
      });
  return (
    s +
    press(
      [
        [x - 2.4, y],
        [x + 2.4, y],
      ],
      5.5,
      { a: 0.9, b: 0.9 },
    )
  );
}

function scroll() {
  const mid = 44;
  const pitch = 210;
  const height = 1470;
  let s = '';
  const stemAt = (y) => mid + 15 * Math.sin((y / pitch) * Math.PI);
  const pts = Array.from({ length: height / 15 + 5 }, (_, i) => [stemAt(i * 15 - 30), i * 15 - 30]);
  s += press(pts, 4.6, { a: 1, b: 1 });
  for (let k = 0; k * pitch < height + pitch; k++) {
    const side = k % 2 ? -1 : 1;
    const y = k * pitch + pitch / 2;
    const x = mid + side * 15;
    const c = (dx, dy) => [x - side * dx, y + dy];
    // A tendril curls into the hollow of each bend, with leaves pressed along the stem.
    s += press(
      [
        [stemAt(y - 88), y - 88],
        c(20, -72),
        c(40, -60),
        c(44, -42),
        c(32, -34),
        c(24, -43),
        c(31, -50),
      ],
      3.6,
      { a: 0.7 },
    );
    s += press(
      [[stemAt(y + 88), y + 88], c(20, 72), c(40, 60), c(44, 42), c(32, 34), c(24, 43), c(31, 50)],
      3.6,
      { a: 0.7 },
    );
    const leaf = (py, deg, len) =>
      petal([stemAt(py), py], deg, len, len * 0.42, len * 0.14 * side, {
        tip: 0.9,
        veins: 1,
        line: 1.9,
      });
    s +=
      leaf(y - 62, side * 62, 25) +
      leaf(y - 96, side * -42, 27) +
      leaf(y + 62, side * 118, 25) +
      leaf(y + 44, side * 82, 19);
    s += chrysanthemum([x - side * 4, y], 27);
  }
  return s;
}

/* ── Render ────────────────────────────────────────────────────────────── */

/** Pixels per CSS pixel at the largest size shown. */
const SCALE = 1.75;

async function render(name, width, height, art, rough = 3) {
  const body = art();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * SCALE}" height="${height * SCALE}" viewBox="0 0 ${width} ${height}"><defs>${defs.splice(0).join('')}<filter id="brush" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4" result="w"/><feDisplacementMap in="SourceGraphic" in2="w" scale="${rough}" xChannelSelector="R" yChannelSelector="G" result="d"/><feColorMatrix in="d" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -0.3333 -0.3333 -0.3334 1 0" result="ink"/><feTurbulence type="fractalNoise" baseFrequency="0.4" numOctaves="1" seed="9" result="n"/><feColorMatrix in="n" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -6 4.9" result="pits"/><feComposite in="ink" in2="pits" operator="in"/></filter></defs><g filter="url(#brush)">${body}</g></svg>`;
  const info = await sharp(Buffer.from(svg))
    .webp({ quality: 1, alphaQuality: 60, effort: 6 })
    .toFile(`${OUT}${name}.webp`);
  console.log(name, `${info.width}x${info.height}`, `${Math.round(info.size / 1024)} KB`);
}

mkdirSync(OUT, { recursive: true });
await render('lotus-pond', 360, 1000, lotusPond);
await render('apricot-branch', 360, 960, apricotBranch);
await render('chrysanthemum-scroll', 88, 1470, scroll, 2);
