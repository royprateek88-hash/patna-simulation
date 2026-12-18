"""Procedurally builds a photorealistic Patna CNG Auto-Rickshaw (Bajaj RE Compact style) and exports GLB/glTF LODs.

Run in Blender (headless):
    blender -b --factory-startup --python tools/blender/build_auto.py -- [options]

Default outputs (game-ready hierarchy with root `veh_Auto` and named wheels/lamps/handlebar):
    assets/models/cars/Auto.glb             (traffic LOD)
    assets/models/cars/hi/Auto.glb          (player / hi-detail LOD)
    tools/blender/auto_tex/Auto_shadow.glb  (decimated shadow silhouette)

Game coordinate convention (glTF Y-up, metres):
    +X = vehicle left, +Y = up, +Z = forward, ground at Y = 0.
    Blender gets B(x, y, z) = (x, -z, y).

Matches `src/vehicles/driver-fit.js` (`Auto`), `src/core/assets.js`, `src/gameplay/player.js`, and `src/vehicles/vehicle-lamps.js`:
    - Wheels: `wheel0_Auto` (front), `wheel1_Auto` (rear left), `wheel2_Auto` (rear right)
    - Lamps: `head_Auto`, `tail_Auto`, plus `indicator_amber_lens` & `revlight_lens`
    - Steering: `handle_Auto` (centered on grip pivot `(0, 1.10, 0.88)`, grips at `x = ±0.36`)
    - Glass: `auto_glass` material name (matched by `isGlass`)
"""

import argparse
import math
import subprocess
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TEX_DIR = HERE / "auto_tex"
TEX_SCRIPT = HERE / "build_auto_textures.py"

# ------------------------------------------------------------------ Dimensions (metres, game space)
FA = 1.000                  # front axle Z
RA = -0.950                 # rear axle Z (wheelbase = 1.95 m)
TRACK_HALF = 0.575          # rear half-track (1150 mm track width)
WHEEL_R = 0.220             # 4.00-8 tyre outer radius (440 mm diameter)
RIM_R = 0.116               # 8" split-rim outer flange (< 0.67 * WHEEL_R for traffic tyrePatch)
TIRE_W = 0.122              # fuller balloon 4.00-8 tyre section width

# Driver fit anchor (must align with src/vehicles/driver-fit.js Auto)
CTRL_Y = 1.100
CTRL_Z = 0.880
GRIP_SPAN = 0.360

# UV regions inside auto_body_diff.png
UV_GREEN = (0.02, 0.455, 0.52, 0.985)        # enamel green (lower dust -> glossy -> beltline AO)
UV_LIVERY = (0.015, 0.258, 0.535, 0.442)     # "CNG ◆ पटना नगर" yellow-striped band
UV_LOUVERS = (0.585, 0.585, 0.965, 0.945)    # rear engine cooling louvers + RE CNG badge
UV_REFLECT = (0.560, 0.484, 0.990, 0.546)    # reflective red/white chevron tape
UV_SPEEDO = (0.025, 0.025, 0.325, 0.225)     # speedometer + CNG gauge
UV_METER = (0.370, 0.030, 0.630, 0.220)      # digital auto fare meter
UV_CNG_TRI = (0.715, 0.040, 0.935, 0.210)    # green/yellow CNG triangle emblem

# UV regions inside auto_canvas_diff.png
UV_CANVAS = (0.02, 0.465, 0.98, 0.985)       # woven mustard-yellow canvas with folds & weathering
UV_CANVAS_TRIM = (0.01, 0.402, 0.99, 0.456)  # stitched black hem + brass snap studs
UV_ROUTE = (0.005, 0.205, 0.995, 0.395)      # "पटना जंक्शन • कंकड़बाग"
UV_SHUBH = (0.005, 0.005, 0.995, 0.195)      # "शुभ यात्रा"

# UV regions inside auto_parts_diff.png
UV_SEAT = (0.02, 0.535, 0.48, 0.98)          # pleated stitched seat rexine
UV_PIPING = (0.02, 0.505, 0.48, 0.520)       # cream/tan seat piping trim
UV_FLOOR = (0.52, 0.52, 0.98, 0.98)          # ribbed rubber floor mat & mudflaps
UV_ABS = (0.02, 0.02, 0.48, 0.48)            # pebble-grain black ABS & powder-coated tubes
UV_TYRE_TREAD = (0.52, 0.26, 0.98, 0.49)     # 4.00-8 tyre tread grooves
UV_TYRE_SIDE = (0.52, 0.02, 0.98, 0.24)      # 4.00-8 tyre ribbed sidewall


def B(p):
    """Convert game space (x left, y up, z forward) to Blender space (x, -z, y)."""
    return Vector((p[0], -p[2], p[1]))


