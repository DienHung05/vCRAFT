"""Path-traced films of a pot being made. Runs inside Blender:

    blender -b -P render.py -- --kind vase --stage throw --out DIR [--frames 60] [--size 560x700] [--only 0,30]

One lathe mesh with a real wall is rebuilt on every frame. The clay is never cross-faded between silhouettes: each
pull travels from the foot to the lip, the wall under the fingers is already thin, the wall above is still thick,
and the wall thickness is solved so the volume of clay stays the same.
"""

import argparse
import math
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import decor  # noqa: E402

A = argparse.ArgumentParser()
A.add_argument('--kind', default='vase')
A.add_argument('--stage', default='throw')
A.add_argument('--glaze', default='lam')
A.add_argument('--out', required=True)
A.add_argument('--frames', type=int, default=60)
A.add_argument('--size', default='560x700')
A.add_argument('--samples', type=int, default=48)
A.add_argument('--only', default='')
A.add_argument('--loop', action='store_true', help='finish: a seamless third of a turn at constant speed')
A.add_argument('--lead', action='store_true', help='finish: ends at the speed --loop turns at, so the two join')
args = A.parse_args(sys.argv[sys.argv.index('--') + 1:])

NV, NL, NI, NF, SEG = 120, 9, 80, 14, 216

# --- shapes ----------------------------------------------------------------------------------------------------
# Outer outlines (radius, height) from foot to lip, and how the thrower gets there: every list is one pull.
FINAL = {
    'vase': [(.335, 0), (.345, .05), (.355, .16), (.42, .42), (.545, .80), (.635, 1.13), (.625, 1.37), (.50, 1.57), (.315, 1.69), (.235, 1.77), (.222, 1.86), (.245, 1.94), (.30, 1.99)],
    'jar': [(.40, 0), (.41, .05), (.47, .18), (.62, .45), (.71, .74), (.69, .98), (.56, 1.15), (.44, 1.23), (.415, 1.29), (.43, 1.35), (.455, 1.38)],
    'bowl': [(.30, 0), (.305, .09), (.36, .13), (.56, .24), (.75, .43), (.86, .66), (.90, .80), (.925, .86)],
    'cup': [(.34, 0), (.35, .05), (.43, .12), (.495, .27), (.515, .50), (.505, .78), (.515, .98), (.53, 1.04)],
    'plate': [(.42, 0), (.43, .055), (.50, .085), (.70, .115), (.88, .165), (1.0, .235), (1.06, .262)],
    'other': [(.42, 0), (.43, .05), (.54, .14), (.72, .36), (.76, .58), (.68, .80), (.53, .93), (.47, .97), (.48, 1.03), (.505, 1.06)],
}
R0 = {'vase': .60, 'jar': .64, 'bowl': .56, 'cup': .46, 'plate': .66, 'other': .60}[args.kind]


def pulls(kind):
    r, f = R0, FINAL[kind]
    top = f[-1][1]
    dome = [(r, 0), (r * 1.06, r * .16), (r * 1.0, r * .52), (r * .80, r * .82), (r * .46, r * .97), (r * .16, r * 1.0)]
    ring = [(r * .98, 0), (r * 1.03, r * .16), (r * 1.03, r * .42), (r * .98, r * .66), (r * .90, r * .78), (r * .78, r * .82)]
    if kind == 'plate':
        return [dome, ring, [(.60, 0), (.62, .06), (.70, .15), (.80, .27), (.88, .37), (.92, .41)], f]
    if kind == 'bowl':
        return [dome, ring, [(.42, 0), (.44, .09), (.50, .25), (.55, .46), (.59, .66), (.61, .78)], f]
    if kind == 'cup':
        return [dome, ring, [(.42, 0), (.43, .10), (.44, .34), (.43, .62), (.42, .88), (.42, .98)], f]
    h = top * .72
    low = [(r * .92, 0), (r * .94, .08), (r * .90, h * .3), (r * .84, h * .62), (r * .78, h * .92), (r * .76, h)]
    tall = [(f[0][0] * 1.15, 0), (f[1][0] * 1.16, .08), (r * .76, top * .3), (r * .72, top * .62), (r * .62, top * .92), (r * .60, top * .985)]
    k = [dome, ring, low, tall]
    if kind == 'vase':  # belly pushed out from inside first, then the neck is collared in
        k.append([(a, b * .97) if b < 1.4 else (max(a, .47 - (b - 1.4) * .12), b * .97) for a, b in f])
    k.append(f)
    return k


def spline(points, n):
    p, _ = decor._resample(points, n)
    return p


def smooth(t, a=0.0, b=1.0):
    x = np.clip((np.asarray(t, float) - a) / (b - a), 0, 1)
    return x * x * (3 - 2 * x)


KEYS = [spline(k, NV) for k in pulls(args.kind)]
V = np.linspace(0, 1, NV)
FINISHED = KEYS[-1]
FLOOR = {'plate': .125, 'bowl': .11}.get(args.kind, .07)


def outline(outer, wall, openness, floor):
    """Closed half-outline: under the foot, up the outside, over the lip, down the inside to the floor."""
    g = np.gradient(outer, axis=0)
    n = np.c_[-g[:, 1], g[:, 0]] / np.maximum(np.hypot(*g.T), 1e-6)[:, None]
    wall = np.minimum(wall, np.maximum(outer[:, 0] - .012, .004))
    inner = outer + n * wall[:, None]
    inner[:, 0] = np.maximum(inner[:, 0], .012)
    a, b = outer[-1], inner[-1]
    m, rad = (a + b) / 2, max(np.hypot(*(a - b)) / 2, .003)
    th0 = math.atan2(a[1] - m[1], a[0] - m[0])
    th = th0 + np.linspace(0, math.pi, NL + 2)[1:-1]
    lip = m + np.c_[np.cos(th), np.sin(th)] * rad
    # Inside: keep the part above the floor, rounded into it.
    keep = inner[::-1]
    z = np.maximum(keep[:, 1], floor)
    stop = np.argmax(keep[:, 1] <= floor) if (keep[:, 1] <= floor).any() else len(keep) - 1
    path = np.c_[keep[: stop + 1, 0], z[: stop + 1]]
    u = np.linspace(0, 1, NI)
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(path, axis=0).T))]
    s = s / max(s[-1], 1e-6)
    ins = np.c_[np.interp(u, s, path[:, 0]), np.interp(u, s, path[:, 1])]
    k = np.linspace(1, 0, NF + 1)[1:]
    flo = np.c_[ins[-1, 0] * k, np.full(NF, ins[-1, 1])]
    ins = np.vstack([ins, flo])
    cor = np.hypot(ins[:, 0] - ins[NI - 1, 0], ins[:, 1] - ins[NI - 1, 1])
    ins[:, 1] += .03 * np.exp(-(cor / .06) ** 2)
    if openness < 1:  # solid clay: the top closes over, then the thumbs sink in
        q = np.linspace(1, 0, len(ins))
        r1, z1 = lip[-1]
        w = smooth(openness, 0, .45), smooth(openness, .12, 1)
        a = outer[-1]
        cap = np.linspace(1, 0, NL + len(ins) + 1)[1:]
        over = np.c_[a[0] * cap, a[1] + .22 * a[0] * (1 - cap**2)]
        lip = lip * w[0] + over[:NL] * (1 - w[0])
        solid = over[NL:]
        ins = np.c_[solid[:, 0] * (1 - w[0]) + ins[:, 0] * w[0], solid[:, 1] * (1 - w[1]) + ins[:, 1] * w[1]]
    foot = np.array([[0, .012], [outer[0, 0] * .80, .012], [outer[0, 0] * .86, 0], [outer[0, 0] * .985, 0]])
    return np.vstack([foot, outer, lip, ins])


