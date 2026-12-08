# Builds the Motorbike_02 scooter (a 110 cc Indian automatic scooter in the Activa / Jupiter mould) and keeps
# the woman rider modelled on the old traffic scooter, refitted to the new seat, floorboard and grips.
#
#   Blender -b --factory-startup --python tools/blender/build_scooter.py -- <old_scooter.glb> <plate.png> <out_dir>
#
# Writes <out_dir>/Motorbike_02.glb (traffic, ~5k tris), <out_dir>/hi/Motorbike_02.glb (the bike you ride)
# and <out_dir>/Motorbike_02_shadow.glb (a decimated silhouette for traffic-shadows.glb).
# <old_scooter.glb> is veh_Motorbike_02 cut out of the original assets/models/traffic.glb (only its rider is used).
#
# Game axes (glTF): +x = the scooter's left, +y up, +z forward. Blender gets (x, -z, y).
# Real dimensions: 1833 L x 697 W x 1156 H mm, wheelbase 1238, seat 765, 90/90-12 front, 90/100-10 rear.
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
OLD, PLATE_PNG, OUT = argv[0], argv[1], argv[2]

FA, RA = 0.62, -0.62               # axle z
FR, RR = 0.233, 0.217              # tyre radii (12" and 10")
RAKE = math.radians(26)


def B(p):
    return Vector((p[0], -p[2], p[1]))


def ss(c, e):                      # superellipse helper
    return math.copysign(abs(c) ** (2 / e), c)


# ---------------------------------------------------------------- materials
MATS = {}


def mat(name, color, rough=0.5, metal=0.0, coat=0.0, coat_rough=0.05, image=None, alpha=1.0):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if coat:
        for k in ('Coat Weight', 'Clearcoat'):
            if k in bsdf.inputs:
                bsdf.inputs[k].default_value = coat
        for k in ('Coat Roughness', 'Clearcoat Roughness'):
            if k in bsdf.inputs:
                bsdf.inputs[k].default_value = coat_rough
    if image:
        tex = m.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(image)
        m.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    MATS[name] = m
    return m