def srgb(h):
    c = [((h >> s) & 255) / 255.0 for s in (16, 8, 0)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


# ------------------------------------------------------------------ Materials
MATS = {}


def load_img(name, colorspace="sRGB"):
    path = TEX_DIR / name
    img = bpy.data.images.load(str(path), check_existing=True)
    img.colorspace_settings.name = colorspace
    img.pack()
    return img


def make_mat(name, color=(0.5, 0.5, 0.5), rough=0.5, metal=0.0, coat=0.0, coat_rough=0.05,
             diff_img=None, nor_img=None, rough_img=None, nor_strength=0.75, alpha=1.0):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        m.blend_method = "BLEND"
    if coat > 0.0:
        for k in ("Coat Weight", "Clearcoat"):
            if k in bsdf.inputs:
                bsdf.inputs[k].default_value = coat
        for k in ("Coat Roughness", "Clearcoat Roughness"):
            if k in bsdf.inputs:
                bsdf.inputs[k].default_value = coat_rough

    if diff_img:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = load_img(diff_img, "sRGB")
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if rough_img:
        tex_r = nt.nodes.new("ShaderNodeTexImage")
        tex_r.image = load_img(rough_img, "Non-Color")
        nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])
    if nor_img:
        tex_n = nt.nodes.new("ShaderNodeTexImage")
        tex_n.image = load_img(nor_img, "Non-Color")
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = nor_strength
        nt.links.new(tex_n.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

    MATS[name] = m
    return m


def init_mats(hi: bool):
    MATS.clear()
    global BODY, CANVAS, PARTS, TYRE, RIM, CHROME, ALU, SPRING, GLASS, MIRROR, HEAD, TAIL, IND, REV
    # Keep auto_body & auto_rim names compatible with src/core/assets.js CAR_FIX.Auto.
    # Top 4 largest textured materials (auto_parts, auto_body, auto_tyre, auto_canvas) survive traffic instancing!
    BODY = make_mat(
        "auto_body", srgb(0x0c562c), rough=0.30, metal=0.0, coat=0.90 if hi else 0.0, coat_rough=0.05,
        diff_img="auto_body_diff.png", nor_img="auto_body_nor.png" if hi else None, nor_strength=0.70,
    )
    CANVAS = make_mat(
        "auto_canvas", srgb(0xe4a916), rough=1.0, metal=0.0,
        diff_img="auto_canvas_diff.png", nor_img="auto_canvas_nor.png" if hi else None,
        rough_img="auto_canvas_rough.png" if hi else None, nor_strength=0.85,
    )
    PARTS = make_mat(
        "auto_parts", srgb(0x1a1b1e), rough=1.0, metal=0.0,
        diff_img="auto_parts_diff.png", nor_img="auto_parts_nor.png" if hi else None,
        rough_img="auto_parts_rough.png" if hi else None, nor_strength=0.90,
    )
    TYRE = make_mat(
        "auto_tyre", srgb(0x28282b), rough=1.0, metal=0.0,
        diff_img="auto_parts_diff.png", nor_img="auto_parts_nor.png" if hi else None,
        rough_img="auto_parts_rough.png" if hi else None, nor_strength=1.05,
    )
    RIM = make_mat("auto_rim", srgb(0x8d9195), rough=0.42, metal=0.55)
    CHROME = make_mat("auto_chrome", srgb(0xe0e3e7), rough=0.07, metal=1.0)
    ALU = make_mat("auto_cast_alu", srgb(0x63676c), rough=0.44, metal=0.78)
    SPRING = make_mat("auto_spring_red", srgb(0x981b18), rough=0.32, metal=0.48)
    GLASS = make_mat("auto_glass", srgb(0x182329), rough=0.06, metal=0.0, alpha=0.52)
    MIRROR = make_mat("auto_mirror", srgb(0xaab4bc), rough=0.02, metal=1.0)
    HEAD = make_mat("headlight_lens", srgb(0xd4dce2), rough=0.03, metal=0.05, alpha=0.26)
    TAIL = make_mat("taillight_lens", srgb(0x8a0c10), rough=0.14, metal=0.15)
    IND = make_mat("indicator_amber_lens", srgb(0xe08212), rough=0.14, metal=0.05)
    REV = make_mat("revlight_lens", srgb(0xd8dce0), rough=0.12, metal=0.10)


# ------------------------------------------------------------------ Mesh & UV builders
def default_rect(mat):
    if mat is BODY:
        return UV_GREEN
    if mat is CANVAS:
        return UV_CANVAS
    if mat is PARTS:
        return UV_ABS
    if mat is TYRE:
        return UV_TYRE_SIDE
    return (0.0, 0.0, 1.0, 1.0)


def assign_uv_rect(bm, rect):
    uv_lay = bm.loops.layers.uv.verify()
    u0, v0, u1, v1 = rect
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    zs = [v.co.z for v in bm.verts]
    dx = max(1e-5, max(xs) - min(xs))
    dy = max(1e-5, max(ys) - min(ys))
    dz = max(1e-5, max(zs) - min(zs))
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for l in f.loops:
            co = l.vert.co
            if ax >= ay and ax >= az:
                s, t = (co.y - min(ys)) / dy, (co.z - min(zs)) / dz
            elif ay >= ax and ay >= az:
                s, t = (co.x - min(xs)) / dx, (co.z - min(zs)) / dz
            else:
                s, t = (co.x - min(xs)) / dx, (co.y - min(ys)) / dy
            l[uv_lay].uv = (u0 + s * (u1 - u0), v0 + t * (v1 - v0))


def obj_from_bm(bm, name, mat, smooth=True, angle=42, uv_rect=None, subsurf=0, recalc_normals=True, preserve_uv=False):
    if recalc_normals:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    uv_lay = bm.loops.layers.uv.verify()
    if uv_rect is not None:
        assign_uv_rect(bm, uv_rect)
    elif not preserve_uv:
        if mat in (BODY, CANVAS, PARTS, TYRE):
            assign_uv_rect(bm, default_rect(mat))
        else:
            for f in bm.faces:
                for l in f.loops:
                    l[uv_lay].uv = (0.5, 0.5)

    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(mat)

    for x in bpy.context.selected_objects:
        x.select_set(False)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    if subsurf:
        mod = o.modifiers.new("ss", "SUBSURF")
        mod.levels = mod.render_levels = subsurf
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if smooth:
        try:
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
        except Exception:
            bpy.ops.object.shade_smooth()
    return o


def loft_rings(rings, name, mat, closed_u=True, cap_ends=False, angle=42, uv_rect=None, flip=False, swap_uv=False):
    """Loft list of equal-length game-space point rings with continuous parametric UVs."""
    bm = bmesh.new()
    vs = [[bm.verts.new(B(p)) for p in r] for r in rings]
    n = len(rings[0])
    m = len(rings)
    uv_lay = bm.loops.layers.uv.verify()
    u0, v0, u1, v1 = uv_rect or default_rect(mat)

    for j in range(m - 1):
        a, b = vs[j], vs[j + 1]
        for i in range(n if closed_u else n - 1):
            inext = (i + 1) % n
            verts = (a[i], a[inext], b[inext], b[i])
            if flip:
                verts = verts[::-1]
            f = bm.faces.new(verts)
            s0 = i / max(1, n if closed_u else n - 1)
            s1 = (i + 1) / max(1, n if closed_u else n - 1)
            t0 = j / max(1, m - 1)
            t1 = (j + 1) / max(1, m - 1)
            if swap_uv:
                uvs = [(u0 + t0 * (u1 - u0), v0 + s0 * (v1 - v0)),
                       (u0 + t0 * (u1 - u0), v0 + s1 * (v1 - v0)),
                       (u0 + t1 * (u1 - u0), v0 + s1 * (v1 - v0)),
                       (u0 + t1 * (u1 - u0), v0 + s0 * (v1 - v0))]
            else:
                uvs = [(u0 + s0 * (u1 - u0), v0 + t0 * (v1 - v0)),
                       (u0 + s1 * (u1 - u0), v0 + t0 * (v1 - v0)),
                       (u0 + s1 * (u1 - u0), v0 + t1 * (v1 - v0)),
                       (u0 + s0 * (u1 - u0), v0 + t1 * (v1 - v0))]
            if flip:
                uvs = uvs[::-1]
            for l, uv in zip(f.loops, uvs):
                l[uv_lay].uv = uv

    if cap_ends and closed_u:
        for r, rev in ((vs[0], True), (vs[-1], False)):
            f = bm.faces.new(r[::-1] if rev else r)
            for l in f.loops:
                l[uv_lay].uv = ((u0 + u1) * 0.5, (v0 + v1) * 0.5)

    return obj_from_bm(bm, name, mat, smooth=True, angle=angle, uv_rect=None, preserve_uv=True)


def thick_shell(rings, thickness, name, mat, angle=44, uv_rect=None, wall_dir="normal", inward_bias=0.5, sub_uv=(0.0, 0.0, 1.0, 1.0)):
    """Turn a 2D grid of game-space points [row][col] into a watertight closed double-sided solid shell."""
    R = len(rings)
    C = len(rings[0])
    pts = [[Vector(p) for p in row] for row in rings]

    norms = [[Vector((0, 0, 0)) for _ in range(C)] for _ in range(R)]
    for j in range(R):
        for i in range(C):
            du = pts[j][min(C - 1, i + 1)] - pts[j][max(0, i - 1)]
            dv = pts[min(R - 1, j + 1)][i] - pts[max(0, j - 1)][i]
            n = du.cross(dv)
            if n.length > 1e-8:
                n.normalize()
            else:
                n = Vector((0, 1, 0))
            if wall_dir == "out_x" and n.x * (1 if pts[j][i].x >= 0 else -1) < 0:
                n = -n
            norms[j][i] = n

    outer = [[pts[j][i] + norms[j][i] * (thickness * (1.0 - inward_bias)) for i in range(C)] for j in range(R)]
    inner = [[pts[j][i] - norms[j][i] * (thickness * inward_bias) for i in range(C)] for j in range(R)]

    bm = bmesh.new()
    vo = [[bm.verts.new(B(p)) for p in row] for row in outer]
    vi = [[bm.verts.new(B(p)) for p in row] for row in inner]
    uv_lay = bm.loops.layers.uv.verify()
    u0, v0, u1, v1 = uv_rect or default_rect(mat)
    su_a, sv_a, su_b, sv_b = sub_uv

    def set_face_uv(f, quad_uvs):
        for l, (su, sv) in zip(f.loops, quad_uvs):
            l[uv_lay].uv = (u0 + su * (u1 - u0), v0 + sv * (v1 - v0))

    for j in range(R - 1):
        for i in range(C - 1):
            fo = bm.faces.new((vo[j][i], vo[j][i + 1], vo[j + 1][i + 1], vo[j + 1][i]))
            fi = bm.faces.new((vi[j][i], vi[j + 1][i], vi[j + 1][i + 1], vi[j][i + 1]))
            s0 = su_a + (i / (C - 1)) * (su_b - su_a)
            s1 = su_a + ((i + 1) / (C - 1)) * (su_b - su_a)
            t0 = sv_a + (j / (R - 1)) * (sv_b - sv_a)
            t1 = sv_a + ((j + 1) / (R - 1)) * (sv_b - sv_a)
            set_face_uv(fo, [(s0, t0), (s1, t0), (s1, t1), (s0, t1)])
            set_face_uv(fi, [(s0, t0), (s0, t1), (s1, t1), (s1, t0)])

    for i in range(C - 1):
        bm.faces.new((vo[0][i], vi[0][i], vi[0][i + 1], vo[0][i + 1]))
        bm.faces.new((vo[-1][i], vo[-1][i + 1], vi[-1][i + 1], vi[-1][i]))
    for j in range(R - 1):
        bm.faces.new((vo[j][0], vo[j + 1][0], vi[j + 1][0], vi[j][0]))
        bm.faces.new((vo[j][-1], vi[j][-1], vi[j + 1][-1], vo[j + 1][-1]))

    for f in bm.faces:
        for l in f.loops:
            if l[uv_lay].uv.length == 0:
                l[uv_lay].uv = ((u0 + u1) * 0.5, (v0 + v1) * 0.5)

    return obj_from_bm(bm, name, mat, smooth=True, angle=angle, uv_rect=None, preserve_uv=True)


def build_rounded_window_curtain(grid_fn, win_u0, win_u1, win_v0, win_v1, rad_u, rad_v,
                               thickness, name_prefix, canvas_mat, trim_mat, glass_mat, hi,
                               uv_rect=None, welt_r=0.005, inward_bias=0.35):
    """Build a watertight rounded-corner cutout shell with continuous UVs, perimeter welt piping, and glass pane."""
    parts = []
    uc = (win_u0 + win_u1) * 0.5
    vc = (win_v0 + win_v1) * 0.5
    hu = (win_u1 - win_u0) * 0.5
    hv = (win_v1 - win_v0) * 0.5
    ru = min(rad_u, hu * 0.85)
    rv = min(rad_v, hv * 0.85)

    # Generate perimeter angles including exact outer square corner directions so corners remain crisp
    corner_angs = sorted([math.atan2(cv - vc, cu - uc) % (2 * math.pi)
                          for cu, cv in ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))])
    n_arc = 64 if hi else 28
    angs = [2 * math.pi * k / n_arc for k in range(n_arc)]
    merged = []
    for a in sorted(angs + corner_angs):
        if not merged or abs(a - merged[-1]) > 0.020:
            merged.append(a)
        elif a in corner_angs:
            merged[-1] = a

    def inner_pt(a):
        ca, sa = math.cos(a), math.sin(a)
        sx = 1.0 if ca >= 0 else -1.0
        sy = 1.0 if sa >= 0 else -1.0
        bx = hu - ru
        by = hv - rv
        tx = abs(ca) * by
        ty = abs(sa) * bx
        # Intersect ray (ca, sa) with rounded rectangle around (uc, vc)
        for lo, hi_t in [(0.0, max(hu, hv) * 2.0)]:
            pass
        # Parametric exact ray vs rounded box intersection by binary search (monotone convex)
        t_lo, t_hi = 0.0, max(hu, hv) * 2.0
        for _ in range(20):
            tm = 0.5 * (t_lo + t_hi)
            px = max(0.0, abs(tm * ca) - bx)
            py = max(0.0, abs(tm * sa) - by)
            d2 = (px / max(1e-6, ru)) ** 2 + (py / max(1e-6, rv)) ** 2
            if d2 <= 1.0:
                t_lo = tm
            else:
                t_hi = tm
        return (uc + t_lo * ca, vc + t_lo * sa)

    def outer_pt(a):
        ca, sa = math.cos(a), math.sin(a)
        t_vals = []
        if ca > 1e-6:
            t_vals.append((1.0 - uc) / ca)
        elif ca < -1e-6:
            t_vals.append((0.0 - uc) / ca)
        if sa > 1e-6:
            t_vals.append((1.0 - vc) / sa)
        elif sa < -1e-6:
            t_vals.append((0.0 - vc) / sa)
        t = min(tv for tv in t_vals if tv > 0)
        return (max(0.0, min(1.0, uc + t * ca)), max(0.0, min(1.0, vc + t * sa)))

    uv_rings = [[], [], []]
    in_uvs = [inner_pt(a) for a in merged]
    out_uvs = [outer_pt(a) for a in merged]
    for (ui, vi), (uo, vo) in zip(in_uvs, out_uvs):
        uv_rings[0].append((ui, vi))
        uv_rings[1].append(((ui + uo) * 0.5, (vi + vo) * 0.5))
        uv_rings[2].append((uo, vo))

    R = 3
    C = len(merged)
    pts = [[Vector(grid_fn(u, v)) for (u, v) in row] for row in uv_rings]
    norms = [[Vector((0, 0, 0)) for _ in range(C)] for _ in range(R)]
    for j in range(R):
        for i in range(C):
            i_prev = (i - 1) % C
            i_next = (i + 1) % C
            du = pts[j][i_next] - pts[j][i_prev]
            dv = pts[min(R - 1, j + 1)][i] - pts[max(0, j - 1)][i]
            n = dv.cross(du)
            norms[j][i] = n.normalized() if n.length > 1e-8 else Vector((0, 1, 0))

    outer = [[pts[j][i] + norms[j][i] * (thickness * (1.0 - inward_bias)) for i in range(C)] for j in range(R)]
    inner = [[pts[j][i] - norms[j][i] * (thickness * inward_bias) for i in range(C)] for j in range(R)]
    bm = bmesh.new()
    vo_v = [[bm.verts.new(B(p)) for p in row] for row in outer]
    vi_v = [[bm.verts.new(B(p)) for p in row] for row in inner]
    uv_lay = bm.loops.layers.uv.verify()
    u_a, v_a, u_b, v_b = uv_rect or UV_CANVAS

    def to_uv(u, v):
        return (u_a + u * (u_b - u_a), v_a + v * (v_b - v_a))

    for j in range(R - 1):
        for i in range(C):
            i1 = (i + 1) % C
            fo = bm.faces.new((vo_v[j][i], vo_v[j + 1][i], vo_v[j + 1][i1], vo_v[j][i1]))
            fi = bm.faces.new((vi_v[j][i], vi_v[j][i1], vi_v[j + 1][i1], vi_v[j + 1][i]))
            u00 = to_uv(*uv_rings[j][i])
            u10 = to_uv(*uv_rings[j + 1][i])
            u11 = to_uv(*uv_rings[j + 1][i1])
            u01 = to_uv(*uv_rings[j][i1])
            for l, uv in zip(fo.loops, (u00, u10, u11, u01)):
                l[uv_lay].uv = uv
            for l, uv in zip(fi.loops, (u00, u01, u11, u10)):
                l[uv_lay].uv = uv
    # Inner window rim & outer curtain border caps
    for i in range(C):
        i1 = (i + 1) % C
        f_in = bm.faces.new((vo_v[0][i], vo_v[0][i1], vi_v[0][i1], vi_v[0][i]))
        f_out = bm.faces.new((vo_v[-1][i], vi_v[-1][i], vi_v[-1][i1], vo_v[-1][i1]))
        for f_edge, j_edge in ((f_in, 0), (f_out, -1)):
            c_uv = to_uv(*uv_rings[j_edge][i])
            for l in f_edge.loops:
                l[uv_lay].uv = c_uv

    parts.append(obj_from_bm(bm, f"{name_prefix}_canvas", canvas_mat, smooth=True, angle=46, preserve_uv=True))

    # Perimeter rubber/vinyl welt piping around rounded window cutout
    w_pts = [grid_fn(u, v) for (u, v) in in_uvs] + [grid_fn(*in_uvs[0])]
    parts.append(tube(w_pts, welt_r, f"{name_prefix}_wframe", trim_mat, seg=7 if welt_r > 0.007 else 6, cap=False, uv_rect=UV_ABS))

    # Curved double-sided PVC clear window filling the rounded frame
    win_center_o = Vector(grid_fn(uc, vc))
    bm_g = bmesh.new()
    vc_n = sum(norms[0], Vector((0, 0, 0)))
    vc_n = vc_n.normalized() if vc_n.length > 1e-8 else norms[0][0]
    vc_o = bm_g.verts.new(B(win_center_o + vc_n * 0.0018))
    vc_i = bm_g.verts.new(B(win_center_o - vc_n * 0.0018))
    gr_o = [bm_g.verts.new(B(Vector(grid_fn(u, v)) + norms[0][idx] * 0.0018)) for idx, (u, v) in enumerate(in_uvs)]
    gr_i = [bm_g.verts.new(B(Vector(grid_fn(u, v)) - norms[0][idx] * 0.0018)) for idx, (u, v) in enumerate(in_uvs)]
    for i in range(C):
        i1 = (i + 1) % C
        bm_g.faces.new((vc_o, gr_o[i1], gr_o[i]))
        bm_g.faces.new((vc_i, gr_i[i], gr_i[i1]))
    parts.append(obj_from_bm(bm_g, f"{name_prefix}_glass", glass_mat, smooth=True, angle=50))
    return parts