def volume(p):
    r, z = p[:, 0], p[:, 1]
    return abs(np.sum(math.pi / 3 * np.diff(z) * (r[1:] ** 2 + r[1:] * r[:-1] + r[:-1] ** 2)))


V0 = volume(outline(KEYS[0], np.full(NV, .2), 0, .1))


def solve_wall(outer, shape, openness, floor, target):
    lo, hi = .02, .6
    for _ in range(16):
        mid = (lo + hi) / 2
        if volume(outline(outer, shape * mid, openness, floor)) < target:
            lo = mid
        else:
            hi = mid
    return shape * (lo + hi) / 2


def thrown(p):
    """The clay at progress p (0 centred lump .. 1 finished form)."""
    n = len(KEYS) - 1
    x = min(p * n, n - 1e-6)
    k, q = int(x), x - int(x)
    a, b = KEYS[k], KEYS[k + 1]
    fingers = -.26 + 1.52 * (.4 * smooth(q) + .6 * q)
    w = np.full(NV, smooth(q)) if k == 0 else 1 - smooth(V, fingers - .26, fingers + .26)
    ra = a[:, 0] * (1 - w) + b[:, 0] * w
    dz = np.diff(a[:, 1]) * (1 - w[1:]) + np.diff(b[:, 1]) * w[1:]
    z = np.r_[0, np.cumsum(dz)]
    press = smooth(q, 0, .12) * (1 - smooth(q, .88, 1)) * (0 if k == 0 else 1)
    ra = ra + press * (.030 * np.exp(-(((V - fingers - .075) / .05) ** 2)) - .020 * np.exp(-(((V - fingers) / .035) ** 2)))
    openness = float(smooth(q)) if k == 0 else 1.0
    floor = KEYS[1][-1, 1] * (1 - openness) + FLOOR * openness
    thick = np.where(k == 0, 1, 1 + (1 - w) * .9 / max(k, 1)) * (1.25 - .45 * V)
    outer = np.c_[ra, z]
    loss = 1 - .10 * p  # slip carried off on the hands and trimmings
    wall = solve_wall(outer, thick, openness, floor, V0 * loss)
    cap = .30 * (1 - p) + (.050 if args.kind != 'plate' else .055)
    return outline(outer, np.minimum(wall, cap), openness, floor), fingers if k else None


# --- scene helpers ----------------------------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = scene.collection


def srgb(h, a=1.0):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c], a)


def add(name, data, loc=(0, 0, 0), rot=(0, 0, 0)):
    o = bpy.data.objects.new(name, data)
    o.location, o.rotation_euler = loc, rot
    col.objects.link(o)
    return o


