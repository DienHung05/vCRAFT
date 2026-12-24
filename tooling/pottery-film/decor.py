"""Hoa lam brushwork, painted stroke by stroke with numpy.

Each stroke leaves two things on the canvas: how much pigment it laid down and *when*. The renderer turns the
second one into the painting animation, so a line appears along the path the brush takes, never as a wipe.

Channels of the returned image: wash density, wash time, line density, line time.
"""

import numpy as np

RNG = np.random.default_rng(7)


def _resample(points, n):
    p = np.asarray(points, float)
    if len(p) > 2:  # Catmull-Rom through the control points, so strokes bend like a brush and not like a ruler
        q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
        t = np.linspace(0, 1, 14, endpoint=False)[:, None]
        out = []
        for i in range(1, len(q) - 2):
            a, b, c, d = q[i - 1], q[i], q[i + 1], q[i + 2]
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
        p = np.vstack([*out, p[-1:]])
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    u = np.linspace(0, s[-1], n)
    return np.c_[np.interp(u, s, p[:, 0]), np.interp(u, s, p[:, 1])], s[-1]


class Canvas:
    """`width` units across is one repeat of the pattern (wraps around the pot), `height` units foot to lip."""

    def __init__(self, height, px=900, wrap=True):
        self.px, self.w, self.h, self.wrap = px, px, int(px * height), wrap
        self.a = np.zeros((self.h, self.w, 4), np.float32)
        self.a[..., 1] = self.a[..., 3] = 1
        self.track = []  # (time, x, y) of the brush, in units

    def _patches(self, pts, margin):
        shifts = (-1, 0, 1) if self.wrap else (0,)
        for k in shifts:
            q = (pts + [k, 0]) * self.px
            x0, y0 = np.floor(q.min(0) - margin).astype(int)
            x1, y1 = np.ceil(q.max(0) + margin).astype(int)
            x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, self.w), min(y1, self.h)
            if x0 < x1 and y0 < y1:
                yy, xx = np.mgrid[y0:y1, x0:x1]
                yield q, slice(y0, y1), slice(x0, x1), xx + 0.5, yy + 0.5

    def stroke(self, points, width, density=0.9, t=(0, 0), layer='line', taper=(0.25, 0.35), track=False, clear=False):
        """`width` and `density` are numbers or (start, middle, end) triples; width in units."""
        _, length = _resample(points, 8)
        n = int(np.clip(length * self.px / 1.6, 8, 420))
        pts, _ = _resample(points, n)
        u = np.linspace(0, 1, n)
        tri = lambda v: np.interp(u, [0, 0.5, 1], v) if np.ndim(v) else np.full(n, float(v))
        ends = np.clip(u / max(taper[0], 1e-3), 0, 1) ** 0.6 * np.clip((1 - u) / max(taper[1], 1e-3), 0, 1) ** 0.6
        half = tri(width) * self.px / 2 * np.maximum(ends, 0.05)
        if layer == 'line':
            half *= 1 + 0.10 * np.interp(u, np.linspace(0, 1, 9), RNG.normal(size=9))
        dens, ch = tri(density), 0 if layer == 'wash' else 2
        for q, ys, xs, xx, yy in self._patches(pts, half.max() + 6):
            best = np.full(xx.shape, 1e9)
            idx = np.zeros(xx.shape, int)
            for i in range(n):
                d = np.hypot(xx - q[i, 0], yy - q[i, 1]) - half[i]
                m = d < best
                best[m], idx[m] = d[m], i
            cover = np.clip(0.5 - best / 1.6, 0, 1)
            if clear:
                self.a[ys, xs, 0] *= 1 - cover
                self.a[ys, xs, 2] *= 1 - cover
                continue
            inside = np.clip(-best / np.maximum(half[idx], 1), 0, 1)
            # Cobalt pools where a wet stroke dries: a darker rim round a paler middle.
            pool = 1.12 - 0.34 * np.clip(inside * 2.2, 0, 1) if layer == 'wash' else 1
            d = cover * dens[idx] * pool
            tm = t[0] + (t[1] - t[0]) * u[idx]
            near = best < 4
            cur = self.a[ys, xs]
            new = d > cur[..., ch]
            fresh = near & (cur[..., ch] <= 0.01)
            cur[..., ch + 1] = np.where(new | fresh, tm, cur[..., ch + 1])
            cur[..., ch] = np.maximum(cur[..., ch], d)
        if track:
            for i in range(0, n, max(1, n // 12)):
                self.track.append((t[0] + (t[1] - t[0]) * u[i], pts[i, 0], pts[i, 1]))

    def ring(self, y, width, density=0.85, t=0.0):
        """A line round the pot, drawn with the brush held still and the wheel turning."""
        yy = (np.arange(self.h) + 0.5) / self.px
        d = np.abs(yy - y) - width / 2
        c = np.clip(0.5 - d * self.px / 1.6, 0, 1) * density
        row = c[:, None] * (1 + 0.06 * np.sin(np.arange(self.w) / self.w * 2 * np.pi)[None])
        new = row > self.a[..., 2]
        self.a[..., 3] = np.where((d[:, None] * self.px < 4) & (new | (self.a[..., 2] < 0.01)), t, self.a[..., 3])
        self.a[..., 2] = np.maximum(self.a[..., 2], row)

    # --- motifs -----------------------------------------------------------------------------------------------

    def petal(self, base, tip, width, bend=0.0, t=(0, 0), wash=(0.16, 0.30, 0.80), line=0.0105, track=False, veins=5):
        """One petal: a clear body, a wash that deepens to the tip, veins, then the outline in two pulls of the brush."""
        base, tip = np.array(base, float), np.array(tip, float)
        ax = tip - base
        nrm = np.array([-ax[1], ax[0]])
        q = np.array([0, .5, 1])[:, None]
        mid = (base + tip) / 2 + nrm * bend
        pts, _ = _resample([base, mid, tip], 40)
        u = np.linspace(0, 1, 40)
        # Full, cupped petal: widest above the middle, closing in a soft point.
        half = width / 2 * (0.42 + 0.58 * np.sin(np.pi * np.clip(u / 1.16, 0, 1)) ** 0.9) * np.sqrt(np.clip((1 - u) / 0.42, 0, 1)) ** 1.1
        g = np.gradient(pts, axis=0)
        nr = np.c_[-g[:, 1], g[:, 0]] / np.hypot(*g.T)[:, None]
        t0, t1 = t
        tm = t0 + (t1 - t0) * 0.6
        self.blade(pts, half, 1, (tm, t1), clear=True)
        self.blade(pts, half, wash, (tm, t1))
        for k in np.linspace(-0.62, 0.62, veins):
            self.stroke((pts + nr * (half * k)[:, None])[34 - int(6 * abs(k)):10:-4], (0.0052, 0.0036, 0.0015), 0.62, (t1, t1), taper=(0.05, 0.6))
        for k, side in enumerate((1, -1)):
            a = t0 + (tm - t0) * k / 2
            self.stroke((pts + nr * (half * side)[:, None])[::3], (line * 0.55, line * 1.0, line * 1.5), 1.0, (a, a + (tm - t0) / 2), track=track and k == 0, taper=(0.10, 0.04))

    def blade(self, pts, half, density, t, clear=False):
        """A wash whose half width is given at every point, for shapes one brush stroke cannot make."""
        n, hp = len(pts), half * self.px
        tri = np.interp(np.linspace(0, 1, n), [0, 0.5, 1], density) if np.ndim(density) else np.full(n, float(density))
        for q, ys, xs, xx, yy in self._patches(pts, hp.max() + 4):
            best, idx = np.full(xx.shape, 1e9), np.zeros(xx.shape, int)
            for i in range(n):
                d = np.hypot(xx - q[i, 0], yy - q[i, 1]) - hp[i]
                m = d < best
                best[m], idx[m] = d[m], i
            cover = np.clip(0.5 - best / 1.6, 0, 1)
            cur = self.a[ys, xs]
            if clear:
                cur[..., 0] *= 1 - cover
                cur[..., 2] *= 1 - cover
                continue
            d = cover * tri[idx]
            cur[..., 1] = np.where(best < 4, t[0] + (t[1] - t[0]) * idx / n, cur[..., 1])
            cur[..., 0] = np.maximum(cur[..., 0], d)

    def lotus(self, c, s, t=(0, 0), track=False):
        c = np.array(c, float)
        spec = [  # back to front: base offset, tip offset, width, bend
            (-.10, (-.34, 1.02), .44, .10), (.10, (.36, 1.00), .44, -.10), (0, (.02, 1.14), .48, 0),
            (-.16, (-.72, .80), .46, .02), (.16, (.74, .78), .46, -.02),
            (-.20, (-1.06, .36), .44, -.14), (.20, (1.08, .33), .44, .14),
            (-.12, (-.44, .74), .54, .04), (.12, (.46, .72), .54, -.04),
            (0, (.01, .72), .60, 0),
            (-.10, (-.66, .06), .30, -.22), (.12, (.70, .04), .30, .22),
        ]
        n = len(spec)
        for i, (bx, tip, w, bend) in enumerate(spec):
            a = t[0] + (t[1] - t[0]) * i / n
            self.petal(c + [bx * s, 0], c + np.array(tip) * s, w * s, bend, (a, a + (t[1] - t[0]) / n), track=track)

    def leaf(self, c, rx, ry, tilt=0.0, t=(0, 0), track=False):
        """A lotus leaf seen from the side: a rippled disc, dark at the rim, veins running to the stem."""
        th = np.linspace(0, 2 * np.pi, 60)
        wob = 1 + 0.055 * np.sin(5 * th + 1) + 0.035 * np.sin(9 * th + tilt * 7)
        rot = np.array([[np.cos(tilt), -np.sin(tilt)], [np.sin(tilt), np.cos(tilt)]])
        edge = np.c_[np.cos(th) * rx * wob, np.sin(th) * ry * wob] @ rot.T + c
        heart = np.array(c) + rot @ np.array([0, ry * 0.28])
        t0, t1 = t
        for q, ys, xs, xx, yy in self._patches(edge, 4):
            v = (np.stack([xx, yy], -1) - (q.mean(0) if False else (heart + (q[0] / self.px - edge[0])) * self.px)) / self.px
            v = v @ rot
            ang = np.arctan2(v[..., 1], v[..., 0])
            e = (edge - heart) @ rot
            ea, er = np.arctan2(e[:, 1], e[:, 0]), np.hypot(*e.T)
            o = np.argsort(ea)
            lim = np.interp(ang, ea[o], er[o], period=2 * np.pi)
            rr = np.hypot(v[..., 0], v[..., 1]) / lim
            cov = np.clip((1 - rr) * lim * self.px / 1.6 + 0.5, 0, 1)
            fan = 0.5 + 0.5 * np.cos(ang * 13)
            d = cov * (0.34 + 0.52 * rr**1.5 + 0.14 * fan * rr)
            cur = self.a[ys, xs]
            cur[..., 2] *= 1 - cov
            cur[..., 0] = cur[..., 0] * (1 - cov) + d
            sweep = (ang + np.pi) / (2 * np.pi)
            cur[..., 1] = np.where(cov > 0, t0 + (t1 - t0) * (0.35 + 0.65 * sweep), cur[..., 1])
        half = t0 + (t1 - t0) * 0.35
        self.stroke(edge[::4], 0.0115, 1.0, (t0, half), taper=(0.02, 0.02), track=track)
        for k in np.linspace(0, 2 * np.pi, 13, endpoint=False):
            end = edge[int(k / (2 * np.pi) * 59)]
            self.stroke([heart, (heart + end) / 2 + rot @ np.array([0.0, 0.01]), heart * 0.08 + end * 0.92], (0.010, 0.0065, 0.0035), 1.0, (half, t1), taper=(0.05, 0.5))

    def stem(self, pts, t=(0, 0), track=False):
        self.stroke(pts, (0.019, 0.017, 0.021), 0.85, t, taper=(0.04, 0.04), track=track)
        p, _ = _resample(pts, 16)
        for i, q in enumerate(p[1:-1]):
            side = 0.011 if i % 2 else -0.011
            self.stroke([q + [side, 0], q + [side * 1.7, 0.003]], 0.006, 0.8, (t[1], t[1]), taper=(0.3, 0.3))

    def lappets(self, y, height, count, t=(0, 0), down=False):
        """A border of upright (or hanging) lotus panels."""
        sgn = -1 if down else 1
        w = 1 / count
        for i in range(count):
            x = (i + 0.5) * w
            a = t[0] + (t[1] - t[0]) * i / count
            for scale, lw, dens in ((1, 0.012, 1.0), (0.72, 0.0065, 0.85)):
                hw, hh = w * 0.46 * scale, height * scale
                y0 = y + sgn * (height - hh) * 0.15
                self.stroke([(x - hw, y0), (x - hw * 0.98, y0 + sgn * hh * 0.55), (x - hw * 0.45, y0 + sgn * hh * 0.86), (x, y0 + sgn * hh)], lw, dens, (a, a), taper=(0.02, 0.06))
                self.stroke([(x + hw, y0), (x + hw * 0.98, y0 + sgn * hh * 0.55), (x + hw * 0.45, y0 + sgn * hh * 0.86), (x, y0 + sgn * hh)], lw, dens, (a, a), taper=(0.02, 0.06))
            self.stroke([(x, y + sgn * height * 0.10), (x, y + sgn * height * 0.58)], (w * 0.40, w * 0.36, w * 0.05), (0.95, 0.62, 0.35), (a, a), 'wash', taper=(0.15, 0.5))

    def waves(self, y, t=(0, 0)):
        for k, (dx, dy, ln) in enumerate(((0.10, 0, 0.26), (0.42, 0.016, 0.34), (0.80, 0.004, 0.24), (0.24, 0.034, 0.18), (0.64, 0.038, 0.2))):
            x = dx - ln / 2
            self.stroke([(x, y + dy), (x + ln * 0.3, y + dy + 0.010), (x + ln * 0.65, y + dy - 0.006), (x + ln, y + dy + 0.004)], (0.004, 0.009, 0.004), 0.6, t)

    def dragonfly(self, c, s, t=(0, 0)):
        c = np.array(c, float)
        for a, ln in ((0.35, 1.0), (-0.12, 0.9), (np.pi - 0.05, 0.9), (np.pi - 0.55, 1.0)):
            d = np.array([np.cos(a), np.sin(a)]) * s * ln
            self.stroke([c, c + d * 0.55, c + d], (0.012, 0.028, 0.02), (0.35, 0.22, 0.18), t, 'wash', taper=(0.3, 0.4))
            self.stroke([c, c + d * 0.55 + [0, 0.006], c + d], 0.0036, 0.8, t)
        self.stroke([c + [-0.02 * s, 0.22 * s], c, c + [0.10 * s, -0.95 * s]], (0.016, 0.010, 0.006), 0.95, t, taper=(0.1, 0.3))


def reed(cv, x, y0, h, lean, t):
    """Long grass blades: one loaded stroke each, thick to thin."""
    for k, (dx, f, l) in enumerate(((0, 1, lean), (0.018, 0.78, lean + 0.05), (-0.016, 0.62, lean - 0.07))):
        cv.stroke([(x + dx, y0), (x + dx + l * h * 0.35, y0 + h * f * 0.6), (x + dx + l * h * 1.15, y0 + h * f)], (0.022, 0.016, 0.004), (0.9, 0.6, 0.5), t, 'wash', taper=(0.06, 0.6))


def pond(cv, y0, y1, t=(0.0, 1.0)):
    """The lotus pond between two heights: water and stems first, then leaves, buds and last the open flowers."""
    h = y1 - y0
    s = min(h * 0.33, 0.265)
    T = lambda a, b: (t[0] + (t[1] - t[0]) * a, t[0] + (t[1] - t[0]) * b)
    lx, ly = min(0.235, h * 0.42), min(h * 0.19, 0.150)
    bloom = np.array([0.50, y0 + h * 0.52])
    leaf_a, leaf_b, leaf_c = np.array([0.175, y0 + h * 0.36]), np.array([0.815, y0 + h * 0.25]), np.array([0.985, y0 + h * 0.60])
    bud = np.array([0.785, y0 + h * 0.68])
    cv.waves(y0 + 0.012, T(0.0, 0.05))
    reed(cv, 0.60, y0 + 0.01, h * 0.42, 0.16, T(0.0, 0.05))
    reed(cv, 0.35, y0 + 0.01, h * 0.34, -0.22, T(0.02, 0.07))
    cv.stem([(0.98, y0 + 0.02), (1.00, y0 + h * 0.3), leaf_c], T(0.02, 0.08))
    cv.stem([(0.47, y0 + 0.02), (0.452, y0 + h * 0.28), bloom], T(0.02, 0.12), True)
    cv.stem([(0.23, y0 + 0.02), (0.245, y0 + h * 0.2), leaf_a], T(0.08, 0.14))
    cv.stem([(0.73, y0 + 0.02), (0.715, y0 + h * 0.35), bud], T(0.12, 0.2))
    cv.leaf(leaf_c, lx * 0.72, ly * 0.72, 0.1, T(0.14, 0.2))
    cv.leaf(leaf_a, lx, ly, 0.16, T(0.2, 0.36), True)
    cv.leaf(leaf_b, lx * 0.86, ly * 0.80, -0.2, T(0.36, 0.5), True)
    for tip, w, bend in (((-0.10, 0.70), 0.30, 0.10), ((0.12, 0.70), 0.30, -0.10), ((0.0, 0.76), 0.34, 0)):
        cv.petal(bud + [tip[0] * s * 0.4, -0.01], bud + np.array(tip) * s, s * w, bend, T(0.5, 0.56), veins=3)
    cv.lotus(bloom, s, T(0.56, 1.0), True)
    if h > 0.6:
        cv.dragonfly((0.20, y0 + h * 0.83), 0.105, T(0.5, 0.56))


def paint(kind, height):
    """`height` is the pot's outline length in units of one repeat at the belly."""
    if kind == 'plate':
        cv = Canvas(1.0, 1300, wrap=False)
        c = np.array([0.5, 0.5])
        yy, xx = np.mgrid[0:1300, 0:1300] + 0.5
        rad = np.hypot(xx - 650, yy - 650) / 1300
        for r, w, d in ((0.470, 0.016, 0.95), (0.448, 0.004, 0.8), (0.372, 0.004, 0.8), (0.358, 0.009, 0.95)):
            cv.a[..., 2] = np.maximum(cv.a[..., 2], np.clip(0.5 - (np.abs(rad - r) - w / 2) * 1300 / 1.6, 0, 1) * d)
        cv.a[..., 3] = np.where(rad > 0.345, 0, cv.a[..., 3])
        for k in range(26):
            a = k / 26 * 2 * np.pi
            e = np.array([np.cos(a), np.sin(a)])
            n = np.array([-e[1], e[0]])
            for sgn in (1, -1):
                cv.stroke([c + e * 0.379 + n * sgn * 0.040, c + e * 0.412 + n * sgn * 0.040, c + e * 0.442], 0.007, 0.9, (0, 0), taper=(0.05, 0.08))
            cv.stroke([c + e * 0.380, c + e * 0.424], (0.036, 0.030, 0.008), (0.9, 0.6, 0.3), (0, 0), 'wash')
        px = 840  # the medallion: the same pond, cut by the inner ring
        sub = Canvas(1.0, px)
        pond(sub, 0.14, 0.90, (0.03, 1.0))
        o = np.arange(1300) - 650 + px // 2
        inside = rad < 0.354
        tile = sub.a[np.clip(o, 0, px - 1)][:, o % px]
        tile[(o < 0) | (o >= px)] = (0, 1, 0, 1)
        cv.a[inside] = tile[inside]
        k = px / 1300
        cv.track = [(t, 0.5 + (x - 0.5) * k, 0.5 + (y - 0.5) * k) for t, x, y in sub.track]
        return cv
    cv = Canvas(height)
    H = height
    if kind == 'vase':
        cv.ring(0.035 * H, 0.016); cv.ring(0.055 * H, 0.005)
        cv.lappets(0.068 * H, 0.125 * H, 5)
        cv.ring(0.205 * H, 0.005); cv.ring(0.218 * H, 0.010)
        pond(cv, 0.235 * H, 0.70 * H, (0.02, 1))
        cv.ring(0.722 * H, 0.010); cv.ring(0.735 * H, 0.004)
        cv.lappets(0.835 * H, 0.090 * H, 6, down=True)
        cv.ring(0.842 * H, 0.012); cv.ring(0.975 * H, 0.030, 0.8)
    elif kind == 'jar':
        cv.ring(0.05 * H, 0.014); cv.ring(0.075 * H, 0.005)
        cv.lappets(0.09 * H, 0.11 * H, 6)
        cv.ring(0.215 * H, 0.008)
        pond(cv, 0.235 * H, 0.77 * H, (0.02, 1))
        cv.ring(0.80 * H, 0.008); cv.ring(0.815 * H, 0.004)
        cv.lappets(0.90 * H, 0.070 * H, 7, down=True)
        cv.ring(0.905 * H, 0.010)
    elif kind in ('bowl', 'cup', 'other'):
        lo, hi = {'bowl': (0.34, 0.92), 'cup': (0.17, 0.90), 'other': (0.17, 0.80)}[kind]
        cv.ring((lo - 0.035) * H, 0.010); cv.ring((lo - 0.012) * H, 0.004)
        pond(cv, lo * H, hi * H, (0.02, 1))
        cv.ring((hi + 0.03) * H, 0.004); cv.ring((hi + 0.055) * H, 0.012)
    return cv