def tube(path, r, name, mat, seg=10, cap=True, uv_rect=None):
    """Smooth circular tube along a game-space polyline."""
    rings = []
    n = len(path)
    for i, p in enumerate(path):
        pv = Vector(p)
        a = Vector(path[max(0, i - 1)])
        b = Vector(path[min(n - 1, i + 1)])
        t = (b - a)
        if t.length < 1e-8:
            t = Vector((0, 0, 1))
        t.normalize()
        up = Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))
        u = t.cross(up).normalized()
        v = u.cross(t).normalized()
        rr = r[i] if isinstance(r, (list, tuple)) else r
        rings.append([tuple(pv + (u * math.cos(2 * math.pi * k / seg) + v * math.sin(2 * math.pi * k / seg)) * rr)
                      for k in range(seg)])
    return loft_rings(rings, name, mat, closed_u=True, cap_ends=cap, angle=60, uv_rect=uv_rect)


def box(c, s, name, mat, bevel=0.0, seg=2, uv_rect=None, rot_x=0.0, rot_y=0.0, rot_z=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    rot = Matrix.Rotation(rot_y, 3, "Y") @ Matrix.Rotation(rot_x, 3, "X") @ Matrix.Rotation(rot_z, 3, "Z")
    for v in bm.verts:
        gp = Vector((v.co.x * s[0], v.co.y * s[1], v.co.z * s[2]))
        gp = rot @ gp
        v.co = B((c[0] + gp.x, c[1] + gp.y, c[2] + gp.z))
    if bevel > 0.0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=seg, affect="EDGES", profile=0.5)
    return obj_from_bm(bm, name, mat, smooth=True, angle=38, uv_rect=uv_rect)


def cyl_axis(c, r, length, axis, name, mat, seg=16, r2=None, uv_rect=None):
    bm = bmesh.new()
    r2 = r if r2 is None else r2
    c = Vector(c)
    if axis == "x":
        u, v, w = Vector((0, 1, 0)), Vector((0, 0, 1)), Vector((1, 0, 0))
    elif axis == "y":
        u, v, w = Vector((1, 0, 0)), Vector((0, 0, 1)), Vector((0, 1, 0))
    else:
        u, v, w = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
    a = [bm.verts.new(B(c - w * (length / 2) + (u * math.sin(2 * math.pi * k / seg) + v * math.cos(2 * math.pi * k / seg)) * r)) for k in range(seg)]
    b = [bm.verts.new(B(c + w * (length / 2) + (u * math.sin(2 * math.pi * k / seg) + v * math.cos(2 * math.pi * k / seg)) * r2)) for k in range(seg)]
    for k in range(seg):
        j = (k + 1) % seg
        bm.faces.new((a[k], a[j], b[j], b[k]))
    bm.faces.new(a[::-1])
    bm.faces.new(b)
    return obj_from_bm(bm, name, mat, smooth=True, angle=40, uv_rect=uv_rect)


def revolve_x(profile, c, seg, name, mat, groove=None, uv_rect=None, uv_mapper=None):
    """Revolve (x_off, r) profile around axle along X centered at game-space c."""
    bm = bmesh.new()
    rings = []
    for k in range(seg):
        a = 2 * math.pi * k / seg
        row = []
        for i, (x, r) in enumerate(profile):
            rr = r + (groove(k, i, x, r) if groove else 0.0)
            row.append(bm.verts.new(B((c[0] + x, c[1] + rr * math.sin(a), c[2] + rr * math.cos(a)))))
        rings.append(row)
    n = len(profile)
    uv_lay = bm.loops.layers.uv.verify()
    for k in range(seg):
        k1 = (k + 1) % seg
        a, b = rings[k], rings[k1]
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((a[i], a[j], b[j], b[i]))
            if uv_mapper is not None:
                uvs = uv_mapper(k, k1, i, j, seg, n)
                for l, uv in zip(f.loops, uvs):
                    l[uv_lay].uv = uv
    return obj_from_bm(bm, name, mat, smooth=True, angle=50, uv_rect=None if uv_mapper else uv_rect,
                       preserve_uv=(uv_mapper is not None))


def decal_patch(pts_grid, name, mat, uv_rect, normal_offset=0.0):
    """Build a crisp curved quad grid mapped cleanly onto uv_rect."""
    R = len(pts_grid)
    C = len(pts_grid[0])
    pts = [[Vector(p) for p in row] for row in pts_grid]
    bm = bmesh.new()
    vs = []
    for j in range(R):
        row = []
        for i in range(C):
            p = pts[j][i]
            if normal_offset != 0.0:
                du = pts[j][min(C - 1, i + 1)] - pts[j][max(0, i - 1)]
                dv = pts[min(R - 1, j + 1)][i] - pts[max(0, j - 1)][i]
                n = du.cross(dv)
                if n.length > 1e-8:
                    p = p + n.normalized() * normal_offset
            row.append(bm.verts.new(B(p)))
        vs.append(row)
    uv_lay = bm.loops.layers.uv.verify()
    u0, v0, u1, v1 = uv_rect
    for j in range(R - 1):
        for i in range(C - 1):
            f = bm.faces.new((vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i]))
            s0, s1 = i / (C - 1), (i + 1) / (C - 1)
            t0, t1 = j / (R - 1), (j + 1) / (R - 1)
            uvs = [(u0 + s0 * (u1 - u0), v0 + t0 * (v1 - v0)),
                   (u0 + s1 * (u1 - u0), v0 + t0 * (v1 - v0)),
                   (u0 + s1 * (u1 - u0), v0 + t1 * (v1 - v0)),
                   (u0 + s0 * (u1 - u0), v0 + t1 * (v1 - v0))]
            for l, uv in zip(f.loops, uvs):
                l[uv_lay].uv = uv
    return obj_from_bm(bm, name, mat, smooth=True, angle=45, uv_rect=None, recalc_normals=False, preserve_uv=True)


def join_objs(objs, name):
    objs = [o for o in objs if o is not None]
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


# ------------------------------------------------------------------ Auto Rickshaw Geometry
def cowl_surface(u_x, y):
    """Parametric Bajaj RE Compact bulbous apron wrapping seamlessly around curved A-pillar cheeks into sills."""
    knots = [
        (0.360, 0.505, 0.785, 1.245),
        (0.490, 0.515, 0.805, 1.300),
        (0.620, 0.520, 0.850, 1.338),
        (0.780, 0.502, 0.895, 1.318),
        (0.950, 0.468, 0.940, 1.228),
        (1.115, 0.432, 0.968, 1.072),
    ]
    w, zb, zn = knots[-1][1:]
    for k0, k1 in zip(knots, knots[1:]):
        if k0[0] <= y <= k1[0]:
            f = (y - k0[0]) / (k1[0] - k0[0])
            w = k0[1] + (k1[1] - k0[1]) * f
            zb = k0[2] + (k1[2] - k0[2]) * f
            zn = k0[3] + (k1[3] - k0[3]) * f
            break
    x = u_x * w
    ax = abs(u_x)
    spine = 0.014 * math.exp(-((ax / 0.14) ** 2)) * max(0.0, 1.0 - abs(y - 0.72) / 0.46)
    z = zn - (zn - zb) * (ax ** 2.25) + spine
    return (x, y, z)


def cowl_ybot(u_x):
    """Wheel-bay arch cutout along front apron bottom (high above center wheel, wrapping low into side sills)."""
    ax = abs(u_x)
    if ax < 0.46:
        t = ax / 0.46
        return 0.495 - 0.135 * (t ** 1.8)
    return 0.360