class Nodes:
    """Tiny helper so the shader below reads like arithmetic."""

    def __init__(self, name):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.t = self.m.node_tree
        self.t.nodes.clear()
        self.out = self.t.nodes.new('ShaderNodeOutputMaterial')
        self.b = self.t.nodes.new('ShaderNodeBsdfPrincipled')
        self.t.links.new(self.b.outputs[0], self.out.inputs[0])

    def node(self, kind, **props):
        n = self.t.nodes.new('ShaderNode' + kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def put(self, sock, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.t.links.new(v, sock)
        else:
            sock.default_value = v

    def math(self, op, a, b=0.0, clamp=False):
        n = self.node('Math', operation=op, use_clamp=clamp)
        self.put(n.inputs[0], a)
        self.put(n.inputs[1], b)
        return n.outputs[0]

    def ramp(self, x, a, b, lo=0.0, hi=1.0):
        n = self.node('MapRange', interpolation_type='SMOOTHSTEP')
        for i, v in enumerate((x, a, b, lo, hi)):
            self.put(n.inputs[i], v)
        return n.outputs[0]

    def mix(self, f, a, b, mode='MIX'):
        n = self.node('Mix', data_type='RGBA', blend_type=mode, clamp_factor=True)
        self.put(n.inputs[0], f)
        self.put(n.inputs[6], a)
        self.put(n.inputs[7], b)
        return n.outputs[2]

    def noise(self, vec, scale, detail=4.0, rough=.55):
        n = self.node('TexNoise')
        self.put(n.inputs['Vector'], vec)
        n.inputs['Scale'].default_value, n.inputs['Detail'].default_value, n.inputs['Roughness'].default_value = scale, detail, rough
        return n.outputs[0]

    def value(self, name, v=0.0):
        n = self.node('Value', name=name, label=name)
        n.outputs[0].default_value = v
        return n.outputs[0]

    def attr(self, name):
        return self.node('Attribute', attribute_name=name).outputs['Fac']


def set_value(mat, name, v):
    mat.node_tree.nodes[name].outputs[0].default_value = float(v)


def simple(name, color, rough=.8, bump=0.0, scale=20.0, vary=.25, stretch=(1, 1, 1), metallic=0.0):
    n = Nodes(name)
    mp = n.node('Mapping')
    n.put(mp.inputs[0], n.node('TexCoord').outputs['Object'])
    mp.inputs['Scale'].default_value = stretch
    tex = n.noise(mp.outputs[0], scale, 8)
    base = srgb(color)
    dark = (*[c * (1 - vary) for c in base[:3]], 1)
    light = (*[min(1, c * (1 + vary)) for c in base[:3]], 1)
    n.put(n.b.inputs['Base Color'], n.mix(n.ramp(tex, .3, .7), dark, light))
    n.put(n.b.inputs['Roughness'], rough)
    n.b.inputs['Metallic'].default_value = metallic
    if bump:
        bn = n.node('Bump')
        bn.inputs['Strength'].default_value, bn.inputs['Distance'].default_value = bump, .02
        n.put(bn.inputs['Height'], tex)
        n.put(n.b.inputs['Normal'], bn.outputs[0])
    return n.m


def cube(name, size, loc, mat, rot=(0, 0, 0), bevel=.01):
    x, y, z = (s / 2 for s in size)
    me = bpy.data.meshes.new(name)
    v = [(a, b, c) for a in (-x, x) for b in (-y, y) for c in (-z, z)]
    me.from_pydata(v, [], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
    me.materials.append(mat)
    o = add(name, me, loc, rot)
    if bevel:
        b = o.modifiers.new('b', 'BEVEL')
        b.width, b.segments = bevel, 3
    return o


def lathe(name, prof, mat, seg=128, loc=(0, 0, 0)):
    a = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    p = np.asarray(prof, float)
    co = np.stack([np.outer(p[:, 0], np.cos(a)), np.outer(p[:, 0], np.sin(a)), np.repeat(p[:, 1:2], seg, 1)], -1).reshape(-1, 3)
    i, j = np.meshgrid(np.arange(len(p) - 1), np.arange(seg), indexing='ij')
    k = (j + 1) % seg
    f = np.stack([i * seg + j, i * seg + k, (i + 1) * seg + k, (i + 1) * seg + j], -1).reshape(-1, 4)
    me = bpy.data.meshes.new(name)
    me.from_pydata(co.tolist(), [], f.tolist())
    me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
    me.materials.append(mat)
    return add(name, me, loc)


def area(name, loc, target, size, power, color, spread=180):
    d = bpy.data.lights.new(name, 'AREA')
    d.shape, d.size, d.size_y, d.energy, d.color, d.spread = 'RECTANGLE', size[0], size[1], power, srgb(color)[:3], math.radians(spread)
    o = add(name, d, loc)
    aim(o, target)
    return o


def aim(o, target):
    from mathutils import Vector
    o.rotation_euler = (Vector(target) - o.location).to_track_quat('-Z', 'Y').to_euler()


# --- the pot ----------------------------------------------------------------------------------------------------
NP = 4 + NV + NL + NI + NF
theta = np.linspace(0, 2 * np.pi, SEG, endpoint=False)
arc = np.r_[0, np.cumsum(np.hypot(*np.diff(FINISHED, axis=0).T))]
ARC = arc / arc[-1]
BELLY = FINISHED[:, 0].max()
REPEAT = 2 * math.pi * BELLY / 3 * (.94 if args.kind in ('bowl', 'cup') else 1)


def build_pot(mat):
    me = bpy.data.meshes.new('pot')
    i, j = np.meshgrid(np.arange(NP - 1), np.arange(SEG), indexing='ij')
    k = (j + 1) % SEG
    f = np.stack([i * SEG + j, i * SEG + k, (i + 1) * SEG + k, (i + 1) * SEG + j], -1).reshape(-1, 4)
    me.from_pydata(np.zeros((NP * SEG, 3)).tolist(), [], f.tolist())
    me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
    prof = outline(FINISHED, np.full(NV, .05), 1, FLOOR)
    lv = np.r_[np.zeros(4), ARC, np.ones(NL), np.linspace(1, .05, NI + NF)]
    painted = np.zeros(NP)
    if args.kind == 'plate':
        painted[4 + NV + NL:] = 1
    else:
        painted[4:4 + NV] = 1
    uv = me.uv_layers.new(name='UVMap')
    jj = np.stack([j, j + 1, j + 1, j], -1).reshape(-1)
    ii = np.stack([i, i, i + 1, i + 1], -1).reshape(-1)
    if args.kind == 'plate':
        r = prof[ii, 0] / BELLY * .5
        a = jj / SEG * 2 * np.pi
        # Seen from the front the picture stands upright: canvas y runs away from the camera.
        co = np.c_[.5 + r * np.cos(a), .5 + r * np.sin(a)]
    else:
        co = np.c_[jj / SEG * 3, lv[ii]]
    uv.data.foreach_set('uv', co.astype(np.float32).ravel())
    foot = np.zeros(NP)
    foot[:6] = 1
    inside = np.r_[np.zeros(4 + NV), np.linspace(0, 1, NL), np.ones(NI + NF)]
    for name, val in (('lv', lv), ('painted', painted), ('foot', foot), ('inside', inside)):
        me.attributes.new(name, 'FLOAT', 'POINT').data.foreach_set('value', np.repeat(val, SEG).astype(np.float32))
    me.materials.append(mat)
    return add('pot', me)


RNG = np.random.default_rng(3)
_ph = RNG.uniform(0, 2 * np.pi, (12, 3))


def shape_pot(ob, prof, rings=0.0, lump=0.0, squash=1.0):
    r = np.repeat(prof[:, :1], SEG, 1)
    z = np.repeat(prof[:, 1:2], SEG, 1)
    lv = np.r_[np.zeros(4), V, np.ones(NL), np.linspace(1, 0, NI + NF)][:, None]
    if rings:  # finger marks: one spiral climbing the wall, uneven along the way
        g = np.sin((lv + .035 * np.sin(lv * 9)) * 2 * np.pi * 15 - theta[None]) + .45 * np.sin(lv * 2 * np.pi * 37 - 2 * theta[None] + 1) + .5 * np.sin(lv * 2 * np.pi * 6.3 + theta[None])
        amp = .0034 * rings * (.55 + .45 * np.sin(lv * 13 + 2 * np.sin(theta[None])))
        fade = np.clip(np.minimum(lv, 1.02 - lv) * 9, 0, 1)
        r = r + g * amp * fade
        z = z + .006 * rings * np.sin(theta[None] * 2 + 1) * lv**4
    x, y = r * np.cos(theta), r * np.sin(theta)
    if lump:  # a slapped-down ball of clay: broad dents, off centre
        p = np.stack([x, y, z], -1)
        d = 0
        for i, (a, b, c) in enumerate(_ph):
            f = 1.6 + i * .55
            d = d + np.sin(p[..., 0] * f * np.cos(a) + p[..., 1] * f * np.sin(a) + p[..., 2] * f * 1.3 * np.cos(b) + c) / (1 + i * .5)
        k = 1 + .115 * lump * d
        x, y, z = x * k + .10 * lump, y * k, z * (1 + .10 * lump * d) * (1 + .10 * lump)
        z = np.maximum(z, 0)
    co = np.stack([x, y, z * squash], -1).reshape(-1, 3).astype(np.float32)
    ob.data.vertices.foreach_set('co', co.ravel())
    ob.data.update()


GLAZES = {  # body colour, light wash, deep line
    'lam': ('#eef1ee', '#86a5d3', '#12307c'),
    'trang': ('#efe8d8', '#cdbb98', '#9c8458'),
    'ngoc': ('#a9c4ae', '#7fa58f', '#43705f'),
    'nau': ('#7a4422', '#4a2412', '#1f0d07'),
    'hoanau': ('#ebe0ca', '#b07a48', '#5b2c14'),
    'ran': ('#e6ddc8', '#93a6bd', '#2b4678'),
}


def glow(n, x):
    """Colour of hot clay: black, dull red at 700 C, orange, then straw yellow near 1250 C."""
    r = n.node('ValToRGB')
    n.put(r.inputs[0], x)
    e = r.color_ramp.elements
    stops = [(0, '#050100'), (.22, '#3a0903'), (.45, '#a02a08'), (.68, '#e8671a'), (.87, '#fdaa48'), (1, '#ffd994')]
    for i, (pos, c) in enumerate(stops):
        el = e[i] if i < 2 else e.new(pos)
        el.position, el.color = pos, srgb(c)
    return r.outputs[0]


def pot_material(img):
    n = Nodes('pot')
    lv, painted, foot, inside = (n.attr(a) for a in ('lv', 'painted', 'foot', 'inside'))
    obj = n.node('TexCoord').outputs['Object']
    n.value('now'), n.value('wet'), n.value('coat'), n.value('fired'), n.value('heat'), n.value('sheen')
    val = lambda k: n.t.nodes[k].outputs[0]
    # Clay: wet grey-buff, bone dry pinkish buff like the greenware on the drying racks of Bat Trang.
    cloud = n.noise(obj, 3.2, 6)
    grain = n.noise(obj, 95, 4, .7)
    # The lip is thin and dries first, so the damp edge walks down the wall.
    front = n.math('ADD', lv, n.math('MULTIPLY', n.math('SUBTRACT', cloud, .5), .55))
    wet = n.ramp(front, n.math('SUBTRACT', n.math('MULTIPLY', val('wet'), 1.75), .38), n.math('SUBTRACT', n.math('MULTIPLY', val('wet'), 1.75), .08), 1, 0)
    wet = n.math('MULTIPLY', wet, n.ramp(val('wet'), 0, .04))
    dry_c = n.mix(n.ramp(cloud, .3, .7), srgb('#d3b8a2'), srgb('#dfc8b4'))
    wet_c = n.mix(n.ramp(cloud, .3, .7), srgb('#8d8072'), srgb('#a29486'))
    clay = n.mix(n.math('MULTIPLY', n.ramp(grain, .35, .75), .16), n.mix(wet, dry_c, wet_c), srgb('#6d5a4b'))
    # Brushwork
    tex = n.node('TexImage', image=img, interpolation='Cubic', extension='REPEAT')
    n.put(tex.inputs[0], n.node('UVMap', uv_map='UVMap').outputs[0])
    sep = n.node('SeparateColor')
    n.put(sep.inputs[0], tex.outputs[0])
    wash_d, wash_t, line_d = sep.outputs[0], sep.outputs[1], sep.outputs[2]
    line_t = tex.outputs[1]
    shown = lambda d, t: n.math('MULTIPLY', n.math('MULTIPLY', d, painted), n.ramp(t, n.math('SUBTRACT', val('now'), .012), n.math('ADD', val('now'), .002), 1, 0))
    wash, line = shown(wash_d, wash_t), shown(line_d, line_t)
    ink = n.math('MAXIMUM', wash, line)
    raw = n.mix(n.math('MULTIPLY', ink, .92), clay, srgb('#3d3b45'))
    # Sprayed raw glaze: specks that join into a chalky coat and hide the drawing.
    speck = n.noise(obj, 120, 2, .6)
    patch = n.noise(obj, 5, 3)
    cover = n.math('SUBTRACT', n.math('MULTIPLY', val('coat'), 2.3), n.math('ADD', n.math('MULTIPLY', lv, .55), n.math('MULTIPLY', patch, .6)))
    coat = n.ramp(speck, n.math('SUBTRACT', .92, cover), n.math('SUBTRACT', 1.12, cover))
    coat = n.math('MULTIPLY', n.math('MULTIPLY', coat, n.ramp(val('coat'), 0, .03)), n.math('SUBTRACT', 1, foot))
    raw = n.mix(n.math('MULTIPLY', coat, .955), raw, n.mix(n.ramp(patch, .35, .65), srgb('#e4dcd2'), srgb('#eee8e0')))
    # Fired: melted glaze over cobalt (or iron).
    body, light, deep = (srgb(c) for c in GLAZES[args.glaze])
    pool = n.noise(obj, 2.2, 3)
    ground = n.mix(n.math('MULTIPLY', n.ramp(pool, .3, .75), .5), body, (*[c * .86 for c in body[:3]], 1))
    if args.glaze in ('ngoc', 'nau'):  # coloured glazes run thin over the lip and gather low down
        thin = {'ngoc': '#c9d8c4', 'nau': '#a8693a'}[args.glaze]
        thick = {'ngoc': '#7da48f', 'nau': '#45220f'}[args.glaze]
        ground = n.mix(n.ramp(lv, .0, .22, .55, 0), ground, srgb(thick))
        ground = n.mix(n.ramp(lv, .965, 1.0, 0, .8), ground, srgb(thin))
    if args.glaze == 'trang':
        ink = n.math('MULTIPLY', ink, .55)
    tint = n.mix(n.ramp(ink, .02, .55), ground, light)
    glaze = n.mix(n.ramp(ink, .42, .98), tint, deep)
    if args.glaze == 'ran':
        warp = n.node('Mix', data_type='VECTOR')
        warp.inputs[0].default_value = .10
        nz = n.node('TexNoise')
        nz.inputs['Scale'].default_value = 5
        n.put(nz.inputs['Vector'], obj)
        n.put(warp.inputs[4], obj)
        n.put(warp.inputs[5], nz.outputs[1])
        for scale, w, k in ((7.5, .030, .92), (17, .030, .5)):
            vor = n.node('TexVoronoi', feature='DISTANCE_TO_EDGE')
            vor.inputs['Scale'].default_value = scale
            n.put(vor.inputs['Vector'], warp.outputs[1])
            glaze = n.mix(n.ramp(vor.outputs[0], 0, w, k, 0), glaze, srgb('#5a4430'))
    biscuit = n.mix(n.ramp(cloud, .3, .7), srgb('#c9b49c'), srgb('#d8c6b0'))
    glaze = n.mix(foot, glaze, biscuit)
    n.put(n.b.inputs['Base Color'], n.mix(val('fired'), raw, glaze))
    rough_raw = n.math('SUBTRACT', .92, n.math('MULTIPLY', wet, n.math('ADD', .56, n.math('MULTIPLY', n.ramp(cloud, .4, .7), .14))))
    rough_raw = n.math('SUBTRACT', rough_raw, n.math('MULTIPLY', n.math('MULTIPLY', coat, val('sheen')), .5))
    rough_fired = n.math('ADD', .07, n.math('MULTIPLY', foot, .75))
    r = n.node('Mix', data_type='FLOAT')
    n.put(r.inputs[0], val('fired')), n.put(r.inputs[2], rough_raw), n.put(r.inputs[3], rough_fired)
    n.put(n.b.inputs['Roughness'], r.outputs[0])
    n.b.inputs['IOR'].default_value = 1.5
    n.b.inputs['Subsurface Weight'].default_value = .06
    n.b.inputs['Subsurface Radius'].default_value = (.05, .035, .02)
    # Heat: the whole body radiates; thin parts and the lip run hotter than the foot.
    face = n.node('LayerWeight')
    face.inputs[0].default_value = .35
    local = n.math('ADD', val('heat'), n.math('ADD', n.math('MULTIPLY', n.math('SUBTRACT', cloud, .5), .22), n.math('SUBTRACT', n.math('MULTIPLY', face.outputs[1], .16), n.math('MULTIPLY', lv, .13))))
    local = n.math('MULTIPLY', local, n.ramp(inside, 0, 1, 1, 1.06))
    n.put(n.b.inputs['Emission Color'], n.mix(n.math('MULTIPLY', n.math('MULTIPLY', ink, .55), val('fired')), glow(n, local), srgb('#a8320a')))
    n.put(n.b.inputs['Emission Strength'], n.ramp(val('heat'), .02, .5))
    # Surface: grain when raw, a barely uneven skin when glazed.
    bump = n.node('Bump')
    n.put(bump.inputs['Height'], n.math('ADD', n.math('MULTIPLY', grain, .35), n.math('MULTIPLY', n.noise(obj, 26, 5), .6)))
    bump.inputs['Distance'].default_value = .012
    n.put(bump.inputs['Strength'], n.math('MULTIPLY', n.math('SUBTRACT', 1, n.math('MULTIPLY', val('fired'), .955)), .30))
    n.put(n.b.inputs['Normal'], bump.outputs[0])
    return n.m


def decor_image():
    cv = decor.paint(args.kind, arc[-1] / REPEAT if args.kind != 'plate' else 1.0)
    h, w = cv.a.shape[:2]
    img = bpy.data.images.new('decor', w, h, alpha=True, float_buffer=True, is_data=True)
    img.alpha_mode = 'CHANNEL_PACKED'
    img.pixels.foreach_set(cv.a.astype(np.float32).ravel())
    img.update()
    return img, cv


# --- sets --------------------------------------------------------------------------------------------------------
HEIGHT = FINISHED[:, 1].max()
WIDE = 2 * BELLY


def camera(focus_z, dist, elev, lens=80, fstop=1.15):
    d = bpy.data.cameras.new('cam')
    d.lens, d.sensor_width, d.sensor_fit = lens, 36, 'VERTICAL'
    d.sensor_height = 36
    e = math.radians(elev)
    o = add('cam', d, (0, -dist * math.cos(e), focus_z + dist * math.sin(e)))
    aim(o, (0, 0, focus_z))
    if grip:  # leave room for the handle
        d.shift_x = .055
    d.dof.use_dof = True
    d.dof.focus_distance = dist - (BELLY * .7 if args.kind != 'plate' else .12)
    d.dof.aperture_fstop = fstop / (10 if args.kind != 'plate' else 4)  # the scene is about ten times life size
    scene.camera = o
    return o


def workshop(board=True):
    """A corner of the workshop: limewashed wall, a rack of greenware out of focus, one tall window on the left."""
    wall = simple('wall', '#7d776d', .95, .25, 1.6, .16)
    cube('wall', (14, .1, 9), (0, 4.6, 2.5), wall, bevel=0)
    bench = simple('bench', '#54443a', .62, .35, 5, .35, (.35, 6, 6))
    cube('bench', (14, 9.4, .3), (0, -.4, -.56 if not board else -.35), bench, bevel=.03)
    wood = simple('shelf', '#45382e', .7, .3, 6, .3, (.4, 6, 6))
    green = simple('green', '#97826f', .95, .1, 6, .08)
    prof = outline(FINISHED, np.full(NV, .05), 1, FLOOR)
    s = min(.62, .95 / HEIGHT, .8 / WIDE * 1.3)
    for level in (.55, 2.05, 3.55):
        cube('plank', (9, 1.0, .09), (.9, 3.9, level), wood)
        for i in range(9):
            o = lathe('ware', prof * s * (1 + .10 * math.sin(i * 2.3 + level * 5)), green, 40, (-3.0 + i * max(.86, WIDE * s * 1.12) + .04 * math.sin(i * 7 + level), 3.8 + .12 * math.sin(i * 3.1 + level), level + .045))
            o.rotation_euler[2] = i
    for x in (-3.45, 5.2):
        cube('post', (.12, .9, 7), (x, 3.9, 1.5), wood)
    area('window', (-4.6, -1.6, 4.4), (0, 0, HEIGHT * .5), (2.2, 3.4), 560, '#fff0dc')
    area('sky', (3.8, -3.2, 3.2), (0, 0, HEIGHT * .4), (3, 3), 62, '#cfdcf0')
    area('rim', (2.6, 3.0, 3.6), (0, 0, HEIGHT * .6), (.8, 2.2), 120, '#ffe3c0')
    w = bpy.data.worlds.new('w')
    scene.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (.30, .27, .24, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = .35


def wheel():
    n = Nodes('wheel')
    obj = n.node('TexCoord').outputs['Object']
    sx = n.node('SeparateXYZ')
    n.put(sx.inputs[0], obj)
    rad = n.math('SQRT', n.math('ADD', n.math('MULTIPLY', sx.outputs[0], sx.outputs[0]), n.math('MULTIPLY', sx.outputs[1], sx.outputs[1])))
    warp = n.math('ADD', rad, n.math('MULTIPLY', n.noise(obj, 1.6, 4), .10))
    cmb = n.node('CombineXYZ')
    n.put(cmb.inputs[0], warp)
    streak = n.noise(cmb.outputs[0], 34, 6, .65)
    slip = n.ramp(n.math('ADD', streak, n.math('MULTIPLY', n.noise(obj, 2.6, 5), .8)), .72, 1.02)
    n.put(n.b.inputs['Base Color'], n.mix(slip, srgb('#59544d'), srgb('#a8957f')))
    n.put(n.b.inputs['Roughness'], n.ramp(slip, 0, 1, .30, .42))
    bump = n.node('Bump')
    bump.inputs['Strength'].default_value, bump.inputs['Distance'].default_value = .5, .02
    n.put(bump.inputs['Height'], n.math('ADD', streak, slip))
    n.put(n.b.inputs['Normal'], bump.outputs[0])
    R = max(1.18, BELLY * 1.35)
    return lathe('wheel', [(0, -.14), (R - .03, -.14), (R, -.12), (R, -.02), (R - .02, 0), (R * .6, .0), (0, 0)], n.m, 200)


def brush():
    bamboo = simple('bamboo', '#b98d4f', .45, .15, 8, .2, (6, 6, .6))
    hair = simple('hair', '#2a2622', .55, .4, 40, .3, (8, 8, .6))
    root = add('brush', None)
    h = lathe('handle', [(0, .17), (.026, .17), (.030, .19), (.030, 1.7), (.024, 1.75), (0, 1.75)], bamboo, 32)
    t = lathe('tip', [(0, 0), (.004, .012), (.014, .05), (.025, .10), (.027, .15), (.024, .18)], hair, 32)
    h.parent = t.parent = root
    return root


def kiln():
    n = Nodes('brick')
    tc = n.node('TexCoord').outputs['Object']
    mp = n.node('Mapping')
    mp.inputs['Rotation'].default_value = (math.radians(90), 0, 0)
    n.put(mp.inputs[0], tc)
    br = n.node('TexBrick')
    n.put(br.inputs[0], mp.outputs[0])
    br.inputs['Color1'].default_value, br.inputs['Color2'].default_value, br.inputs['Mortar'].default_value = srgb('#5c4636'), srgb('#4a3629'), srgb('#1c130e')
    br.inputs['Scale'].default_value, br.inputs['Mortar Size'].default_value = 1.15, .022
    n.value('heat')
    heat = n.t.nodes['heat'].outputs[0]
    n.put(n.b.inputs['Base Color'], br.outputs[0])
    n.put(n.b.inputs['Roughness'], .9)
    soot = n.noise(tc, 1.1, 5)
    geo = n.node('NewGeometry')
    pos = n.node('SeparateXYZ')
    n.put(pos.inputs[0], geo.outputs['Position'])
    off = n.math('ABSOLUTE', pos.outputs[0])
    # Flames come up beside the ware, so the chamber is hottest low and at the sides of the pot, sooty at the roof.
    place = n.math('ADD', n.math('MULTIPLY', n.math('SUBTRACT', soot, .5), .75), n.math('SUBTRACT', .02, n.math('MULTIPLY', pos.outputs[2], .10)))
    joint = n.math('MULTIPLY', br.outputs[1], .16)
    local = n.math('SUBTRACT', n.math('ADD', n.math('MULTIPLY', heat, .80), place), joint)
    n.put(n.b.inputs['Emission Color'], glow(n, local))
    n.put(n.b.inputs['Emission Strength'], n.ramp(heat, .02, .5, 0, .92))
    bump = n.node('Bump')
    bump.inputs['Strength'].default_value, bump.inputs['Distance'].default_value = .8, .05
    n.put(bump.inputs['Height'], n.math('ADD', br.outputs[1], n.noise(tc, 14, 4)))
    bump.invert = False
    n.put(n.b.inputs['Normal'], bump.outputs[0])
    cube('back', (9, .2, 8), (0, 2.1, 2), n.m, bevel=0)
    for s in (-1, 1):
        cube('side', (8, .2, 8), (s * 2.35, 0, 2), n.m, (0, 0, math.pi / 2), 0)
    if args.kind != 'plate':  # the plate is filmed from above
        cube('roof', (9, 8, .2), (0, 0, HEIGHT + 2.0), n.m, bevel=0)
    shelf = simple('batt', '#6d5a4a', .9, .3, 9, .2)
    cube('batt', (4.4, 3.4, .16), (0, .3, -.08), shelf, bevel=.02)
    cube('under', (4.3, 3.2, 2), (0, .45, -1.18), shelf, bevel=0)
    for x in (-1.45, 1.45):
        lathe('prop', [(0, 0), (.13, 0), (.13, HEIGHT * .62), (0, HEIGHT * .62)], shelf, 48, (x * max(1, BELLY * 1.2), 1.15, 0))
    fire = []
    for x, c in ((-1.95, '#ff7a24'), (1.95, '#ff8c30')):
        fire.append(area('burner', (x, .2, .4), (0, 0, HEIGHT * .55), (.3, 1.4), 1, c))
        fire[-1].visible_camera = False
    door = area('door', (-1.4, -5.2, 2.6), (0, 0, HEIGHT * .5), (1.6, 2.4), 60, '#cfd8ea')
    w = bpy.data.worlds.new('w')
    scene.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[1].default_value = 0.02
    return n.m, fire, door


def handle(mat):
    pts = decor._resample([(.505, .80), (.66, .86), (.80, .74), (.80, .50), (.68, .33), (.49, .27)], 48)[0]
    ring = 14
    g = np.gradient(pts, axis=0)
    nrm = np.c_[-g[:, 1], g[:, 0]] / np.hypot(*g.T)[:, None]
    a = np.linspace(0, 2 * np.pi, ring, endpoint=False)
    t = np.linspace(0, 1, 48)
    w, h = .062 - .012 * np.sin(np.pi * t), .036 + .012 * np.abs(2 * t - 1) ** 3
    co = np.zeros((48, ring, 3))
    co[..., 0] = pts[:, :1] + nrm[:, :1] * np.cos(a) * h[:, None]
    co[..., 2] = pts[:, 1:] + nrm[:, 1:] * np.cos(a) * h[:, None]
    co[..., 1] = np.sin(a) * w[:, None]
    f = [(i * ring + j, i * ring + (j + 1) % ring, (i + 1) * ring + (j + 1) % ring, (i + 1) * ring + j) for i in range(47) for j in range(ring)]
    me = bpy.data.meshes.new('handle')
    me.from_pydata(co.reshape(-1, 3).tolist(), [], f)
    me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
    for name, v in (('lv', .6), ('painted', 0), ('foot', 0), ('inside', 0)):
        me.attributes.new(name, 'FLOAT', 'POINT').data.foreach_set('value', np.full(48 * ring, v, np.float32))
    me.materials.append(mat)
    return add('handle', me)


# --- stages --------------------------------------------------------------------------------------------------------
img, canvas = decor_image()
MAT = pot_material(img)
pot = build_pot(MAT)
final_prof = outline(FINISHED, np.full(NV, .050 if args.kind != 'plate' else .048) * (1.15 - .35 * V), 1, FLOOR)
N, stage = args.frames, args.stage
SPIN = 1.35  # wheel turns per second while throwing
FPS = 24
FACE = -math.pi / 2 - math.pi / 3  # turns the middle of the first repeat towards the camera
if args.kind == 'plate':
    FACE = 0.0
grip = None
if args.kind == 'cup' and stage not in ('clay', 'throw'):
    grip = handle(MAT)
    grip.parent = pot
    grip.rotation_euler[2] = -FACE + math.radians(-14)

tall = max(HEIGHT, WIDE * (1.28 if args.kind == 'cup' else .95))
elev = {'plate': 40, 'bowl': 16, 'cup': 17}.get(args.kind, 11)
mid = {'plate': .10}.get(args.kind, HEIGHT * .47)
dist = tall * 3.25 + 1.0
if stage == 'throw' or stage == 'clay':
    elev, dist = max(elev, 19), max(dist, 5.4)


def state_values(**kw):
    for k in ('now', 'wet', 'coat', 'fired', 'heat', 'sheen'):
        set_value(MAT, k, kw.get(k, 0))


angle = lambda f: 0.0
blur = False
if stage in ('clay', 'throw'):
    workshop(board=False)
    plate_ = wheel()
    camera(mid * .93, dist, elev)  # the same for both, so centring runs into throwing without a cut
    blur = True

    def angle(f):
        t = f / FPS
        ramp = min(t / .9, 1) if stage == 'clay' else 1
        return 2 * math.pi * SPIN * (t - .45 * ramp if stage == 'clay' and ramp == 1 else t * ramp / 2 if stage == 'clay' else t)

    def frame(f):
        p = f / max(N - 1, 1)
        if stage == 'clay':
            # Centring: the lump is coned up, pressed back down, and stops wobbling.
            lump = 1 - smooth(p, .22, .80)
            cone = math.sin(math.pi * float(smooth(p, .34, .92))) * .55
            prof = outline(KEYS[0], np.full(NV, .2), 0, .1).copy()
            k = 1 + cone
            zz = prof[:, 1] / KEYS[0][-1, 1]
            prof[:, 0] *= (1 / math.sqrt(k)) * (1 + .22 * cone * (.5 - zz))
            prof[:, 1] *= k
            shape_pot(pot, prof, rings=.9 * float(smooth(p, .5, .9)), lump=float(lump))
            state_values(wet=1)
        else:
            q = float(smooth(p, .02, .93) * .35 + np.clip((p - .02) / .91, 0, 1) * .65)
            prof, _ = thrown(q)
            shape_pot(pot, prof, rings=1.25 - .55 * float(smooth(p, .8, 1)))
            state_values(wet=1)
elif stage == 'dry':
    workshop()
    cube('board', (3.4, 1.7, .10), (0, .1, -.05), simple('board', '#a08158', .8, .4, 5, .25, (.4, 6, 6)), bevel=.015)
    camera(mid, dist, elev)
    # Days pass: the sun walks past the window bars while the clay turns from grey to pale buff.
    sun = bpy.data.lights.new('sun', 'SUN')
    sun.energy, sun.angle, sun.color = 5.5, .012, srgb('#ffdfb0')[:3]
    so = add('sun', sun)
    bars = simple('bars', '#33261b', .9)
    from mathutils import Vector

    def sunward(p):
        az, el = math.radians(-168 + 40 * p), math.radians(27 + 9 * math.sin(math.pi * p))
        return Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))

    # The window faces the last position of the sun, with a pane (not a bar) in front of the pot by then.
    frame_ = add('gobo', None)
    frame_.location = sunward(1) * 7 + Vector((0, 0, HEIGHT * .5))
    frame_.rotation_euler = sunward(1).to_track_quat('Y', 'Z').to_euler()
    pane = max(1.75, WIDE * 1.35)
    for i in range(-5, 6):
        o = cube('bar', (.15, .15, 16), ((i + .5) * pane, 0, 0), bars, bevel=0)
        o.parent = frame_
    for i in range(-3, 4):
        o = cube('barh', (22, .15, .15), (0, 0, (i + .5) * max(2.5, HEIGHT * 1.35)), bars, bevel=0)
        o.parent = frame_
    angle = lambda f: FACE

    def frame(f):
        p = f / max(N - 1, 1)
        shrink = 1 - .045 * float(smooth(p))
        shape_pot(pot, final_prof * shrink, rings=.55)
        if grip:
            grip.scale = (shrink,) * 3
        state_values(wet=1 - float(smooth(p, .05, .92)))
        so.rotation_euler = sunward(p).to_track_quat('Z', 'Y').to_euler()
elif stage in ('paint', 'glaze'):
    workshop()
    turn = lathe('banding', [(0, -.10), (BELLY * .95, -.10), (BELLY * .97, -.02), (BELLY * .95, 0), (0, 0)], simple('iron', '#4a4744', .45, .2, 12, .3, metallic=.6), 160)
    camera(mid, dist * (.90 if stage == 'paint' and args.kind != 'plate' else 1), elev)
    if stage == 'paint':
        tool = brush()
        tr = np.array(canvas.track)
        tr = tr[np.argsort(tr[:, 0], kind='stable')]
        grid = np.linspace(0, 1, 400)
        ker = np.exp(-(np.linspace(-2.4, 2.4, 25) ** 2))
        ker /= ker.sum()
        path = [np.convolve(np.pad(np.interp(grid, tr[:, 0], tr[:, i]), 12, 'edge'), ker, 'valid') for i in (1, 2)]
        drift = lambda p: math.radians(-9 + 18 * p) if args.kind != 'plate' else 0
        angle = lambda f: FACE + drift(f / max(N - 1, 1))

        def frame(f):
            from mathutils import Matrix, Vector
            p = f / max(N - 1, 1)
            now = float(np.interp(p, [0, .05, .90, 1], [0.0, .02, 1.0, 1.02]))
            shape_pot(pot, final_prof * .955, rings=.22)
            if grip:
                grip.scale = (.955,) * 3
            state_values(now=now + .004)
            x, y = (float(np.interp(min(now + .006, 1), grid, c)) for c in path)
            if args.kind == 'plate':
                rr = math.hypot(x - .5, y - .5) * 2 * BELLY
                k = 4 + NV + NL
                ins = final_prof[k:][::-1]
                z = float(np.interp(rr, ins[:, 0], ins[:, 1]))
                pos = Vector(((x - .5) * 2 * BELLY, (y - .5) * 2 * BELLY, z)) * .955
                nrm = Vector((0, 0, 1))
            else:
                v = y / canvas.h * canvas.px
                a = x * 2 * math.pi / 3 + angle(f)
                r, z = (float(np.interp(v, ARC, FINISHED[:, i])) for i in (0, 1))
                e = .02
                r2, z2 = (float(np.interp(v + e, ARC, FINISHED[:, i])) for i in (0, 1))
                t = Vector((r2 - r, 0, z2 - z)).normalized()
                n2 = Vector((t.z * math.cos(a), t.z * math.sin(a), -t.x))
                pos, nrm = Vector((r * math.cos(a), r * math.sin(a), z)) * .955, n2
            lift = float(smooth(p, .90, 1)) + (1 - float(smooth(p, 0, .05)))
            pos = pos + nrm * (.004 + lift * .9) + Vector((lift * .8, 0, lift * .3))
            shaft = (nrm * .45 + Vector((.50, -.10, .95))).normalized()
            tool.matrix_world = Matrix.Translation(pos) @ shaft.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    else:
        angle = lambda f: FACE + math.radians(300) * (1 - max(0, 1 - f / max(N - 1, 1)) ** 1.6) - math.radians(300)
        blur = True

        def frame(f):
            p = f / max(N - 1, 1)
            shape_pot(pot, final_prof * .955, rings=.22)
            if grip:
                grip.scale = (.955,) * 3
            state_values(now=2, coat=float(smooth(p, .04, .84)), sheen=1 - float(smooth(p, .55, 1)))
elif stage == 'fire':
    brick, fire, door = kiln()
    camera(mid + .02, dist * 1.06, max(elev * .6, 5) if args.kind != 'plate' else 38, fstop=2.4)
    angle = lambda f: FACE

    def frame(f):
        p = f / max(N - 1, 1)
        shape_pot(pot, final_prof * .955, rings=.18)
        if grip:
            grip.scale = (.955,) * 3
        heat = .20 + .80 * float(smooth(p, .0, .88))
        flick = 1 + .10 * math.sin(f * 1.9) + .07 * math.sin(f * 3.7 + 1)
        state_values(now=2, coat=1 - float(smooth(p, .62, .92)), heat=heat * .97, fired=float(smooth(p, .62, .92)))
        set_value(brick, 'heat', heat)
        for i, l in enumerate(fire):
            l.data.energy = (3 + 95 * heat**2) * (flick if i else 2 - flick)
        door.data.energy = 60 * (1 - float(smooth(p, 0, .4)))
elif stage == 'finish':
    workshop()
    lathe('stand', [(0, -.10), (BELLY * .98, -.10), (BELLY * 1.0, -.08), (BELLY * 1.0, -.02), (BELLY * .98, 0), (0, 0)], simple('stand', '#5a3b26', .35, .2, 5, .3, (.4, 6, 6)), 160)
    camera(mid * .92, dist * .87, elev)
    ember = area('ember', (2.6, -2.6, .9), (0, 0, HEIGHT * .45), (1.2, 1.6), 0, '#ff6a1c')
    day = [(o.data, o.data.energy) for o in bpy.data.objects if o.name.startswith(('window', 'sky', 'rim'))]
    # A bright strip of window so the glaze has something to mirror.
    area('strip', (-2.6, -4.0, 3.0), (0, 0, HEIGHT * .55), (.5, 2.6), 70, '#fff6ea')
    if args.loop:
        angle = lambda f: FACE + 2 * math.pi / 3 * f / N
    elif args.lead:
        angle = lambda f: FACE + 2 * math.pi / 3 * (f - N) / 120 - math.radians(50) * max(0, 1 - f / N) ** 2.2
    else:
        angle = lambda f: FACE - math.radians(75) * max(0, 1 - f / max(N - 1, 1)) ** 2.2

    def frame(f):
        p = f / max(N - 1, 1)
        shape_pot(pot, final_prof * .90)
        if grip:
            grip.scale = (.90,) * 3
        state_values(now=2, fired=1)
        dawn = 1 if args.loop else float(smooth(p, .02, .62))
        ember.data.energy = 260 * (1 - dawn)
        for l, e in day:
            l.energy = e * (.05 + .95 * dawn)

spun = [pot] + [o for o in bpy.data.objects if o.name in ('wheel', 'banding')]
for f in range(-1, N + 1):
    for o in spun:
        o.rotation_euler[2] = angle(f)
        o.keyframe_insert('rotation_euler', index=2, frame=f)
for o in spun:
    act = o.animation_data.action
    for c in act.layers[0].strips[0].channelbags[0].fcurves:
        for k in c.keyframe_points:
            k.interpolation = 'LINEAR'

# --- render --------------------------------------------------------------------------------------------------------
scene.render.engine = 'CYCLES'
p = bpy.context.preferences.addons['cycles'].preferences
p.compute_device_type = 'METAL'
p.kernel_optimization_level = 'OFF'  # start at once instead of compiling kernels for every scene
p.get_devices()
for d in p.devices:
    d.use = d.type == 'METAL'
c = scene.cycles
c.device, c.samples, c.use_adaptive_sampling, c.adaptive_threshold = 'GPU', args.samples, True, .04
c.use_denoising, c.denoiser, c.denoising_use_gpu = True, 'OPENIMAGEDENOISE', True
c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.caustics_reflective, c.caustics_refractive = 5, 3, 3, False, False
c.sample_clamp_indirect, c.seed = 4, 1
scene.render.use_persistent_data = True
scene.render.use_motion_blur = blur
scene.render.motion_blur_shutter = .55
w, h = map(int, args.size.split('x'))
scene.render.resolution_x, scene.render.resolution_y, scene.render.fps = w, h, FPS
if stage == 'fire':
    scene.view_settings.view_transform = 'Standard'
else:
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = .35
scene.render.image_settings.file_format = 'PNG'
os.makedirs(args.out, exist_ok=True)
for f in [int(x) for x in args.only.split(',')] if args.only else range(N):
    scene.frame_set(f)
    frame(f)
    scene.render.filepath = os.path.join(args.out, f'{f:04d}.png')
    bpy.ops.render.render(write_still=True)