def srgb(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


def init_mats():
    global PAINT, TRIM, INNER, GLOSSBLK, CHROME, ALU, ALLOY, CAST, STEEL, DARKSTEEL, RUBBER, GRIP, SEAT, MIRROR, METER, IND, REFL, PLATE, HEAD, TAIL
    PAINT = mat('body_paint', srgb(0xb3121a), 0.32, 0.0, coat=1.0)            # canonical: the rider's red scooter
    TRIM = mat('trim_black_plastic', srgb(0x17181a), 0.55)                    # textured-grain black ABS
    INNER = mat('inner_panel_plastic', srgb(0x1d1e20), 0.62)
    GLOSSBLK = mat('gloss_black_panel', srgb(0x0c0d0f), 0.18, coat=0.6)
    CHROME = mat('chrome', srgb(0xe8eaec), 0.06, 1.0)
    ALU = mat('alu_grab_rail_metal', srgb(0x9a9ea3), 0.32, 1.0)
    ALLOY = mat('alloy_rim', srgb(0x8e9398), 0.28, 1.0)
    CAST = mat('engine_cast_alu', srgb(0x55585c), 0.55, 0.8)
    STEEL = mat('steel_disc_metal', srgb(0xb4b7ba), 0.22, 1.0)
    DARKSTEEL = mat('dark_steel_metal', srgb(0x2c2d2f), 0.45, 0.7)
    RUBBER = mat('tyre_rubber', srgb(0x1b1b1c), 0.88)
    GRIP = mat('grip_rubber', srgb(0x121212), 0.8)
    SEAT = mat('seat_vinyl', srgb(0x161616), 0.5)
    MIRROR = mat('mirror_glass', srgb(0x9ea6ad), 0.02, 1.0)
    METER = mat('meter_lens_plastic', srgb(0x0e1418), 0.08)
    IND = mat('indicator_amber_lens', srgb(0xe08a1c), 0.12)
    REFL = mat('reflector_red_lens', srgb(0x8a0f0f), 0.2)
    PLATE = mat('number_plate', (1, 1, 1), 0.45, image=PLATE_PNG)
    HEAD = mat('headlight_lens', srgb(0xd8dde2), 0.05, 0.2)
    TAIL = mat('taillight_lens', srgb(0x8c0c10), 0.12)


# ---------------------------------------------------------------- mesh helpers
def obj_from_bm(bm, name, m, smooth=True, subsurf=0, angle=40):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(m)
    bpy.context.view_layer.objects.active = o
    for x in bpy.context.selected_objects:
        x.select_set(False)
    o.select_set(True)
    if subsurf:
        mod = o.modifiers.new('ss', 'SUBSURF')
        mod.levels = mod.render_levels = subsurf
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if smooth:
        try:
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
        except Exception:
            bpy.ops.object.shade_smooth()
    return o


def loft(rings, name, m, cap=True, subsurf=0, smooth=True, angle=40, closed=True):
    """rings: list of lists of game-space points (equal counts)."""
    bm = bmesh.new()
    vs = [[bm.verts.new(B(p)) for p in r] for r in rings]
    n = len(rings[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if cap:
        for r, flip in ((vs[0], True), (vs[-1], False)):
            f = bm.faces.new(r if not flip else r[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(bm, name, m, smooth, subsurf, angle)


def ring_xy(z, w, yb, yt, N, e=3.0, xc=0.0, wt=None, et=None):
    """section across the bike (x-y plane) at z: half width w (top half wt), from yb to yt."""
    yc, out = (yb + yt) / 2, []
    h = (yt - yb) / 2
    for i in range(N):
        t = 2 * math.pi * i / N
        c, s = math.cos(t), math.sin(t)
        top = s > 0
        ww = (wt if (top and wt is not None) else w)
        ee = (et if (top and et is not None) else e)
        out.append((xc + ww * ss(c, ee), yc + h * ss(s, ee), z))
    return out


def ring_xz(y, w, zb, zf, N, e=3.0, ef=None, wf=None, tilt=0.0):
    """horizontal section (x-z plane) at height y: back face zb, front zf."""
    zc, d, out = (zb + zf) / 2, (zf - zb) / 2, []
    for i in range(N):
        t = 2 * math.pi * i / N
        c, s = math.cos(t), math.sin(t)
        front = s > 0
        ee = ef if (front and ef) else e
        ww = wf if (front and wf) else w
        out.append((ww * ss(c, ee), y + tilt * s * d, zc + d * ss(s, ee)))
    return out


def ring_yz(x, y0, z0, h, d, N, e=2.6, rot=0.0, zoff=0.0):
    out = []
    for i in range(N):
        t = 2 * math.pi * i / N
        c, s = math.cos(t), math.sin(t)
        yy, zz = h * ss(s, e), d * ss(c, e)
        cr, sr = math.cos(rot), math.sin(rot)
        out.append((x, y0 + yy * cr + zz * sr, z0 + zoff + zz * cr - yy * sr))
    return out


def tube(path, r, name, m, seg=8, cap=True, subsurf=0):
    """a round tube along a game-space polyline"""
    rings = []
    for i, p in enumerate(path):
        p = Vector(p)
        a = Vector(path[max(i - 1, 0)]); b = Vector(path[min(i + 1, len(path) - 1)])
        t = (b - a).normalized()
        up = Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))
        u = t.cross(up).normalized(); v = u.cross(t).normalized()
        rings.append([tuple(p + (u * math.cos(2 * math.pi * k / seg) + v * math.sin(2 * math.pi * k / seg)) * r) for k in range(seg)])
    return loft(rings, name, m, cap=cap, subsurf=subsurf, angle=60)


def box(c, s, name, m, bevel=0.0, seg=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = B((c[0] + v.co.x * s[0], c[1] + v.co.z * s[1], c[2] - v.co.y * s[2]))
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=seg, affect='EDGES', profile=0.5)
    return obj_from_bm(bm, name, m, True, 0, 35)


def cyl_x(c, r, w, name, m, seg=16, r2=None):
    """cylinder along x (axle direction) centred at c"""
    bm = bmesh.new()
    r2 = r if r2 is None else r2
    a = [bm.verts.new(B((c[0] - w / 2, c[1] + r * math.sin(2 * math.pi * k / seg), c[2] + r * math.cos(2 * math.pi * k / seg)))) for k in range(seg)]
    b = [bm.verts.new(B((c[0] + w / 2, c[1] + r2 * math.sin(2 * math.pi * k / seg), c[2] + r2 * math.cos(2 * math.pi * k / seg)))) for k in range(seg)]
    for k in range(seg):
        j = (k + 1) % seg
        bm.faces.new((a[k], a[j], b[j], b[k]))
    bm.faces.new(a[::-1]); bm.faces.new(b)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(bm, name, m, True, 0, 35)


def revolve(profile, c, seg, name, m, groove=None):
    """profile: closed loop of (x offset, radius) around an axle along x at c; groove(k, i, x, r) -> dr"""
    bm = bmesh.new()
    rings = []
    for k in range(seg):
        a = 2 * math.pi * k / seg
        row = []
        for i, (x, r) in enumerate(profile):
            rr = r + (groove(k, i, x, r) if groove else 0)
            row.append(bm.verts.new(B((c[0] + x, c[1] + rr * math.sin(a), c[2] + rr * math.cos(a)))))
        rings.append(row)
    n = len(profile)
    for k in range(seg):
        a, b = rings[k], rings[(k + 1) % seg]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(bm, name, m, True, 0, 50)


def quad(pts, name, m, uv=None):
    bm = bmesh.new()
    vs = [bm.verts.new(B(p)) for p in pts]
    f = bm.faces.new(vs)
    if uv:
        lay = bm.loops.layers.uv.new()
        for l, t in zip(f.loops, uv):
            l[lay].uv = t
    return obj_from_bm(bm, name, m, False)


def join(objs, name):
    for x in bpy.context.selected_objects:
        x.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    o.data.name = name
    return o


def mirror_x(objs):
    out = []
    for o in objs:
        c = o.copy(); c.data = o.data.copy()
        bpy.context.scene.collection.objects.link(c)
        c.data.transform(Matrix.Scale(-1, 4, (1, 0, 0)))
        c.data.flip_normals()
        out.append(c)
    return out


# ---------------------------------------------------------------- the scooter
def build(hi):
    S = 2 if hi else 0                 # subdivision level of the big panels (traffic: raw rings, smooth shaded)
    N = 18 if hi else 14               # ring resolution before subdivision
    Ns = 16 if hi else 8               # ring resolution of small parts
    s1 = 1 if hi else 0                # small parts: subdivided only on the bike you ride
    BS = 2 if hi else 1                # bevel segments
    body, head, tail = [], [], []

    # rear body: side panels under the seat, swelling over the engine, tapering up to the tail lamp. The upper
    # shell overhangs a slightly inset lower panel: the shoulder crease and panel line of a real side cover.
    stations = [(-0.02, 0.150, 0.300, 0.690), (-0.12, 0.165, 0.320, 0.705), (-0.30, 0.190, 0.385, 0.715),
                (-0.50, 0.195, 0.450, 0.720), (-0.68, 0.180, 0.500, 0.715), (-0.82, 0.150, 0.530, 0.700),
                (-0.91, 0.110, 0.560, 0.680), (-0.955, 0.060, 0.585, 0.655)]
    crease = lambda z, yb, yt: yb + (yt - yb) * (0.40 + 0.25 * min(1, -z / 0.95))
    body.append(loft([ring_xy(z, w, crease(z, yb, yt), yt, N, e=7, wt=w * 0.88, et=2.5) for z, w, yb, yt in stations], 'rear_body', PAINT, subsurf=S))
    body.append(loft([ring_xy(z, w * 0.96, yb, crease(z, yb, yt) + 0.02, N, e=3.4) for z, w, yb, yt in stations[:-1]], 'rear_lower', PAINT, subsurf=S))
    # a black under-tray so the panels read as a shell, not a solid lump, from below
    body.append(loft([ring_xy(z, w * 0.82, yb - 0.012, yb + 0.05, Ns, e=4) for z, w, yb, yt in stations[:6]], 'rear_tray', INNER, subsurf=s1))
    # Activa-style chrome-free side garnish: a thin satin strip along the crease
    for sx in (1, -1):
        body.append(tube([(sx * w * 0.975, crease(z, yb, yt) + 0.004, z) for z, w, yb, yt in stations[1:6]], 0.004, 'side_strip', ALU, seg=5))

    # floorboard: flat body-coloured side skirts over a black under-skirt, black ribbed mat on top
    fl = [(-0.14, 0.150, 0.200, 0.290), (-0.02, 0.158, 0.195, 0.292), (0.18, 0.160, 0.195, 0.292), (0.33, 0.150, 0.205, 0.292), (0.40, 0.120, 0.230, 0.300)]
    body.append(loft([ring_xy(z, w, yb, yt, Ns, e=8) for z, w, yb, yt in fl], 'floor', PAINT, subsurf=S))
    body.append(loft([ring_xy(z, w * 0.94, 0.16, yb + 0.01, Ns, e=6) for z, w, yb, yt in fl[:-1]], 'floor_skirt', TRIM, subsurf=s1))
    mats = [box((0, 0.296, 0.13), (0.27, 0.012, 0.42), 'floor_mat', TRIM, bevel=0.004, seg=BS)]
    for k in range(7 if hi else 4):    # ribs
        mats.append(box((0, 0.304, -0.05 + k * (0.36 / ((7 if hi else 4) - 1))), (0.24, 0.006, 0.014), 'rib', GRIP))
    body += mats

    # apron (front panel / leg shield): raked shell around the steering column; its lower edge curves
    # round the back of the front tyre
    AP = [(0.27, 0.12, 0.365, 0.405), (0.36, 0.165, 0.345, 0.425), (0.44, 0.195, 0.327, 0.495), (0.52, 0.207, 0.315, 0.552),
          (0.62, 0.212, 0.303, 0.565), (0.75, 0.207, 0.287, 0.530), (0.86, 0.188, 0.272, 0.475), (0.94, 0.158, 0.262, 0.420), (0.985, 0.118, 0.256, 0.375)]
    EF = 1.75                          # <2: a pointed nose with a centre ridge in plan view
    def apron_at(y):
        for (y0, *a0), (y1, *a1) in zip(AP, AP[1:]):
            if y0 <= y <= y1:
                f = (y - y0) / (y1 - y0)
                return [u + (v - u) * f for u, v in zip(a0, a1)]
        return AP[-1][1:]
    def nose(y, x=0.0):
        """front surface z at height y, x across (after the subdivision pull-in)"""
        w, zb, zf = apron_at(y)
        zc, d, wf = (zb + zf) / 2, (zf - zb) / 2, w * 0.92
        q = min(abs(x) / wf, 0.999)
        return zc + d * (1 - q ** EF) ** (1 / EF) - (0.012 if S == 1 else 0.006)
    body.append(loft([ring_xz(y, w, zb, zf, N + 4, e=3.4, ef=EF, wf=w * 0.92) for y, w, zb, zf in AP], 'apron', PAINT, subsurf=S))
    # inner leg shield (black) and a glove-box lid
    inner = []
    for y, w, zb in [(0.30, 0.150, 0.338), (0.50, 0.188, 0.312), (0.70, 0.198, 0.290), (0.88, 0.170, 0.268), (0.97, 0.12, 0.258)]:
        inner.append([(-w, y, zb - 0.004), (-w * 0.5, y, zb - 0.014), (0, y, zb - 0.018), (w * 0.5, y, zb - 0.014), (w, y, zb - 0.004)])
    body.append(loft(inner, 'leg_shield', INNER, cap=False, closed=False, subsurf=0))
    body.append(box((0.085, 0.80, 0.270), (0.13, 0.12, 0.012), 'glovebox', TRIM, bevel=0.01, seg=BS))
    body.append(box((-0.10, 0.84, 0.268), (0.03, 0.035, 0.012), 'hook', ALU, bevel=0.005, seg=BS))
    # LED headlamp in the top of the apron: a wide, flush trapezoid lens in a gloss-black surround
    lamp, surround = [], []
    xs = lambda w: [w * (-1 + 2 * k / 8) for k in range(9)]
    for y, w in [(0.785, 0.075), (0.80, 0.115), (0.845, 0.126), (0.878, 0.104), (0.892, 0.062)]:
        lamp.append([(x, y, nose(y, x) + 0.007) for x in xs(w)])
    for y, w in [(0.772, 0.088), (0.80, 0.132), (0.845, 0.142), (0.885, 0.118), (0.904, 0.072)]:
        surround.append([(x, y, nose(y, x) + 0.004) for x in xs(w)])
    body.append(loft(surround, 'lamp_surround', GLOSSBLK, cap=False, closed=False))
    head.append(loft(lamp, 'head_apron', HEAD, cap=False, closed=False))
    # chrome V garnish under the lamp, following the nose
    for s in (1, -1):
        body.append(tube([(s * x, y, nose(y, x) + 0.004) for x, y in [(0.012, 0.645), (0.05, 0.69), (0.09, 0.735), (0.13, 0.77)]], 0.0055, 'garnish', CHROME, seg=6))
    # front number plate (285 x 45 mm HSRP) on a black bracket at the lower nose
    zp = nose(0.565) + 0.012
    body.append(box((0, 0.565, zp - 0.008), (0.30, 0.058, 0.016), 'plate_mount', TRIM, bevel=0.004, seg=BS))
    body.append(quad([(0.1425, 0.5425, zp + 0.0005), (-0.1425, 0.5425, zp + 0.0005), (-0.1425, 0.5875, zp + 0.0005), (0.1425, 0.5875, zp + 0.0005)], 'plate_front', PLATE,
                     uv=[(1, 0.842), (0, 0.842), (0, 1), (1, 1)]))

    # front fender over the 12" wheel
    fr = []
    for a in range(-35, 96, 10 if hi else 13):
        t = math.radians(a)
        cz, cy = FA + 0.262 * math.sin(t), 0.233 + 0.262 * math.cos(t)
        w = 0.068 if -20 < a < 70 else 0.058
        nz, ny = math.sin(t), math.cos(t)
        r = []
        for k in range(9):
            u = -1 + 2 * k / 8
            drop = 0.035 * abs(u) ** 3
            r.append((w * u, cy - ny * drop, cz - nz * drop))
        fr.append(r)
    # thicken into a shell
    rings = [[(p[0], p[1], p[2]) for p in r] + [(p[0] * 0.92, p[1] - 0.008 * math.cos(math.radians(-35 + i * 10)), p[2] - 0.008 * math.sin(math.radians(-35 + i * 10))) for p in r[::-1]] for i, r in enumerate(fr)]
    body.append(loft(rings, 'fender', PAINT, subsurf=s1, angle=50))

    # telescopic fork: lower legs (cast), upper tubes disappear into the apron; disc caliper on the left leg
    ax = Vector((0, math.cos(RAKE), -math.sin(RAKE)))
    base = Vector((0, 0.233, FA))
    for s in (1, -1):
        p0 = base + Vector((s * 0.068, 0, 0)) + ax * 0.02
        body.append(tube([tuple(p0), tuple(p0 + ax * 0.20)], 0.021, 'fork_lower', CAST, seg=10))
        body.append(tube([tuple(p0 + ax * 0.20), tuple(p0 + ax * 0.36)], 0.016, 'fork_upper', DARKSTEEL, seg=10))
    body.append(box((0.064, 0.27, FA - 0.075), (0.03, 0.055, 0.04), 'caliper', DARKSTEEL, bevel=0.008, seg=BS))
    body.append(cyl_x((0, 0.233, FA), 0.014, 0.17, 'axle', STEEL, seg=8))

    # handlebar cowl (body colour front with the second lamp, black meter console at the back)
    cw = []
    for x, h, d, z0 in [(-0.235, 0.030, 0.050, 0.290), (-0.20, 0.055, 0.090, 0.295), (-0.12, 0.072, 0.112, 0.300), (0, 0.078, 0.122, 0.302),
                        (0.12, 0.072, 0.112, 0.300), (0.20, 0.055, 0.090, 0.295), (0.235, 0.030, 0.050, 0.290)]:
        cw.append(ring_yz(x, 1.025, z0, h, d, N, e=2.5, rot=math.radians(-12)))
    body.append(loft(cw, 'cowl', PAINT, subsurf=S))
    body.append(loft([ring_yz(x, 1.075, 0.235, h, d, Ns, e=3) for x, h, d in [(-0.13, 0.010, 0.04), (-0.10, 0.026, 0.066), (0.10, 0.026, 0.066), (0.13, 0.010, 0.04)]], 'meter', GLOSSBLK, subsurf=s1))
    body.append(box((0, 1.103, 0.240), (0.15, 0.006, 0.085), 'meter_lens', METER, bevel=0.003, seg=BS))
    hl2 = [ring_yz(x, 1.02, 0.418, h, 0.018, Ns, e=2.6) for x, h in [(-0.10, 0.012), (-0.07, 0.028), (0.07, 0.028), (0.10, 0.012)]]
    head.append(loft(hl2, 'head_cowl', HEAD, subsurf=s1))
    # front indicators on the cowl flanks (lit as signal lamps through their material name)
    for s in (1, -1):
        body.append(loft([ring_yz(s * x, 1.02, 0.36, h, d, Ns, e=2.4) for x, h, d in [(0.17, 0.008, 0.018), (0.19, 0.020, 0.040), (0.215, 0.018, 0.034), (0.228, 0.006, 0.012)]], 'indicator_front', IND, subsurf=s1))
    # bars, grips, levers, bar-end weights
    for s in (1, -1):
        body.append(cyl_x((s * 0.228, 1.025, 0.300), 0.011, 0.03, 'bar', DARKSTEEL, seg=10))
        body.append(cyl_x((s * 0.283, 1.025, 0.300), 0.0175, 0.105, 'grip', GRIP, seg=14 if hi else 10))
        body.append(cyl_x((s * 0.343, 1.025, 0.300), 0.016, 0.016, 'bar_end', CHROME, seg=12, r2=0.012))
        body.append(tube([(s * 0.235, 1.035, 0.335), (s * 0.26, 1.040, 0.365), (s * 0.33, 1.030, 0.368), (s * 0.345, 1.022, 0.36)], 0.006, 'lever', ALU, seg=6))
        body.append(box((s * 0.236, 1.03, 0.300), (0.03, 0.05, 0.05), 'switch', TRIM, bevel=0.008, seg=BS))
        # mirrors: chrome stalk and housing, glass towards the rider
        st = [(s * 0.17, 1.09, 0.285), (s * 0.20, 1.18, 0.29), (s * 0.24, 1.27, 0.30)]
        body.append(tube(st, 0.0065, 'mirror_stalk', CHROME, seg=6))
        mh = [ring_xy(z, 0.065, 1.245, 1.325, Ns, e=2.2, xc=s * 0.285) for z in (0.318, 0.312, 0.290, 0.282)]
        for i, r in enumerate(mh):
            sc = [0.7, 1, 1, 0.82][i]
            mh[i] = [(s * 0.285 + (p[0] - s * 0.285) * sc, 1.285 + (p[1] - 1.285) * sc, p[2]) for p in r]
        body.append(loft(mh, 'mirror_head', CHROME, subsurf=s1))
        body.append(loft([ring_xy(0.2795, 0.058, 1.251, 1.319, Ns, e=2.2, xc=s * 0.285), ring_xy(0.2790, 0.058, 1.251, 1.319, Ns, e=2.2, xc=s * 0.285)], 'mirror_glass', MIRROR, subsurf=0))

    # seat: rider step and pillion, piped edge, chrome-free black vinyl
    sr = []
    for z, w, yt in [(-0.03, 0.10, 0.735), (-0.07, 0.150, 0.765), (-0.25, 0.168, 0.763), (-0.42, 0.170, 0.772), (-0.60, 0.165, 0.790), (-0.76, 0.140, 0.790), (-0.82, 0.10, 0.775)]:
        sr.append(ring_xy(z, w, 0.69, yt, N, e=3.6, wt=w * 0.96, et=2.4))
    body.append(loft(sr, 'seat', SEAT, subsurf=S))

    # grab rail around the pillion, tail lamp cluster with indicators, rear mudguard and plate
    gr = [(0.155, 0.705, -0.45), (0.172, 0.745, -0.58), (0.170, 0.755, -0.78), (0.130, 0.745, -0.885), (0.06, 0.735, -0.925), (0, 0.733, -0.932)]
    rail = gr + [(-p[0], p[1], p[2]) for p in gr[-2::-1]]
    body.append(tube(rail, 0.016, 'grab_rail', ALU, seg=10 if hi else 7))
    tl = [ring_xy(z, w, yb, yt, Ns, e=2.6) for z, w, yb, yt in [(-0.93, 0.095, 0.60, 0.665), (-0.955, 0.088, 0.602, 0.660), (-0.968, 0.06, 0.61, 0.652)]]
    tail.append(loft(tl, 'tail_lamp', TAIL, subsurf=s1))
    for s in (1, -1):
        body.append(loft([ring_xy(z, 0.03, 0.585, 0.612, Ns, e=2.6, xc=s * 0.108) for z in (-0.90, -0.935, -0.945)], 'indicator_rear', IND, subsurf=s1))
    body.append(loft([ring_xy(z, w, yb, yt, Ns, e=3.5) for z, w, yb, yt in [(-0.86, 0.09, 0.47, 0.56), (-0.93, 0.085, 0.42, 0.55), (-0.965, 0.08, 0.36, 0.49)]], 'tail_hugger', TRIM, subsurf=s1))
    body.append(box((0, 0.385, -0.958), (0.215, 0.115, 0.012), 'plate_mount_rear', TRIM, bevel=0.004, seg=BS))
    body.append(quad([(-0.10, 0.335, -0.966), (0.10, 0.335, -0.966), (0.10, 0.435, -0.966), (-0.10, 0.435, -0.966)], 'plate_rear', PLATE,
                     uv=[(1, 0.25), (0, 0.25), (0, 0.75), (1, 0.75)]))
    body.append(box((0, 0.452, -0.962), (0.07, 0.022, 0.03), 'plate_lamp', TRIM, bevel=0.005, seg=BS))
    body.append(box((0, 0.33, -0.955), (0.10, 0.025, 0.012), 'reflector', REFL, bevel=0.003, seg=BS))
    # rear inner fender over the 10" wheel
    rf = []
    for a in range(-40, 100, 12):
        t = math.radians(a)
        cz, cy = RA - 0.25 * math.sin(t), 0.217 + 0.25 * math.cos(t)
        rf.append([(-0.06, cy, cz), (0.06, cy, cz), (0.06, cy + 0.01, cz), (-0.06, cy + 0.01, cz)])
    body.append(loft(rf, 'rear_fender', TRIM, subsurf=0))

    # power unit on the left: CVT case (cast alloy), air box, kick lever; crankcase under the floor
    cv = []
    for z, w, yb, yt in [(-0.10, 0.03, 0.20, 0.33), (-0.16, 0.05, 0.17, 0.36), (-0.35, 0.055, 0.16, 0.34), (-0.55, 0.05, 0.15, 0.30), (-0.66, 0.04, 0.16, 0.27), (-0.71, 0.02, 0.18, 0.25)]:
        cv.append(ring_xy(z, w, yb, yt, Ns, e=3.2, xc=0.125))
    body.append(loft(cv, 'cvt_case', CAST, subsurf=s1))
    body.append(loft([ring_xy(z, w, yb, yt, Ns, e=3.5, xc=0.13) for z, w, yb, yt in [(-0.25, 0.03, 0.34, 0.43), (-0.33, 0.045, 0.33, 0.47), (-0.50, 0.045, 0.33, 0.47), (-0.56, 0.03, 0.35, 0.44)]], 'air_box', TRIM, subsurf=s1))
    body.append(loft([ring_xy(z, w, yb, yt, Ns, e=3) for z, w, yb, yt in [(-0.02, 0.06, 0.17, 0.27), (-0.10, 0.10, 0.15, 0.30), (-0.22, 0.10, 0.15, 0.30), (-0.28, 0.06, 0.17, 0.27)]], 'crankcase', CAST, subsurf=s1))
    body.append(tube([(0.18, 0.27, -0.30), (0.19, 0.30, -0.40), (0.19, 0.35, -0.45)], 0.009, 'kick_lever', DARKSTEEL, seg=6))
    # rear shock (left) with a coil spring
    top, bot = Vector((0.16, 0.50, -0.50)), Vector((0.16, 0.29, -0.60))
    body.append(tube([tuple(bot), tuple(top)], 0.012, 'shock_rod', STEEL, seg=8))
    coil, turns = [], 7
    for i in range(turns * (10 if hi else 6) + 1):
        f = i / (turns * (10 if hi else 6)); a = 2 * math.pi * turns * f
        d = (top - bot)
        u = d.normalized().cross(Vector((1, 0, 0))).normalized(); v = Vector((1, 0, 0))
        p = bot + d * (0.12 + 0.76 * f) + (u * math.cos(a) + v * math.sin(a)) * 0.026
        coil.append(tuple(p))
    if not hi:
        coil = [tuple(bot + (top - bot) * 0.12), tuple(bot + (top - bot) * 0.88)]
    body.append(tube(coil, 0.0055 if hi else 0.024, 'shock_spring', mat('spring_painted_metal', srgb(0x8f1d1d), 0.35, 0.6), seg=5))
    # exhaust on the right: down-pipe under the floor, muffler with a black heat shield and chrome tip
    body.append(tube([(0.0, 0.18, -0.05), (-0.06, 0.13, -0.15), (-0.12, 0.17, -0.32), (-0.15, 0.24, -0.42)], 0.016, 'downpipe', DARKSTEEL, seg=8))
    mf = [ring_xy(z, w, yc - h, yc + h, Ns, e=2.4, xc=-0.165) for z, w, yc, h in [(-0.40, 0.03, 0.25, 0.035), (-0.45, 0.055, 0.27, 0.065), (-0.70, 0.055, 0.30, 0.065), (-0.82, 0.045, 0.32, 0.055), (-0.86, 0.025, 0.325, 0.03)]]
    body.append(loft(mf, 'muffler', DARKSTEEL, subsurf=s1))
    body.append(loft([ring_xy(z, 0.045, 0.30, 0.38, Ns, e=4, xc=-0.205) for z in (-0.48, -0.70)], 'heat_shield', TRIM, subsurf=s1))
    body.append(loft([ring_xy(z, 0.017, 0.305, 0.339, 10, e=2, xc=-0.165) for z in (-0.85, -0.885)], 'tip', CHROME, cap=False))
    # side stand (folded) and centre stand (folded) on the frame
    body.append(tube([(0.11, 0.17, -0.12), (0.15, 0.16, -0.24), (0.17, 0.18, -0.36)], 0.011, 'side_stand', DARKSTEEL, seg=6))
    body.append(box((0.17, 0.18, -0.37), (0.04, 0.008, 0.03), 'stand_foot', DARKSTEEL, bevel=0.003, seg=BS))
    for s in (1, -1):
        body.append(tube([(s * 0.085, 0.14, -0.18), (s * 0.10, 0.12, -0.32), (s * 0.10, 0.15, -0.42)], 0.012, 'centre_stand', DARKSTEEL, seg=6))

    # wheels: 12" five-spoke alloy front with a 190 mm disc, 10" alloy rear with the drum in the hub
    wheels = []
    for idx, (z, R, rim, wid) in enumerate([(FA, FR, 0.1525, 0.090), (RA, RR, 0.127, 0.090)]):
        c = (0, R, z)
        side = R - rim                         # sidewall height
        hw = wid / 2
        prof = [(-hw * 0.70, rim - 0.004), (-hw * 0.98, rim + side * 0.30), (-hw, rim + side * 0.62), (-hw * 0.86, R - 0.012), (-hw * 0.55, R - 0.002), (0, R),
                (hw * 0.55, R - 0.002), (hw * 0.86, R - 0.012), (hw, rim + side * 0.62), (hw * 0.98, rim + side * 0.30), (hw * 0.70, rim - 0.004), (0, rim - 0.010)]
        crown = {3, 4, 5, 6, 7}
        def groove(k, i, x, r, seg_n=(96 if hi else 36)):
            if not hi or i not in crown:
                return 0.0
            # directional tread: diagonal grooves offset across the crown, a centre rib on the 12"
            ph = (k + (abs(x) / hw) * 3) % 6
            return -0.0045 if ph < 1.2 else 0.0
        seg = 96 if hi else 24
        if not hi:   # traffic tyre: fewer profile points
            prof = [prof[i] for i in (0, 2, 3, 5, 7, 8, 10, 11)]
            crown = set()
        parts = [revolve(prof, c, seg, f'tyre{idx}', RUBBER, groove)]
        lip = [(-wid * 0.36, rim - 0.022), (-wid * 0.38, rim + 0.006), (-wid * 0.32, rim + 0.008), (-wid * 0.30, rim - 0.012), (wid * 0.30, rim - 0.012), (wid * 0.32, rim + 0.008),
               (wid * 0.38, rim + 0.006), (wid * 0.36, rim - 0.022)]
        parts.append(revolve(lip, c, 40 if hi else 16, f'rim{idx}', ALLOY))
        parts.append(cyl_x(c, 0.042 if idx == 0 else 0.07, 0.075 if idx == 0 else 0.06, f'hub{idx}', ALLOY, seg=20 if hi else 12))
        for k in range(5):                     # spokes, slightly twisted
            a = 2 * math.pi * k / 5 + (0.3 if idx else 0)
            pts = []
            for f, wdt in ((0.0, 0.018), (1.0, 0.011)):
                rr = (0.04 if idx == 0 else 0.065) + f * (rim - 0.012 - (0.04 if idx == 0 else 0.065))
                aa = a + f * 0.18
                pts.append((rr, aa, wdt))
            bm = bmesh.new(); vv = []
            for rr, aa, wdt in pts:
                for sx in (-1, 1):
                    for sw in (-1, 1):
                        ta = aa + sw * wdt / rr
                        vv.append(bm.verts.new(B((c[0] + sx * 0.012, c[1] + rr * math.sin(ta), c[2] + rr * math.cos(ta)))))
            q = vv
            for f in [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]:
                bm.faces.new([q[i] for i in f])
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            parts.append(obj_from_bm(bm, 'spoke', ALLOY, True, 0, 30))
        if idx == 0:   # front disc on the left, wavy-free plain rotor with a carrier
            parts.append(revolve([(0.040, 0.060), (0.040, 0.095), (0.044, 0.095), (0.044, 0.060)], c, 40 if hi else 16, 'disc', STEEL))
        else:          # rear drum brake plate on the right
            parts.append(cyl_x((-0.035, R, z), 0.078, 0.02, 'drum_plate', CAST, seg=20 if hi else 12))
        w = join(parts, f'wheel{idx}_Motorbike_02')
        wheels.append(w)

    if os.environ.get('PARTS'):
        agg = {}
        for o in body:
            k = o.name.split('.')[0]; agg[k] = agg.get(k, 0) + tris(o)
        print('PARTS', sorted(agg.items(), key=lambda kv: -kv[1]))
    b = join(body, 'body_Motorbike_02')
    h = join(head, 'head_Motorbike_02')
    t = join(tail, 'tail_Motorbike_02')
    return b, h, t, wheels


def rider():
    """the woman from the old model: refit so her soles rest on the floorboard and her hands close on the grips"""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=OLD)
    new = [o for o in bpy.data.objects if o not in before]
    src = next(o for o in new if o.name.startswith('body_Motorbike_02'))
    me = src.data
    rid = next(i for i, m in enumerate(me.materials) if 'component' in m.name)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index != rid], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    m2 = bpy.data.meshes.new('rider'); bm.to_mesh(m2); bm.free()
    m2.materials.clear(); m2.materials.append(me.materials[rid])
    m2.materials[0].name = 'rider_saree_woman'
    for p in m2.polygons:
        p.material_index = 0
    m2.transform(src.matrix_world)
    # soles 0.252 -> 0.305 (floor mat top), hands 0.934 -> ~1.02 at the grips, hips onto the seat
    k = 1.05
    m2.transform(Matrix.Translation((0, 0.0, 0.045)) @ Matrix.Diagonal((k, k, k, 1)))
    o = bpy.data.objects.new('rider_Motorbike_02', m2)
    bpy.context.scene.collection.objects.link(o)
    for x in new:
        bpy.data.objects.remove(x, do_unlink=True)
    return o


def export(path, objs):
    root = bpy.data.objects.new('veh_Motorbike_02', None)
    bpy.context.scene.collection.objects.link(root)
    for o in objs:
        o.parent = root
    for x in bpy.context.selected_objects:
        x.select_set(False)
    root.select_set(True)
    for o in objs:
        o.select_set(True)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_extras=True, export_image_format='AUTO')
    print('EXPORT', path)
    return root


def tris(o):
    o.data.calc_loop_triangles(); return len(o.data.loop_triangles)


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()
    init_mats()


for hi in (False, True):
    clear()
    b, h, t, ws = build(hi)
    r = rider()
    objs = [b, h, t, *ws, r]
    print('TRIS', 'hi' if hi else 'lo', {o.name: tris(o) for o in objs})
    export(os.path.join(OUT, 'hi' if hi else '', 'Motorbike_02.glb'), objs)
    if not hi:   # silhouette for the shadow pass: everything joined and decimated
        for o in objs:
            c = o.copy(); c.data = o.data.copy(); bpy.context.scene.collection.objects.link(c)
        sil = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.endswith('.001')]
        s = join(sil, 'shadow_Motorbike_02')
        s.data.materials.clear()
        dm = s.modifiers.new('d', 'DECIMATE'); dm.ratio = 1100 / max(1, tris(s))
        bpy.context.view_layer.objects.active = s; bpy.ops.object.modifier_apply(modifier='d')
        for x in bpy.context.selected_objects:
            x.select_set(False)
        s.select_set(True)
        print('SHADOW tris', tris(s))
        bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'Motorbike_02_shadow.glb'), export_format='GLB', use_selection=True, export_apply=True, export_materials='NONE')