def build_front_cowl(hi):
    parts = []
    Nu = 36 if hi else 18
    Ny = 20 if hi else 11

    us = [-1.0 + 2.0 * i / (Nu - 1) for i in range(Nu)]
    rings_top = [[cowl_surface(u, cowl_ybot(u) + (1.115 - cowl_ybot(u)) * (j / (Ny - 1))) for u in us] for j in range(Ny)]
    parts.append(thick_shell(rings_top, 0.014, "cowl_upper", BODY, uv_rect=UV_GREEN, inward_bias=0.85))

    # Swept lower sill-return cheeks tucked smoothly behind rounded apron corner (no protruding side wing)
    for sx in (-1, 1):
        gusset = [
            [(sx * 0.420, 0.295, 0.780), (sx * 0.468, 0.295, 0.782), (sx * 0.496, 0.295, 0.786)],
            [(sx * 0.420, 0.335, 0.784), (sx * 0.470, 0.335, 0.786), (sx * 0.502, 0.335, 0.788)],
            [(sx * 0.420, 0.375, 0.788), (sx * 0.474, 0.375, 0.790), (sx * 0.505, 0.375, 0.790)],
        ]
        if sx < 0:
            gusset = [r[::-1] for r in gusset]
        parts.append(thick_shell(gusset, 0.012, f"cowl_gusset_{sx}", BODY, uv_rect=UV_GREEN, inward_bias=0.85))

    # EPDM lower wheel-bay arch beading & cowl trims + black wiper-cowl air intake louver panel
    bot_trim = [cowl_surface(u, cowl_ybot(u) + 0.002) for u in [-1.0 + 2.0 * i / 20 for i in range(21)]]
    parts.append(tube(bot_trim, 0.0085, "cowl_bot_trim", PARTS, seg=8 if hi else 6, uv_rect=UV_ABS))
    for sx in (-1, 1):
        edge = [cowl_surface(sx * 1.0, 0.360 + 0.755 * k / 12) for k in range(13)]
        parts.append(tube(edge, 0.0085, f"cowl_edge_trim_{sx}", PARTS, seg=8 if hi else 6, uv_rect=UV_ABS))
    wcowl = [[cowl_surface(u, 1.095 + 0.020 * j) for u in [-0.75 + 1.50 * i / 12 for i in range(13)]] for j in range(2)]
    parts.append(thick_shell(wcowl, 0.009, "front_wiper_cowl", PARTS, angle=44, inward_bias=0.25, uv_rect=UV_ABS))

    # Registration is applied per vehicle in plates.js.
    _, _, plate_cz = cowl_surface(0.0, 0.575)
    parts.append(box((0, 0.575, plate_cz + 0.008), (0.300, 0.080, 0.014), "fplate_bracket", PARTS, bevel=0.004, seg=2 if hi else 1, uv_rect=UV_ABS))

    # Green CNG Triangle Emblem on nose cheek
    cng_grid = []
    for j in range(2):
        py = 0.665 + 0.070 * j
        row = []
        for i in range(3):
            px = 0.215 + 0.076 * (i / 2)
            _, _, cz = cowl_surface(px / 0.505, py)
            row.append((px, py, cz + 0.008))
        cng_grid.append(row)
    parts.append(decal_patch(cng_grid, "cng_nose_badge", BODY, UV_CNG_TRI))

    # Wide Stamped Steel Front Mudguard + Chrome Crest Trim + Rubber Splash Flap
    fr = []
    Nfa = 18 if hi else 10
    for k in range(Nfa):
        a = math.radians(-50 + 160 * k / (Nfa - 1))
        fz, fy = FA + 0.248 * math.sin(a), WHEEL_R + 0.248 * math.cos(a)
        nz, ny = math.sin(a), math.cos(a)
        hw = 0.088 if -0.35 < a < 1.25 else 0.074
        row = []
        for i in range(9 if hi else 5):
            u = -1.0 + 2.0 * i / ((9 if hi else 5) - 1)
            drop = 0.036 * (abs(u) ** 2.4)
            row.append((hw * u, fy - ny * drop, fz - nz * drop))
        fr.append(row)
    parts.append(thick_shell(fr, 0.008, "front_fender", BODY, uv_rect=UV_GREEN, inward_bias=0.9))
    parts.append(tube([(0, WHEEL_R + 0.251 * math.cos(math.radians(a)), FA + 0.251 * math.sin(math.radians(a)))
                       for a in (-20, 0, 20, 40, 60, 80)], 0.005, "fender_crest_trim", CHROME, seg=6))
    parts.append(box((0, 0.180, FA - 0.242), (0.145, 0.095, 0.008), "front_mudflap", PARTS, bevel=0.002, seg=1, rot_x=0.16, uv_rect=UV_FLOOR))

    # Leading-Link Fork, Steering Column + Rubber Dust Gaiter Boot + Hydraulic Red Coil Shock + Brake Cable
    parts.append(tube([(0, 0.49, 0.975), (0, 0.78, 0.930), (0, 1.07, 0.885)], 0.018, "column", PARTS, seg=12 if hi else 8, uv_rect=UV_ABS))
    parts.append(cyl_axis((0, 0.495, 0.975), 0.032, 0.065, "y", "steering_boot", PARTS, seg=12 if hi else 8, uv_rect=UV_FLOOR))
    for sx in (-1, 1):
        parts.append(tube([(sx * 0.072, WHEEL_R, FA), (sx * 0.072, 0.27, 0.93), (sx * 0.052, 0.50, 0.975)],
                          0.017, f"fork_{sx}", ALU, seg=10 if hi else 7))
    parts.append(tube([(0.082, 0.24, 0.99), (0.072, 0.47, 0.96)], 0.010, "front_shock_rod", CHROME, seg=8))
    if hi:
        coil = []
        bot, top = Vector((0.082, 0.26, 0.988)), Vector((0.072, 0.45, 0.962))
        d = top - bot
        u_ax = d.normalized().cross(Vector((1, 0, 0))).normalized()
        v_ax = Vector((1, 0, 0))
        for i in range(49):
            f = i / 48.0
            ang = 2 * math.pi * 6 * f
            coil.append(tuple(bot + d * f + (u_ax * math.cos(ang) + v_ax * math.sin(ang)) * 0.018))
        parts.append(tube(coil, 0.0042, "front_shock_spring", SPRING, seg=5))
        parts.append(tube([(-0.18, 1.05, 0.90), (-0.06, 0.72, 0.94), (-0.072, 0.26, 0.99)], 0.0038, "front_brake_cable", PARTS, seg=5, uv_rect=UV_ABS))
    else:
        parts.append(tube([(0.082, 0.28, 0.987), (0.072, 0.44, 0.963)], 0.019, "front_shock_spring", SPRING, seg=7))

    # Clean Low Wrap-Around Front Steel Guard Bumper (no high spider prongs across nose plate)
    bump = []
    for i in range(19 if hi else 11):
        u = -1.0 + 2.0 * i / ((19 if hi else 11) - 1)
        bx = 0.495 * math.sin(u * math.pi * 0.49)
        bz = 1.355 - 0.505 * (u ** 2.1 if u >= 0 else abs(u) ** 2.1)
        bump.append((bx, 0.295, bz))
    parts.append(tube(bump, 0.016, "front_bumper", PARTS, seg=10 if hi else 7, uv_rect=UV_ABS))
    for sx in (-1, 1):
        parts.append(tube([(sx * 0.20, 0.295, 1.28), (sx * 0.22, 0.295, 1.05)], 0.010, f"fbumper_stay_{sx}", PARTS, seg=6, uv_rect=UV_ABS))
        parts.append(tube([(sx * 0.485, 0.295, 0.85), (sx * 0.495, 0.295, 0.76)], 0.011, f"fbumper_side_{sx}", PARTS, seg=6, uv_rect=UV_ABS))
        parts.append(box((sx * 0.27, 0.295, 1.235), (0.036, 0.042, 0.042), f"fbumper_pad_{sx}", PARTS, bevel=0.005, seg=1, uv_rect=UV_FLOOR))
    parts.append(decal_patch([[(-0.11, 0.285, 1.372), (0.11, 0.285, 1.372)],
                              [(-0.11, 0.305, 1.372), (0.11, 0.305, 1.372)]], "front_bumper_refl", BODY, UV_REFLECT))

    # Contoured Flush Bajaj RE Fascia Mask (wrapping smoothly onto curved cheeks)
    mask_grid = []
    Nm_u = 19 if hi else 9
    for j in range(5 if hi else 3):
        fv = j / ((5 if hi else 3) - 1)
        row = []
        for i in range(Nm_u):
            fu = i / (Nm_u - 1)
            u = -0.82 + 1.64 * fu
            taper = math.sqrt(max(0.08, 1.0 - (abs(u) / 0.86) ** 4))
            my = 0.835 + (fv - 0.5) * 0.118 * taper
            mx, _, mz = cowl_surface(u, my)
            row.append((mx, my, mz + 0.005))
        mask_grid.append(row)
    parts.append(thick_shell(mask_grid, 0.008, "front_grille_mask", PARTS, angle=44, inward_bias=0.60, uv_rect=UV_ABS))

    # Centered Chrome Grille Bars + Bajaj Hexagon Emblem (cleanly clear between headlamp chrome bezels)
    _, _, gr_z = cowl_surface(0.0, 0.835)
    for gy, gw in ((0.812, 0.118), (0.835, 0.128), (0.858, 0.118)):
        parts.append(box((0, gy, gr_z + 0.011), (gw, 0.007, 0.008), f"grille_rib_{gy}", CHROME if gy == 0.835 else PARTS, bevel=0.002, seg=1, uv_rect=UV_ABS))
    parts.append(cyl_axis((0, 0.835, gr_z + 0.015), 0.018, 0.010, "z", "front_badge_ring", CHROME, seg=10))
    parts.append(cyl_axis((0, 0.835, gr_z + 0.018), 0.013, 0.006, "z", "front_badge_core", PARTS, seg=6, uv_rect=UV_ABS))

    # Multi-layer Twin Round Headlamps (Continuous unbroken chrome bezel + recessed emitter + GLASS domed cover)
    hl_y = 0.835
    Nhl = 28 if hi else 14
    head_parts = []

    def clamp_front(obj, clearance=0.002):
        for v in obj.data.vertices:
            gx, gy, gz = v.co.x, v.co.z, -v.co.y
            _, _, cz = cowl_surface(max(-1.0, min(1.0, gx / 0.50)), max(0.37, min(1.11, gy)))
            if gz < cz + clearance:
                v.co.y = -(cz + clearance)

    for sx in (-1, 1):
        hx = sx * 0.172
        _, _, hz_surf = cowl_surface(hx / 0.495, hl_y)
        hz = hz_surf + 0.027
        rot_y = -sx * 0.12
        c_r, s_r = math.cos(rot_y), math.sin(rot_y)
        def hpt(lx, ly, lz, hx0=hx, hz0=hz, cr=c_r, sr=s_r):
            return (hx0 + lx * cr + lz * sr, hl_y + ly, hz0 - lx * sr + lz * cr)

        pod_rings = [[hpt(0.067 * math.cos(2 * math.pi * k / Nhl), 0.067 * math.sin(2 * math.pi * k / Nhl), zf) for k in range(Nhl)]
                     for zf in (-0.006, 0.011)]
        pod_obj = loft_rings(pod_rings, f"hl_pod_{sx}", PARTS, closed_u=True, cap_ends=True, angle=45, uv_rect=UV_ABS)
        clamp_front(pod_obj, 0.000)
        parts.append(pod_obj)

        hl_bezel = []
        for k in range(Nhl):
            a = 2 * math.pi * k / Nhl
            ca, sa = math.cos(a), math.sin(a)
            hl_bezel.append([
                hpt(0.063 * ca, 0.063 * sa, 0.009),
                hpt(0.065 * ca, 0.065 * sa, 0.020),
                hpt(0.057 * ca, 0.057 * sa, 0.023),
                hpt(0.053 * ca, 0.053 * sa, 0.014),
            ])
        bez_obj = loft_rings(hl_bezel, f"hl_bezel_{sx}", CHROME, closed_u=True, cap_ends=False, angle=45)
        clamp_front(bez_obj, 0.011)
        parts.append(bez_obj)

        # Concave recessed parabolic emitter (head_Auto) behind clear domed outer lens (GLASS)
        hl_emitter = [[hpt(rf * math.cos(2 * math.pi * k / Nhl), rf * math.sin(2 * math.pi * k / Nhl), zf) for k in range(Nhl)]
                      for rf, zf in ((0.010, 0.002), (0.032, 0.005), (0.053, 0.011))]
        head_parts.append(loft_rings(hl_emitter, f"head_lens_{sx}", HEAD, closed_u=True, cap_ends=True, angle=50))
        parts.append(cyl_axis(hpt(0.0, 0.0, 0.011), 0.010, 0.008, "z", f"hl_bulb_cap_{sx}", CHROME, seg=12 if hi else 8))

        hl_cover = [[hpt(rf * math.cos(2 * math.pi * k / Nhl), rf * math.sin(2 * math.pi * k / Nhl), zf) for k in range(Nhl)]
                    for rf, zf in ((0.056, 0.014), (0.038, 0.019), (0.016, 0.021), (0.002, 0.022))]
        parts.append(loft_rings(hl_cover, f"hl_outer_glass_{sx}", GLASS, closed_u=True, cap_ends=False, angle=50))
    head_mesh = join_objs(head_parts, "head_Auto")

    # Sculpted Wrap-Around Corner Amber Turn Indicators on Fascia Outer Cheeks
    for sx in (-1, 1):
        ix, iy = sx * 0.325, 0.835
        _, _, iz = cowl_surface(ix / 0.495, iy)
        yaw = -sx * 0.48
        ib = box((ix, iy, iz + 0.012), (0.068, 0.056, 0.016), f"find_base_{sx}", PARTS, bevel=0.006, seg=2 if hi else 1, rot_y=yaw, uv_rect=UV_ABS)
        clamp_front(ib, 0.000)
        parts.append(ib)
        il = box((ix + sx * 0.006, iy, iz + 0.018), (0.058, 0.044, 0.012), f"find_lens_{sx}", IND, bevel=0.005, seg=2 if hi else 1, rot_y=yaw)
        clamp_front(il, 0.002)
        parts.append(il)

    return parts, head_mesh


def build_floor_and_chassis(hi):
    parts = []
    fl_pts = []
    zs_fl = [(-0.38, 0.57), (-0.10, 0.57), (0.30, 0.56), (0.65, 0.51), (0.90, 0.42), (0.98, 0.37)]
    for z, hw in zs_fl:
        fl_pts.append([(-hw, 0.315, z), (hw, 0.315, z)])
    parts.append(thick_shell(fl_pts, 0.038, "floorpan", PARTS, inward_bias=0.7, uv_rect=UV_ABS))
    parts.append(box((0, 0.365, 0.30), (0.14, 0.085, 1.24), "chassis_spine", PARTS, bevel=0.012, seg=2 if hi else 1, uv_rect=UV_ABS))

    # Molded rubber ribbed floor mats mapped cleanly onto UV_FLOOR diamond-grip/rib pattern
    parts.append(box((0, 0.342, -0.10), (1.06, 0.014, 0.54), "mat_rear", PARTS, bevel=0.004, seg=1, uv_rect=UV_FLOOR))
    n_ribs = 7 if hi else 4
    for k in range(n_ribs):
        rz = -0.32 + k * (0.44 / (n_ribs - 1))
        parts.append(box((0, 0.351, rz), (0.98, 0.007, 0.016), f"mat_rib_{k}", PARTS, uv_rect=UV_FLOOR))
    for sx in (-1, 1):
        parts.append(box((sx * 0.25, 0.342, 0.62), (0.34, 0.014, 0.56), f"mat_drv_{sx}", PARTS, bevel=0.004, seg=1, uv_rect=UV_FLOOR))
        for k in range(5 if hi else 3):
            rz = 0.40 + k * (0.44 / ((5 if hi else 3) - 1))
            parts.append(box((sx * 0.25, 0.351, rz), (0.30, 0.007, 0.015), f"mat_drv_rib_{sx}_{k}", PARTS, uv_rect=UV_FLOOR))

    # Rear brake foot pedal
    parts.append(tube([(-0.14, 0.34, 0.85), (-0.17, 0.39, 0.79)], 0.007, "brake_pedal_arm", PARTS, seg=6, uv_rect=UV_ABS))
    parts.append(box((-0.17, 0.395, 0.78), (0.048, 0.014, 0.036), "brake_pedal_pad", PARTS, bevel=0.003, seg=1, rot_x=0.3, uv_rect=UV_FLOOR))

    # Side rocker sills curved smoothly from front apron into entry arch + anti-scuff lower trim
    for sx in (-1, 1):
        sill_rings = []
        sill_zs = [
            (0.790, 0.505, 0.408),
            (0.680, 0.532, 0.410),
            (0.520, 0.578, 0.412),
            (0.320, 0.614, 0.415),
            (0.000, 0.632, 0.415),
            (-0.365, 0.640, 0.418),
        ]
        for z, x_out, y_top in sill_zs:
            sill_rings.append([
                (sx * (x_out - 0.062), 0.285, z),
                (sx * x_out, 0.285, z),
                (sx * (x_out + 0.008), (0.285 + y_top) * 0.5, z),
                (sx * x_out, y_top, z),
                (sx * (x_out - 0.052), y_top, z),
            ][::(-1 if sx < 0 else 1)])
        parts.append(thick_shell(sill_rings, 0.016, f"sill_{sx}", BODY, uv_rect=UV_GREEN, inward_bias=0.75))
        parts.append(box((sx * 0.602, 0.425, -0.04), (0.044, 0.008, 0.58), f"step_scuff_{sx}", PARTS, bevel=0.003, seg=1, uv_rect=UV_FLOOR))

    # Exposed Cast Aluminum Engine Block, Ribbed Fins, Air Filter Box, CNG Tank, Swingarms & Exhaust
    parts.append(box((0, 0.26, -0.95), (0.52, 0.16, 0.42), "engine_block", ALU, bevel=0.018, seg=2 if hi else 1))
    if hi:
        for fk in range(6):
            parts.append(box((0.06, 0.24, -1.04 + fk * 0.028), (0.24, 0.13, 0.007), f"engine_fin_{fk}", ALU))
        parts.append(cyl_axis((0.20, 0.34, -0.84), 0.052, 0.15, "x", "engine_airbox", PARTS, seg=12, uv_rect=UV_ABS))
    parts.append(cyl_axis((0, 0.45, -0.58), 0.110, 0.86, "x", "cng_tank_hidden", PARTS, seg=12 if hi else 8, uv_rect=UV_ABS))
    parts.append(tube([(-0.20, 0.42, 0.44), (-0.21, 0.62, 0.50)], 0.007, "handbrake_arm", PARTS, seg=6, uv_rect=UV_ABS))
    parts.append(cyl_axis((-0.21, 0.635, 0.505), 0.012, 0.055, "z", "handbrake_grip", PARTS, seg=8, uv_rect=UV_FLOOR))

    for sx in (-1, 1):
        parts.append(tube([(sx * 0.24, 0.24, -0.76), (sx * 0.46, 0.22, -0.95)], 0.020, f"swingarm_{sx}", PARTS, seg=8, uv_rect=UV_ABS))
        parts.append(tube([(sx * 0.44, 0.24, -0.93), (sx * 0.43, 0.52, -0.84)], 0.013, f"rear_shock_{sx}", ALU, seg=8))
        if hi:
            bot, top = Vector((sx * 0.44, 0.28, -0.92)), Vector((sx * 0.43, 0.49, -0.85))
            d = top - bot
            u_ax = d.normalized().cross(Vector((1, 0, 0))).normalized()
            v_ax = Vector((1, 0, 0))
            coil = [tuple(bot + d * (i / 48.0) + (u_ax * math.cos(2 * math.pi * 6 * i / 48.0) + v_ax * math.sin(2 * math.pi * 6 * i / 48.0)) * 0.023)
                    for i in range(49)]
            parts.append(tube(coil, 0.005, f"rear_spring_{sx}", SPRING, seg=5))
        else:
            parts.append(tube([(sx * 0.44, 0.29, -0.917), (sx * 0.43, 0.48, -0.853)], 0.023, f"rear_spring_{sx}", SPRING, seg=7))

    parts.append(cyl_axis((-0.26, 0.225, -1.06), 0.050, 0.34, "z", "muffler", PARTS, seg=12 if hi else 8, uv_rect=UV_ABS))
    parts.append(tube([(-0.26, 0.225, -1.21), (-0.28, 0.222, -1.315)], 0.017, "exhaust_tip", CHROME, seg=10 if hi else 7))

    return parts


def build_rear_body(hi):
    parts = []
    Nz = 22 if hi else 12
    Ny = 11 if hi else 6

    def side_x(z, y):
        t_rear = max(0.0, (-1.04 - z) / 0.20)
        w = 0.644 - 0.068 * (t_rear ** 2.0)
        t_tumble = max(0.0, (y - 0.68) / 0.205)
        swage = 0.0055 * math.exp(-((y - 0.66) / 0.022) ** 2) * max(0.0, min(1.0, (-0.42 - z) / 0.12))
        arch_flare = 0.014 * max(0.0, 1.0 - (abs(z - RA) / 0.29) ** 2) * max(0.0, 1.0 - max(0.0, (y - 0.52) / 0.08))
        return w - 0.064 * (t_tumble ** 1.25) + swage + arch_flare

    def entry_z_front(y):
        return -0.360

    def arch_ybot(z):
        dz = abs(z - RA)
        if dz < 0.264:
            return max(0.285, WHEEL_R + math.sqrt(max(0.0, 0.268 * 0.268 - dz * dz)))
        return 0.285

    for sx in (-1, 1):
        side_grid = []
        for j in range(Ny):
            f_y = j / (Ny - 1)
            row = []
            for i in range(Nz):
                z = -0.36 - 0.876 * (i / (Nz - 1))
                yb = arch_ybot(z)
                y = yb + (0.885 - yb) * f_y
                z_eff = entry_z_front(y) if i == 0 else z
                row.append((sx * side_x(z_eff, y), y, z_eff))
            if sx < 0:
                row = row[::-1]
            side_grid.append(row)
        parts.append(thick_shell(side_grid, 0.014, f"rear_side_{sx}", BODY, uv_rect=UV_GREEN, inward_bias=0.85))

        arch_pts = []
        Narch = 21 if hi else 11
        for k in range(Narch):
            ang = math.radians(-10 + 200 * k / (Narch - 1))
            az = RA + 0.268 * math.cos(ang)
            ay = WHEEL_R + 0.268 * math.sin(ang)
            if ay >= 0.285:
                arch_pts.append((sx * 0.654, ay, az))
        parts.append(tube(arch_pts, 0.014, f"rear_arch_lip_{sx}", BODY, seg=8 if hi else 6, uv_rect=UV_GREEN))
        # Tighter dark wheelhouse liner
        wh_rings = []
        for k in range(13 if hi else 9):
            ang = math.radians(-15 + 210 * k / ((13 if hi else 9) - 1))
            az = RA + 0.264 * math.cos(ang)
            ay = max(0.285, WHEEL_R + 0.264 * math.sin(ang))
            wh_rings.append([(sx * 0.42, ay, az), (sx * 0.642, ay, az)])
        parts.append(loft_rings(wh_rings, f"wheelhouse_{sx}", PARTS, closed_u=False, flip=(sx < 0), uv_rect=UV_ABS))
        parts.append(box((sx * 0.425, 0.41, RA), (0.016, 0.28, 0.56), f"wheelhouse_wall_{sx}", PARTS, uv_rect=UV_ABS))

        door_trim = [(sx * (side_x(-0.360, 0.42 + 0.46 * k / 10) - 0.004), 0.42 + 0.46 * k / 10, -0.360) for k in range(11)]
        parts.append(tube(door_trim, 0.0085, f"door_edge_trim_{sx}", PARTS, seg=7, uv_rect=UV_ABS))
        post = [[(sx * 0.54, 0.42 + 0.462 * j / 4, -0.360), (sx * side_x(-0.360, 0.42 + 0.462 * j / 4), 0.42 + 0.462 * j / 4, -0.360)]
                for j in range(5)]
        if sx < 0:
            post = [r[::-1] for r in post]
        parts.append(thick_shell(post, 0.014, f"rear_post_{sx}", BODY, uv_rect=UV_GREEN, inward_bias=0.8))

        liv_grid = []
        for j in range(5):
            ly = 0.68 + 0.135 * (j / 4)
            row = []
            for i in range(6):
                t = i / 5
                lz = (-0.42 - 0.68 * t) if sx > 0 else (-1.10 + 0.68 * t)
                row.append((sx * (side_x(lz, ly) + 0.008), ly, lz))
            liv_grid.append(row)
        parts.append(decal_patch(liv_grid, f"side_livery_{sx}", BODY, UV_LIVERY))

    # Compound-Curved Tapered Rear Transom + Rolled Lower Engine Valance
    def rear_surf(u, ry):
        t_tumble = max(0.0, (ry - 0.68) / 0.205)
        valance = max(0.0, (0.43 - ry) / 0.130) * 0.048
        half_w = 0.576 - 0.064 * (t_tumble ** 1.25)
        rx = half_w * u
        corner = max(0.0, (abs(u) - 0.64) / 0.36)
        hatch_crown = -0.014 * max(0.0, 1.0 - (u / 0.62) ** 2) * max(0.0, math.sin(max(0.0, min(1.0, (ry - 0.43) / 0.43)) * math.pi))
        rz = -1.304 + 0.068 * (corner ** 1.85) + 0.036 * (t_tumble ** 1.25) + hatch_crown + valance
        return (rx, ry, rz)

    Nx_r = 26 if hi else 14
    Ny_r = 12 if hi else 7
    rear_grid = [[rear_surf(-1.0 + 2.0 * i / (Nx_r - 1), 0.300 + (0.885 - 0.300) * (j / (Ny_r - 1)))
                  for i in range(Nx_r)] for j in range(Ny_r)]
    parts.append(thick_shell(rear_grid, 0.014, "rear_transom", BODY, uv_rect=UV_GREEN, inward_bias=0.85))

    def rpt(x, y, extra_z=0.0):
        t_tumble = max(0.0, (y - 0.68) / 0.205)
        half_w = 0.576 - 0.064 * (t_tumble ** 1.25)
        u = max(-1.0, min(1.0, x / max(0.1, half_w)))
        rx, ry, rz = rear_surf(u, y)
        return (x, ry, rz - extra_z)

    # Rear Engine Louver Door Decal Panel + Pressed Louvers + Chrome Hinges & T-Latch (strictly proud of transom)
    lv_grid = [[rpt(0.32 - 0.64 * (i / 4), 0.530 + 0.265 * (j / 2), 0.013) for i in range(5)] for j in range(3)]
    parts.append(decal_patch(lv_grid, "rear_louver_panel", BODY, UV_LOUVERS))
    parts.append(box(rpt(0, 0.512, 0.016), (0.068, 0.018, 0.018), "rear_latch", CHROME, bevel=0.004, seg=1))
    parts.append(cyl_axis(rpt(0, 0.490, 0.014), 0.012, 0.012, "z", "rear_lock_cyl", PARTS, seg=8, uv_rect=UV_ABS))
    for hx in (-0.300, 0.300):
        for hy in (0.585, 0.740):
            parts.append(box(rpt(hx, hy, 0.014), (0.018, 0.032, 0.012), f"rear_hinge_{hx}_{hy}", CHROME, bevel=0.003, seg=1))
    for sx in (-1, 1):
        for k in range(6):
            ly = 0.562 + k * 0.030
            parts.append(box(rpt(sx * 0.15, ly, 0.014), (0.200, 0.010, 0.008), f"louver_{sx}_{k}", BODY, bevel=0.002, seg=1, uv_rect=UV_GREEN, rot_x=0.38))

    # Registration is applied per vehicle in plates.js.
    rp_bot_z = rear_surf(0.0, 0.365)[2] - 0.014
    rp_top_z = rear_surf(0.0, 0.465)[2] - 0.014
    rp_tilt = math.atan2(rp_bot_z - rp_top_z, 0.100)
    parts.append(box((0, 0.415, (rp_bot_z + rp_top_z) * 0.5 + 0.004), (0.214, 0.110, 0.012), "rplate_mount", PARTS, bevel=0.004, seg=2 if hi else 1, rot_x=-rp_tilt, uv_rect=UV_ABS))
    parts.append(box(rpt(0, 0.478, 0.016), (0.076, 0.018, 0.024), "rplate_lamp", PARTS, bevel=0.004, seg=1, uv_rect=UV_ABS))

    # Reflective Safety Chevron Strips mounted strictly proud of rolled transom corners
    for sx in (-1, 1):
        xs = sorted([sx * 0.25, sx * 0.40])
        parts.append(decal_patch([[rpt(xs[1], 0.376, 0.015), rpt(xs[0], 0.376, 0.015)],
                                  [rpt(xs[1], 0.408, 0.015), rpt(xs[0], 0.408, 0.015)]], f"rear_refl_{sx}", BODY, UV_REFLECT))

    # Rear Tubular Bumper + End-Caps & Mudflaps
    rbump = []
    for i in range(17 if hi else 9):
        u = -1.0 + 2.0 * i / ((17 if hi else 9) - 1)
        bx = 0.565 * u
        corner = max(0.0, (abs(u) - 0.72) / 0.28)
        bz = -1.340 + 0.095 * (corner ** 1.8)
        rbump.append((bx, 0.305, bz))
    parts.append(tube(rbump, 0.0155, "rear_bumper", PARTS, seg=10 if hi else 7, uv_rect=UV_ABS))
    for sx in (-1, 1):
        parts.append(tube([(sx * 0.38, 0.305, -1.335), (sx * 0.38, 0.305, -1.25)], 0.010, f"rbumper_stay_{sx}", PARTS, seg=6, uv_rect=UV_ABS))
        parts.append(cyl_axis((sx * 0.562, 0.305, -1.248), 0.019, 0.038, "z", f"rbumper_cap_{sx}", PARTS, seg=8, uv_rect=UV_FLOOR))
        parts.append(box((sx * TRACK_HALF, 0.215, -1.235), (0.145, 0.112, 0.009), f"rear_mudflap_{sx}", PARTS, bevel=0.002, seg=1, rot_x=-0.12, uv_rect=UV_FLOOR))

    # Molded Wrap-Around Bajaj RE Corner Tail Lamp Clusters
    tail_parts = []
    for sx in (-1, 1):
        cx = sx * 0.455
        yaw = sx * 0.26
        parts.append(box((cx, 0.610, -1.272), (0.092, 0.192, 0.038), f"tail_housing_{sx}", PARTS, bevel=0.009, seg=2 if hi else 1, rot_y=yaw, uv_rect=UV_ABS))
        parts.append(box((cx, 0.670, -1.284), (0.074, 0.050, 0.024), f"rind_lens_{sx}", IND, bevel=0.006, seg=2 if hi else 1, rot_y=yaw))
        tail_parts.append(box((cx, 0.605, -1.284), (0.074, 0.066, 0.024), f"tail_lens_{sx}", TAIL, bevel=0.006, seg=2 if hi else 1, rot_y=yaw))
        parts.append(box((cx, 0.544, -1.284), (0.074, 0.040, 0.024), f"rev_lens_{sx}", REV, bevel=0.005, seg=2 if hi else 1, rot_y=yaw))
        for dy_r in (0.638, 0.573):
            parts.append(box((cx, dy_r, -1.287), (0.080, 0.007, 0.022), f"tail_div_{sx}_{dy_r}", PARTS, rot_y=yaw, uv_rect=UV_ABS))
    tail_mesh = join_objs(tail_parts, "tail_Auto")

    return parts, tail_mesh


def build_interior_and_controls(hi):
    parts = []
    # Louvered Green Sheet-Metal Driver Pedestal + Black Access Lid + Contoured Tufted Seat Cushion
    parts.append(box((0, 0.520, 0.425), (0.35, 0.31, 0.30), "dseat_pedestal", BODY, bevel=0.014, seg=2 if hi else 1, uv_rect=UV_GREEN))
    parts.append(box((0, 0.505, 0.272), (0.26, 0.21, 0.012), "dseat_lid", PARTS, bevel=0.004, seg=1, uv_rect=UV_ABS))
    parts.append(box((0, 0.675, 0.445), (0.41, 0.072, 0.34), "dseat_cushion", PARTS, bevel=0.024, seg=3 if hi else 2, uv_rect=UV_SEAT))
    # Stitched cream piping around driver cushion bottom
    parts.append(tube([(-0.20, 0.648, 0.28), (-0.20, 0.648, 0.61), (0.20, 0.648, 0.61), (0.20, 0.648, 0.28), (-0.20, 0.648, 0.28)],
                      0.005, "dseat_piping", PARTS, seg=6, uv_rect=UV_PIPING))

    # Contoured driver bucket backrest (rounded shoulders + lumbar curve) + smooth bent safety partition
    back_grid = []
    Nb_u, Nb_v = (9, 6) if hi else (7, 4)
    for j in range(Nb_v):
        tv = j / (Nb_v - 1)
        by = 0.725 + 0.255 * tv
        row = []
        for i in range(Nb_u):
            tu = -1.0 + 2.0 * i / (Nb_u - 1)
            sh = math.cos(tu * math.pi * 0.5) * 0.018 * (tv ** 1.5)
            taper_w = 0.205 * (1.0 - 0.14 * (tv ** 2))
            row.append((taper_w * tu, by + sh, 0.278 - 0.028 * tv + 0.028 * (tu * tu)))
        back_grid.append(row)
    parts.append(thick_shell(back_grid, 0.044, "dseat_backrest", PARTS, angle=50, inward_bias=0.5, uv_rect=UV_SEAT))
    parts.append(tube([(-0.14, 0.52, 0.28), (-0.14, 0.80, 0.25), (-0.12, 0.90, 0.235), (0.12, 0.90, 0.235), (0.14, 0.80, 0.25), (0.14, 0.52, 0.28)],
                      0.012, "dseat_frame", PARTS, seg=8, uv_rect=UV_ABS))
    parts.append(tube([(-0.16, 0.95, 0.245), (-0.16, 1.005, 0.235), (0.16, 1.005, 0.235), (0.16, 0.95, 0.245)],
                      0.009, "dseat_grab_bar", CHROME, seg=7))

    # Rear 3-passenger contoured bench cushion + pleated bolster + piping + reclined backrest + parcel bay spare
    parts.append(box((0, 0.52, -0.56), (1.06, 0.35, 0.34), "rbench_base", PARTS, bevel=0.012, seg=2 if hi else 1, uv_rect=UV_ABS))
    parts.append(box((0, 0.682, -0.54), (1.10, 0.078, 0.36), "rbench_cushion", PARTS, bevel=0.026, seg=3 if hi else 2, uv_rect=UV_SEAT))
    parts.append(tube([(-0.54, 0.652, -0.365), (0.54, 0.652, -0.365)], 0.006, "rbench_piping", PARTS, seg=6, uv_rect=UV_PIPING))
    if hi:
        for sx in (-0.36, 0.0, 0.36):
            parts.append(box((sx, 0.718, -0.53), (0.31, 0.014, 0.31), f"rbench_pad_{sx}", PARTS, bevel=0.006, seg=2, uv_rect=UV_SEAT))
    parts.append(box((0, 0.945, -0.735), (1.10, 0.43, 0.085), "rbench_backrest", PARTS, bevel=0.028, seg=3 if hi else 2, rot_x=-0.16, uv_rect=UV_SEAT))
    parts.append(box((0, 0.69, -1.02), (1.08, 0.03, 0.46), "rear_parcel_shelf", PARTS, bevel=0.006, seg=1, uv_rect=UV_ABS))
    sp_wheel = build_wheel_meshes((0.0, 0.0, 0.0), hi=False, name="interior_spare")
    sp_xform = Matrix.Translation(B((-0.26, 0.77, -1.04))) @ Matrix.Rotation(math.radians(90), 4, "Y")
    for wo in sp_wheel:
        wo.data.transform(sp_xform)
        parts.append(wo)

    # Smooth Curved Side Passenger Guard Rails, Grab Loops & Driver Entry Safety Gate
    for sx in (-1, 1):
        rail_path = [
            (sx * 0.460, 0.862, 0.915),
            (sx * 0.550, 0.855, 0.770),
            (sx * 0.614, 0.848, 0.460),
            (sx * 0.614, 0.848, 0.000),
            (sx * 0.582, 0.848, -0.355),
        ]
        parts.append(tube(rail_path, 0.013, f"side_rail_{sx}", PARTS, seg=10 if hi else 7, uv_rect=UV_ABS))
        parts.append(tube([(sx * 0.59, 1.24, -0.37), (sx * 0.55, 1.15, -0.37), (sx * 0.59, 1.06, -0.37)],
                          0.009, f"grab_loop_{sx}", PARTS, seg=7, uv_rect=UV_ABS))
    gate_path = [
        (-0.612, 0.420, 0.365),
        (-0.612, 0.675, 0.365),
        (-0.612, 0.718, 0.335),
        (-0.615, 0.720, 0.000),
        (-0.618, 0.718, -0.325),
        (-0.618, 0.675, -0.355),
        (-0.618, 0.420, -0.355),
    ]
    parts.append(tube(gate_path, 0.011, "driver_safety_gate", PARTS, seg=8 if hi else 6, uv_rect=UV_ABS))
    parts.append(tube([(-0.615, 0.720, 0.02), (-0.615, 0.848, 0.02)], 0.010, "driver_gate_strut", PARTS, seg=6, uv_rect=UV_ABS))

    # Molded Pebble-Grain ABS Dashboard Pod + Speedometer + CNG Gauge + Digital Fare Meter + Key Switch
    parts.append(box((0, 1.018, 1.012), (0.34, 0.110, 0.085), "dash_pod", PARTS, bevel=0.014, seg=2 if hi else 1, rot_x=0.42, uv_rect=UV_ABS))
    parts.append(decal_patch([[(0.155, 0.992, 0.946), (-0.095, 0.992, 0.946)],
                              [(0.155, 1.066, 0.980), (-0.095, 1.066, 0.980)]], "dash_gauges", BODY, UV_SPEEDO))
    parts.append(cyl_axis((-0.115, 1.005, 0.955), 0.012, 0.018, "z", "ignition_key_boss", CHROME, seg=10))
    parts.append(box((0.232, 1.032, 1.005), (0.110, 0.076, 0.042), "fare_meter_box", PARTS, bevel=0.006, seg=2 if hi else 1, rot_y=-0.22, uv_rect=UV_ABS))
    c_fm, s_fm = math.cos(-0.22), math.sin(-0.22)
    fm_p = lambda lx, ly, lz=-0.024: (0.232 + lx * c_fm + lz * s_fm, 1.032 + ly, 1.005 - lx * s_fm + lz * c_fm)
    parts.append(decal_patch([[fm_p(0.048, -0.028), fm_p(-0.048, -0.028)],
                              [fm_p(0.048, 0.028), fm_p(-0.048, 0.028)]], "fare_meter_face", BODY, UV_METER))

    # Twin Side Rear-View Mirrors mounted cleanly on green metal windshield A-pillars + Interior Mirror
    for sx in (-1, 1):
        stalk = [(sx * 0.415, 1.165, 0.960), (sx * 0.485, 1.255, 0.955), (sx * 0.530, 1.320, 0.945)]
        parts.append(tube(stalk, 0.007, f"mstem_{sx}", PARTS, seg=8, uv_rect=UV_ABS))
        yaw = sx * 0.24
        parts.append(box((sx * 0.550, 1.335, 0.935), (0.115, 0.078, 0.028), f"mirror_case_{sx}", PARTS, bevel=0.008, seg=2 if hi else 1, rot_y=yaw, uv_rect=UV_ABS))
        parts.append(box((sx * 0.547, 1.335, 0.922), (0.102, 0.064, 0.006), f"mirror_glass_{sx}", MIRROR, bevel=0.002, seg=1, rot_y=yaw))
    parts.append(tube([(0.0, 1.560, 0.880), (0.0, 1.515, 0.870)], 0.006, "int_mirror_stalk", PARTS, seg=6, uv_rect=UV_ABS))
    parts.append(box((0.0, 1.505, 0.872), (0.155, 0.048, 0.018), "int_mirror_case", PARTS, bevel=0.005, seg=1, rot_x=0.14, uv_rect=UV_ABS))
    parts.append(box((0.0, 1.505, 0.862), (0.142, 0.038, 0.005), "int_mirror_glass", MIRROR, bevel=0.001, seg=1, rot_x=0.14))

    # Moving Handlebar Assembly (centered on (0, CTRL_Y=1.10, CTRL_Z=0.88), grips at x = ±0.36)
    hbar = []
    hbar.append(cyl_axis((0, CTRL_Y - 0.015, CTRL_Z), 0.022, 0.055, "y", "hb_stem", PARTS, seg=12 if hi else 8, uv_rect=UV_ABS))
    hbar.append(box((0, CTRL_Y + 0.008, CTRL_Z + 0.008), (0.095, 0.036, 0.048), "hb_clamp", PARTS, bevel=0.006, seg=2 if hi else 1, uv_rect=UV_ABS))
    bar_path = [
        (-0.415, CTRL_Y, CTRL_Z - 0.008),
        (-0.300, CTRL_Y, CTRL_Z + 0.010),
        (-0.180, CTRL_Y - 0.010, CTRL_Z + 0.028),
        (-0.055, CTRL_Y + 0.005, CTRL_Z + 0.008),
        (0.055, CTRL_Y + 0.005, CTRL_Z + 0.008),
        (0.180, CTRL_Y - 0.010, CTRL_Z + 0.028),
        (0.300, CTRL_Y, CTRL_Z + 0.010),
        (0.415, CTRL_Y, CTRL_Z - 0.008),
    ]
    hbar.append(tube(bar_path, 0.0115, "hb_tube", CHROME, seg=12 if hi else 8))
    for sx in (-1, 1):
        hbar.append(cyl_axis((sx * GRIP_SPAN, CTRL_Y, CTRL_Z), 0.018, 0.115, "x", f"hb_grip_{sx}", PARTS, seg=14 if hi else 10, uv_rect=UV_FLOOR))
        hbar.append(cyl_axis((sx * 0.422, CTRL_Y, CTRL_Z - 0.003), 0.019, 0.014, "x", f"hb_end_{sx}", PARTS, seg=12 if hi else 8, uv_rect=UV_ABS))
        hbar.append(box((sx * 0.285, CTRL_Y + 0.002, CTRL_Z + 0.012), (0.038, 0.044, 0.048), f"hb_switch_{sx}", PARTS, bevel=0.006, seg=2 if hi else 1, uv_rect=UV_ABS))
        hbar.append(tube([(sx * 0.285, CTRL_Y - 0.005, CTRL_Z + 0.038),
                          (sx * 0.320, CTRL_Y - 0.006, CTRL_Z + 0.058),
                          (sx * 0.395, CTRL_Y - 0.008, CTRL_Z + 0.048),
                          (sx * 0.410, CTRL_Y - 0.010, CTRL_Z + 0.038)],
                         0.0055, f"hb_lever_{sx}", ALU, seg=6))
    handle_mesh = join_objs(hbar, "handle_Auto")

    return parts, handle_mesh


def build_roof_and_canopy(hi):
    parts = []
    # Stamped Green Sheet-Metal Windshield Frame with Rounded Glass Cutout + EPDM Rubber Gasket + Wiper
    def ws_fn(u, v):
        t_x = u * 2.0 - 1.0
        ax = abs(t_x)
        hw = 0.432 + (0.398 - 0.432) * v
        zb = 0.968 + (0.868 - 0.968) * v
        zc = 1.072 + (0.935 - 1.072) * v
        y = 1.105 + (1.565 - 1.105) * v + 0.016 * math.cos(t_x * math.pi * 0.5) * v
        z = zc - (zc - zb) * (ax ** 2.25)
        return (hw * t_x, y, z)

    parts += build_rounded_window_curtain(
        ws_fn, 0.105, 0.895, 0.085, 0.865, 0.068, 0.092, 0.013,
        "ws_frame", BODY, PARTS, GLASS, hi, uv_rect=UV_GREEN, welt_r=0.010, inward_bias=0.72
    )
    for sx in (-1, 1):
        edge_trim = [ws_fn(1.0 if sx > 0 else 0.0, k / 8) for k in range(9)]
        parts.append(tube(edge_trim, 0.007, f"ws_side_beading_{sx}", PARTS, seg=6, uv_rect=UV_ABS))
    parts.append(cyl_axis((0, 1.148, 1.064), 0.014, 0.028, "z", "wiper_boss", PARTS, seg=8, uv_rect=UV_ABS))
    parts.append(tube([(0.0, 1.148, 1.070), (-0.11, 1.255, 1.032), (-0.25, 1.375, 0.986)], 0.005, "wiper_arm", PARTS, seg=6, uv_rect=UV_ABS))
    parts.append(tube([(-0.18, 1.455, 0.962), (-0.25, 1.375, 0.986), (-0.31, 1.305, 1.012)], 0.006, "wiper_blade", PARTS, seg=6, uv_rect=UV_FLOOR))

    # Internal Tubular Steel Canopy Skeleton (strictly inside tapered canvas dome & corner seams)
    for sx in (-1, 1):
        eave_path = [
            (sx * 0.384, 1.558, 0.865),
            (sx * 0.452, 1.560, 0.500),
            (sx * 0.480, 1.558, 0.100),
            (sx * 0.482, 1.556, -0.365),
            (sx * 0.472, 1.548, -0.820),
            (sx * 0.436, 1.515, -1.165),
        ]
        parts.append(tube(eave_path, 0.012, f"frame_eave_{sx}", PARTS, seg=10 if hi else 7, uv_rect=UV_ABS))
        parts.append(tube([(sx * 0.562, 0.878, -0.360), (sx * 0.482, 1.556, -0.365)], 0.012, f"frame_cpillar_{sx}", PARTS, seg=10 if hi else 7, uv_rect=UV_ABS))
        parts.append(tube([(sx * 0.505, 0.878, -1.165), (sx * 0.436, 1.515, -1.165)], 0.012, f"frame_dpillar_{sx}", PARTS, seg=10 if hi else 7, uv_rect=UV_ABS))

    bow_specs = [(0.865, 0.384, 1.558, 1.612), (0.200, 0.482, 1.558, 1.652), (-0.450, 0.482, 1.556, 1.652), (-1.165, 0.436, 1.515, 1.602)]
    for idx, (bz, bw, y_edge, y_top) in enumerate(bow_specs):
        b_pts = [(-bw + 2 * bw * (i / 10), y_edge + (y_top - y_edge) * math.cos((i / 10 - 0.5) * math.pi) ** 0.72, bz) for i in range(11)]
        parts.append(tube(b_pts, 0.011, f"roof_bow_{idx}", PARTS, seg=8 if hi else 6, uv_rect=UV_ABS))

    # Tapered Soft-Top Canopy Dome with Front Visor Hood & Soft Tail Drop (zero boxy rear beak)
    roof_stations = [
        (+0.925, 0.392, 1.542, 1.592, 0.000),
        (+0.868, 0.402, 1.574, 1.638, 0.006),
        (+0.500, 0.470, 1.574, 1.680, -0.006),
        (+0.150, 0.496, 1.572, 1.694, 0.009),
        (-0.200, 0.500, 1.570, 1.686, -0.007),
        (-0.550, 0.498, 1.568, 1.692, 0.009),
        (-0.900, 0.492, 1.562, 1.682, -0.007),
        (-1.180, 0.480, 1.548, 1.662, 0.006),
        (-1.265, 0.456, 1.508, 1.592, -0.008),
    ]
    Nrx = 27 if hi else 15
    canopy_grid = []
    for rz, rw, y_eave, y_crown, rib in roof_stations:
        row = []
        for i in range(Nrx):
            f = i / (Nrx - 1)
            u = f * 2.0 - 1.0
            au = abs(u)
            if au > 0.84:
                s = (au - 0.84) / 0.16
                ang = s * math.pi * 0.5
                x = math.copysign(rw * 0.84 + (rw * 0.16 + 0.008) * math.sin(ang), u)
                y_sh = y_eave + (y_crown + rib - y_eave) * (math.cos(0.84 * math.pi * 0.5) ** 0.78)
                y = (y_eave - 0.040) + (y_sh - (y_eave - 0.040)) * math.cos(ang)
            else:
                x = rw * u
                arch = math.cos(u * math.pi * 0.5) ** 0.78
                ripple = 0.0022 * math.sin(u * math.pi * 3.0) if rib < 0 else 0.0
                y = y_eave + (y_crown + rib + ripple - y_eave) * arch
            row.append((x, y, rz))
        canopy_grid.append(row)
    parts.append(thick_shell(canopy_grid, 0.011, "canopy_roof", CANVAS, angle=52, uv_rect=UV_CANVAS, inward_bias=0.72))

    # Front Visor Route Signboard ("पटना जंक्शन • कंकड़बाग") cleanly above green windscreen header
    rb_grid = []
    for j in range(3):
        t = j / 2
        ry = 1.546 + 0.056 * t
        rz = 0.944 - 0.024 * t
        rb_grid.append([(-0.270, ry, rz), (0.0, ry, rz + 0.018), (0.270, ry, rz)])
    parts.append(decal_patch(rb_grid, "front_route_board", CANVAS, UV_ROUTE, normal_offset=0.006))

    for sx in (-1, 1):
        piping = [(sx * (rw + 0.008), y_eave - 0.040, rz) for rz, rw, y_eave, _, _ in roof_stations]
        parts.append(tube(piping, 0.006, f"canopy_piping_{sx}", PARTS, seg=6, uv_rect=UV_ABS))

    # Tapered Side Quarter Canvas Curtains (tumblehome from x=±0.580 beltline up to ±0.495 eaves)
    for sx in (-1, 1):
        def side_fn(u, v, s=sx):
            t_rear = max(0.0, (u - 0.74) / 0.26)
            z = -0.360 - u * 0.855 + 0.025 * v * t_rear
            y = 0.882 + v * 0.662
            x = s * ((0.580 - 0.088 * v) - 0.064 * (t_rear ** 1.9))
            return (x, y, z)
        parts += build_rounded_window_curtain(
            lambda u, v, s=sx: side_fn(u, v, s) if s > 0 else side_fn(1.0 - u, v, s),
            0.22, 0.76, 0.34, 0.74, 0.085, 0.110, 0.008, f"qcurtain_{sx}", CANVAS, PARTS, GLASS, hi
        )
        belt_pts = [side_fn(i / 8, 0.002) for i in range(9)]
        parts.append(tube(belt_pts, 0.007, f"belt_trim_{sx}", PARTS, seg=6, uv_rect=UV_ABS))
        hem_grid = [[side_fn(i / 6, 0.068 * j) for i in range(7)] for j in range(2)]
        if sx < 0:
            hem_grid = [r[::-1] for r in hem_grid]
        parts.append(decal_patch(hem_grid, f"qcurtain_hem_{sx}", CANVAS, UV_CANVAS_TRIM, normal_offset=0.011))

    # Tapered Compound-Curved Rear Canvas Curtain + Stadium Window + "शुभ यात्रा" + Straps
    def rear_fn(u, v):
        t = u * 2.0 - 1.0
        half_w = 0.514 - 0.062 * v
        x = -half_w * t
        arch = max(0.0, (v - 0.78) / 0.22) * 0.062 * math.cos(t * math.pi * 0.5)
        y = 0.882 + v * (1.532 - 0.882) + arch
        corner = max(0.0, (abs(t) - 0.64) / 0.36)
        z = -1.272 + 0.064 * (corner ** 1.85) + 0.025 * v
        return (x, y, z)

    parts += build_rounded_window_curtain(rear_fn, 0.21, 0.79, 0.44, 0.76, 0.085, 0.115, 0.008, "rear_curtain", CANVAS, PARTS, GLASS, hi)
    parts.append(tube([rear_fn(i / 8, 0.002) for i in range(9)], 0.007, "rear_belt_trim", PARTS, seg=6, uv_rect=UV_ABS))
    rear_hem = [[rear_fn(i / 8, 0.068 * j) for i in range(9)] for j in range(2)]
    parts.append(decal_patch(rear_hem, "rear_curtain_hem", CANVAS, UV_CANVAS_TRIM, normal_offset=0.011))

    shubh_grid = [[rear_fn(0.18 + 0.64 * (i / 4), 0.10 + 0.21 * (j / 2)) for i in range(5)] for j in range(3)]
    parts.append(decal_patch(shubh_grid, "rear_shubh_banner", CANVAS, UV_SHUBH, normal_offset=0.011))
    for u_s, name_s in ((0.13, "rear_strap_l"), (0.87, "rear_strap_r")):
        strap_pts = [tuple(Vector(rear_fn(u_s, 0.02 + 0.94 * k / 6)) + Vector((0, 0, -0.012))) for k in range(7)]
        parts.append(tube(strap_pts, 0.008, name_s, PARTS, seg=6, uv_rect=UV_ABS))
        parts.append(box(tuple(Vector(rear_fn(u_s, 0.26)) + Vector((0, 0, -0.016))), (0.024, 0.022, 0.010), f"{name_s}_buckle", CHROME, bevel=0.002, seg=1))

    return parts


def build_wheel_meshes(center, hi: bool, name: str):
    """Build a 4.00-8 tyre (tread + ribbed sidewall UV-mapped) + ventilated 40-seg steel split-rim."""
    cx, cy, cz = center
    R = WHEEL_R
    rim = RIM_R
    hw = TIRE_W * 0.5

    prof = [
        (-hw * 0.72, rim - 0.004),
        (-hw * 0.98, rim + (R - rim) * 0.34),
        (-hw, rim + (R - rim) * 0.64),
        (-hw * 0.88, R - 0.011),
        (-hw * 0.54, R - 0.002),
        (0.0, R),
        (hw * 0.54, R - 0.002),
        (hw * 0.88, R - 0.011),
        (hw, rim + (R - rim) * 0.64),
        (hw * 0.98, rim + (R - rim) * 0.34),
        (hw * 0.72, rim - 0.004),
        (0.0, rim - 0.010),
    ]
    crown = {3, 4, 5, 6, 7}
    seg = 72 if hi else 24

    def groove(k, i, x, r):
        if not hi or i not in crown:
            return 0.0
        if i in (4, 6):
            return -0.0052
        ph = (k + (abs(x) / hw) * 2.5) % 4.0
        return -0.0046 if ph < 1.1 else 0.0

    if not hi:
        prof = [prof[i] for i in (0, 2, 3, 5, 7, 8, 10, 11)]
        crown_idx = {2, 3, 4}
    else:
        crown_idx = {3, 4, 5, 6}

    def tyre_uv(k, k1, i, j, n_seg, n_prof):
        v0 = (k / n_seg * 2.0) % 1.0
        v1 = ((k + 1) / n_seg * 2.0) % 1.0
        if v1 < v0:
            v1 = 1.0
        if i in crown_idx:
            u_a, v_a, u_b, v_b = UV_TYRE_TREAD
            su0 = (i - min(crown_idx)) / max(1, len(crown_idx))
            su1 = (i - min(crown_idx) + 1) / max(1, len(crown_idx))
        else:
            u_a, v_a, u_b, v_b = UV_TYRE_SIDE
            su0, su1 = 0.1, 0.9
        return [
            (u_a + su0 * (u_b - u_a), v_a + v0 * (v_b - v_a)),
            (u_a + su1 * (u_b - u_a), v_a + v0 * (v_b - v_a)),
            (u_a + su1 * (u_b - u_a), v_a + v1 * (v_b - v_a)),
            (u_a + su0 * (u_b - u_a), v_a + v1 * (v_b - v_a)),
        ]

    tyre = revolve_x(prof, (cx, cy, cz), seg, f"{name}_tyre", TYRE, groove=groove, uv_mapper=tyre_uv)

    rim_prof = [
        (-hw * 0.68, rim - 0.022),
        (-hw * 0.74, rim + 0.005),
        (-hw * 0.60, rim + 0.007),
        (-hw * 0.52, rim - 0.014),
        (-hw * 0.14, 0.048),
        (hw * 0.14, 0.048),
        (hw * 0.52, rim - 0.014),
        (hw * 0.60, rim + 0.007),
        (hw * 0.74, rim + 0.005),
        (hw * 0.68, rim - 0.022),
    ]
    wparts = [tyre, revolve_x(rim_prof, (cx, cy, cz), 40 if hi else 16, f"{name}_rim", RIM)]
    wparts.append(cyl_axis((cx, cy, cz), 0.044, hw * 0.90, "x", f"{name}_hub", RIM, seg=20 if hi else 12))
    wparts.append(cyl_axis((cx + (hw * 0.52 if cx >= 0 else -hw * 0.52), cy, cz), 0.024, 0.018, "x", f"{name}_cap", CHROME, seg=18 if hi else 10))
    if hi:
        side_x = cx + (hw * 0.25 if cx >= 0 else -hw * 0.25)
        for k in range(4):
            a = k * math.pi * 0.5 + 0.35
            wparts.append(cyl_axis((side_x, cy + 0.068 * math.sin(a), cz + 0.068 * math.cos(a)),
                                   0.009, 0.020, "x", f"{name}_lug_{k}", CHROME, seg=10))
        wparts.append(cyl_axis((cx, cy, cz), 0.088, hw * 0.40, "x", f"{name}_drum", ALU, seg=22))
        for k in range(6):
            a = k * math.pi / 3.0
            wparts.append(cyl_axis((cx + (hw * 0.32 if cx >= 0 else -hw * 0.32), cy + 0.092 * math.sin(a), cz + 0.092 * math.cos(a)),
                                   0.010, 0.012, "x", f"{name}_slot_{k}", PARTS, seg=10, uv_rect=UV_ABS))
        # Valve stem
        wparts.append(cyl_axis((side_x + (0.012 if cx >= 0 else -0.012), cy - 0.088, cz), 0.0035, 0.022, "x", f"{name}_valve", CHROME, seg=8))
    return wparts


def build_auto(hi: bool):
    body_objs = []
    p1, head_mesh = build_front_cowl(hi)
    body_objs += p1
    body_objs += build_floor_and_chassis(hi)
    p3, tail_mesh = build_rear_body(hi)
    body_objs += p3
    p4, handle_mesh = build_interior_and_controls(hi)
    body_objs += p4
    body_objs += build_roof_and_canopy(hi)

    body_mesh = join_objs(body_objs, "body_Auto")

    wheels = []
    for idx, pos in enumerate(((0.0, WHEEL_R, FA), (TRACK_HALF, WHEEL_R, RA), (-TRACK_HALF, WHEEL_R, RA))):
        wparts = build_wheel_meshes(pos, hi, f"wheel{idx}")
        wheels.append(join_objs(wparts, f"wheel{idx}_Auto"))

    return [body_mesh, head_mesh, tail_mesh, handle_mesh, *wheels]


def tris(o):
    o.data.calc_loop_triangles()
    return len(o.data.loop_triangles)


def export_glb(path: Path, objs, draco: bool = False, fmt: str = "GLB"):
    root = bpy.data.objects.new("veh_Auto", None)
    bpy.context.scene.collection.objects.link(root)
    for o in objs:
        o.parent = root
    for x in bpy.context.selected_objects:
        x.select_set(False)
    root.select_set(True)
    for o in objs:
        o.select_set(True)

    path.parent.mkdir(parents=True, exist_ok=True)
    flags = dict(
        filepath=str(path),
        export_format=fmt,
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_extras=True,
        export_texcoords=True,
        export_normals=True,
        export_image_format="AUTO",
    )
    if draco:
        flags["export_draco_mesh_compression_enable"] = True
        flags["export_draco_mesh_compression_level"] = 6
    bpy.ops.export_scene.gltf(**flags)
    print(f"EXPORTED {path} ({sum(tris(o) for o in objs)} tris, draco={draco})")


def export_shadow(path: Path, objs):
    sil = []
    for o in objs:
        c = o.copy()
        c.data = o.data.copy()
        bpy.context.scene.collection.objects.link(c)
        sil.append(c)
    s = join_objs(sil, "shadow_Auto")
    s.data.materials.clear()
    t = tris(s)
    dm = s.modifiers.new("dec", "DECIMATE")
    dm.ratio = min(1.0, 2200.0 / max(1, t))
    bpy.context.view_layer.objects.active = s
    bpy.ops.object.modifier_apply(modifier="dec")
    s.data.validate(verbose=False)
    for x in bpy.context.selected_objects:
        x.select_set(False)
    s.select_set(True)
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_materials="NONE",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    print(f"EXPORTED SHADOW {path} ({tris(s)} tris)")


def ensure_textures(regen: bool = False):
    needed = [TEX_DIR / f"{p}_{s}.png" for p in ("auto_body", "auto_canvas", "auto_parts") for s in ("diff", "nor", "rough")]
    if regen or not all(p.exists() for p in needed):
        subprocess.run(["python3", str(TEX_SCRIPT), "--out", str(TEX_DIR)], check=True)


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out", type=Path, default=ROOT / "assets" / "models" / "cars")
    p.add_argument("--shadow-out", type=Path, default=TEX_DIR / "Auto_shadow.glb")
    p.add_argument("--regen-tex", action="store_true")
    p.add_argument("--no-draco", action="store_true", help="Export uncompressed GLB (for downstream optimize.mjs WebP+Draco)")
    p.add_argument("--gltf", action="store_true", help="Also emit standalone .gltf alongside .glb")
    return p.parse_args(argv)


def main():
    args = parse_args()
    ensure_textures(args.regen_tex)

    for hi in (False, True):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        init_mats(hi)
        objs = build_auto(hi)
        print("TRIS", "hi" if hi else "base", {o.name: tris(o) for o in objs})
        target = (args.out / "hi" / "Auto.glb") if hi else (args.out / "Auto.glb")
        export_glb(target, objs, draco=not args.no_draco, fmt="GLB")
        if args.gltf and hi:
            export_glb(target.with_suffix(".gltf"), objs, draco=False, fmt="GLTF_SEPARATE")
        if not hi and args.shadow_out:
            export_shadow(args.shadow_out, objs)


if __name__ == "__main__":
    main()
