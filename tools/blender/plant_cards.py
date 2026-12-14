# Procedural leaf-spray atlas for the Patna roadside plants (all geometry made here, CC0).
#   "/Applications/Blender.app/Contents/MacOS/Blender" -b --factory-startup --python tools/blender/plant_cards.py -- <out.png>
#   cwebp -quiet -q 93 -alpha_q 100 -m 6 <out.png> -o assets/tex/trees/plant_cards.webp
# 4 x 2 cells of 512 px, each a 1 m x 1 m spray seen from the front, stem base at the bottom centre:
#   0 oleander (kaner) green   1 oleander with pink and white flowers   2 bougainvillea (magenta bracts)
#   3 peepal (heart leaves with drip tips)   4 ashoka / polyalthia (long wavy drooping leaves)
#   5 eucalyptus (sickle leaves, grey-green)   6 palm frond (rachis + leaflets, base at the bottom)
#   7 dense small-leaf filler (clipped hedge / ficus)
import bpy, bmesh, math, random, sys
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '/tmp/plant_cards.png'
CELL = 512

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT', 'CYCLES'):
    try:
        scene.render.engine = eng; break
    except TypeError:
        pass
print('engine', scene.render.engine)
if scene.render.engine == 'CYCLES':
    scene.cycles.samples = 64
scene.render.film_transparent = True
scene.render.resolution_x = CELL * 4
scene.render.resolution_y = CELL * 2
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'Standard'
scene.render.filter_size = 0.8

# light: bright overcast sky + a soft sun from the front-top (albedo with gentle form)
world = bpy.data.worlds.new('w'); scene.world = world; world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (1, 1, 1, 1); bg.inputs[1].default_value = 0.9
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 2.2; sun.angle = 0.5
so = bpy.data.objects.new('sun', sun); scene.collection.objects.link(so); so.rotation_euler = (math.radians(-60), 0, math.radians(15))
so.rotation_euler = Matrix.Rotation(math.radians(-55), 4, 'X').to_euler()   # from the camera side (-Y), above

cam = bpy.data.cameras.new('cam'); cam.type = 'ORTHO'; cam.ortho_scale = 4.0
co = bpy.data.objects.new('cam', cam); scene.collection.objects.link(co); scene.camera = co
co.location = (2.0, -10, 1.0); co.rotation_euler = (math.radians(90), 0, 0)   # looks along +Y, x right, z up

def mat(name, rgb, rough=0.6, spec=0.3):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; p = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    attr = nt.nodes.new('ShaderNodeAttribute'); attr.attribute_name = 'col'
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs[0].default_value = 1.0
    mix.inputs[6].default_value = (*rgb, 1); nt.links.new(attr.outputs[0], mix.inputs[7]); nt.links.new(mix.outputs[2], p.inputs['Base Color'])
    p.inputs['Roughness'].default_value = rough
    for k in ('Specular IOR Level', 'Specular'):
        if k in p.inputs: p.inputs[k].default_value = spec
    return m

bm_all = {}
def mesh_for(cell, m):
    key = (cell, m.name)
    if key not in bm_all:
        bm = bmesh.new(); bm.loops.layers.color.new('col'); bm_all[key] = (bm, m)
    return bm_all[key][0]

def leaf(cell, m, base, direction, normal, L, W, shape, col, fold=0.25, curl=0.0, wave=0.0, n=9):
    """leaf from base along direction (unit), lamina in plane spanned by direction x side; shape(t)->half width"""
    bm = mesh_for(cell, m); cl = bm.loops.layers.color['col']
    d = direction.normalized(); side = d.cross(normal).normalized(); nn = side.cross(d).normalized()
    # A narrow raised midrib, lighter growing tip and rippled margins.
    # Bake the relief into the atlas, never into the runtime leaf mesh.
    rows = []
    phase = base.x * 41 + base.z * 57
    for k in range(n + 1):
        t = k / n
        w = shape(t) * W * (1 + .066 * math.sin(phase + t * 22))
        c = base + d * (t * L) + nn * (curl * L * t * t) + side * (wave * L * 0.03 * math.sin(t * 9))
        row = []
        for u in (-1, -.095, 0, .095, 1):
            ripple = math.sin(t * 18 + phase + u) * .08 * abs(u)
            relief = fold * abs(u) + ripple + (.08 if u == 0 else 0)
            pt = c + side * (u * w) + nn * (relief * w)
            shade = .7 + .36 * t + .13 * u + .065 * math.sin(phase + 13 * t)
            if u == 0: shade *= 1.68
            tint = (1.18, 1.08, .72) if u == 0 else (1, 1, 1)
            if m == M_PET:
                tint = (1, .46 + .62 * t, .51 + .56 * t)
                shade = .72 + .45 * t
            row.append((bm.verts.new(pt), tuple(min(1, x * shade * y) for x,y in zip(col, tint))))
        rows.append(row)
    for lo, hi in zip(rows, rows[1:]):
        for a in range(4):
            corners = (lo[a], lo[a+1], hi[a+1], hi[a])
            face = bm.faces.new([v for v,_ in corners])
            for lp, (_, rgb) in zip(face.loops, corners):
                lp[cl] = (*rgb, 1)

def stem(cell, m, pts, r0, r1, col=(1, 1, 1)):
    bm = mesh_for(cell, m); cl = bm.loops.layers.color['col']; sides = 5; ring = []
    for j, p in enumerate(pts):
        a = (pts[min(j + 1, len(pts) - 1)] - pts[max(j - 1, 0)]).normalized()
        ref = Vector((0, 1, 0)) if abs(a.y) < 0.9 else Vector((1, 0, 0))
        x = a.cross(ref).normalized(); y = a.cross(x)
        r = r0 + (r1 - r0) * j / max(1, len(pts) - 1)
        ring.append([bm.verts.new(p + (x * math.cos(i * 6.283 / sides) + y * math.sin(i * 6.283 / sides)) * r) for i in range(sides)])
    for j in range(len(ring) - 1):
        for i in range(sides):
            f = bm.faces.new([ring[j][i], ring[j][(i + 1) % sides], ring[j + 1][(i + 1) % sides], ring[j + 1][i]])
            for lp in f.loops: lp[cl] = (*col, 1)

def bezier(a, b, c, n=8):
    return [a * (1 - t) ** 2 + b * 2 * t * (1 - t) + c * t * t for t in (k / n for k in range(n + 1))]

lance = lambda t: math.sin(math.pi * min(1, t)) ** 0.75 * (1 - 0.35 * t)
heart = lambda t: (0.55 + 0.45 * math.sin(math.pi * t / 0.75 * 0.5 + 0.3)) * (1 if t < 0.72 else max(0.0, 1 - (t - 0.72) / 0.28) ** 1.6 * 0.9 + 0.04) if t > 0.02 else 0.2
sickle = lambda t: math.sin(math.pi * t) ** 0.9 * (1 - 0.5 * t)
oval = lambda t: math.sin(math.pi * t) ** 0.6
petal = lambda t: math.sin(math.pi * t) ** 0.5

R = random.Random(7)
def jit(c, a=0.12):
    s = (1 + (R.random() - 0.5) * a) * (0.7 + 0.45 * R.random() ** 0.7); h = (R.random() - 0.5) * a * 0.6
    return (min(1, c[0] * s * (1 + h)), min(1, c[1] * s), min(1, c[2] * s * (1 - h)))
FRONT = Vector((0, -1, 0))
def cellO(k):
    return Vector(((k % 4) * 1.0 + 0.5 - 0.5, 0, (1 - k // 4) * 1.0))   # cell origin (bottom centre is +0.5 x)

M_LEAF = mat('leaf', (1, 1, 1), 0.55, 0.35); M_STEM = mat('stem', (1, 1, 1), 0.8, 0.1); M_PET = mat('petal', (1, 1, 1), 0.7, 0.1)

def rnddir(up=0.5):
    a = R.random() * 6.283; e = (R.random() - 0.5) * 1.6
    return Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e) * 0.6, math.sin(e) + up)).normalized()

def bushy(k, leafcol, L, W, shape, count, flowers=None, stemcol=(0.33, 0.3, 0.2), whorl=3, droop=0.0):
    O = cellO(k) + Vector((0.5, 0, 0.04))
    # a few branching stems from the base fanning upwards
    for b in range(7):
        ang = (b / 6 - 0.5) * 1.9 + (R.random() - 0.5) * 0.25
        tip = O + Vector((math.sin(ang) * 0.42, (R.random() - 0.5) * 0.2, 0.55 + 0.3 * math.cos(ang) * R.random() + 0.1))
        mid = O + (tip - O) * 0.5 + Vector(((R.random() - 0.5) * 0.1, 0, 0.05))
        pts = bezier(O + Vector(((R.random() - 0.5) * 0.04, 0, 0)), mid, tip)
        stem(k, M_STEM, pts, 0.012, 0.004, stemcol)
        nodes = count // 7
        for q in range(nodes):
            t = 0.25 + 0.75 * q / max(1, nodes - 1); i = min(len(pts) - 2, int(t * (len(pts) - 1)))
            p = pts[i]; a = (pts[i + 1] - pts[i]).normalized()
            for w in range(whorl):
                ph = w * 6.283 / whorl + q * 1.1 + R.random() * 0.4
                side = Vector((math.cos(ph), math.sin(ph) * 0.7, 0))
                dirn = (a * 0.55 + side * 0.8 + Vector((0, 0, -droop))).normalized()
                nrm = Vector((-dirn.x * 0.2, -1, 0.3 + (R.random() - 0.5) * 0.8)).normalized()
                leaf(k, M_LEAF, p, dirn, nrm, L * (0.75 + R.random() * 0.4), W * (0.85 + R.random() * 0.3), shape, jit(leafcol, 0.3), fold=0.18, curl=-0.08 - droop * 0.2)
            if flowers and q >= nodes - 2:
                flowers(p + a * 0.03, k)
    return O

def oleander_flower(p, k, col=(0.95, 0.45, 0.62)):
    c = jit(col, 0.15) if R.random() < 0.75 else (0.97, 0.95, 0.92)
    for f in range(3):
        cp = p + Vector(((R.random() - 0.5) * 0.09, -0.05, (R.random() - 0.3) * 0.08))
        stem(k, M_STEM, [p, cp], .002, .001, (.24, .29, .08))
        stem(k, M_PET, [cp, cp + FRONT * .018], .006, .004, (1, .72, .22))
        for i in range(5):
            ang = i * 6.283 / 5 + f
            dirn = Vector((math.cos(ang), -0.25, math.sin(ang))).normalized()
            leaf(k, M_PET, cp, dirn, Vector((0, -1, 0)), 0.03, 0.016, petal, c, fold=0.05, n=4)

def bougain(p, k):
    for f in range(3):
        cp = p + Vector(((R.random() - 0.5) * 0.12, -0.06, (R.random() - 0.3) * 0.1))
        c = jit((0.83, 0.17, 0.39), 0.46)
        stem(k, M_STEM, [p, cp], .002, .001, (.24, .29, .08))
        stem(k, M_PET, [cp, cp + FRONT * .02], .005, .004, (1, .94, .71))
        for i in range(3):
            ang = i * 2.094 + f * 0.7
            dirn = Vector((math.cos(ang), -0.3, math.sin(ang))).normalized()
            leaf(k, M_PET, cp, dirn, Vector((0, -1, 0.2)), 0.034, 0.02, heart, c, fold=0.25, n=5)

# 0, 1 oleander: narrow dark-green leaves in whorls of three
bushy(0, (0.16, 0.27, 0.10), 0.15, 0.014, lance, 70)
bushy(1, (0.16, 0.27, 0.10), 0.15, 0.014, lance, 63, flowers=oleander_flower)
# 2 bougainvillea: small oval leaves, magenta bract clusters all over
bushy(2, (0.2, 0.32, 0.11), 0.06, 0.022, oval, 84, flowers=bougain, whorl=2)
# Keep flower clusters attached to the stems instead of suspended between them.
# 3 peepal: heart leaves with long drip tips on long petioles, spread out, glossy, lighter green
O = cellO(3) + Vector((0.5, 0, 0.03))
for b in range(5):
    ang = (b / 4 - 0.5) * 1.6
    tip = O + Vector((math.sin(ang) * 0.4, 0, 0.75 + R.random() * 0.15))
    pts = bezier(O, O + (tip - O) * 0.5 + Vector((math.sin(ang) * 0.08, 0, 0)), tip)
    stem(3, M_STEM, pts, 0.01, 0.004, (0.45, 0.38, 0.3))
    for q in range(10):
        i = 1 + q % 8; p = pts[min(i, len(pts) - 1)]
        for s in (-1, 1):
            dirn = Vector((s * (0.6 + R.random() * 0.4), 0, (R.random() - 0.5) * 1.0)).normalized()
            pet = p + dirn * 0.05
            stem(3, M_STEM, [p, pet], 0.003, 0.002, (0.5, 0.48, 0.3))
            d2 = (dirn + Vector((0, 0, -0.5))).normalized()
            leaf(3, M_LEAF, pet, d2, Vector((0, -1, 0.2 * s)).normalized(), 0.13, 0.05, heart, jit((0.22, 0.36, 0.12), 0.35), fold=0.12, curl=-0.1, n=14)
# 4 ashoka: central stem, long narrow wavy leaves hanging down on both sides
O = cellO(4) + Vector((0.5, 0, 0.98))
pts = bezier(O, O + Vector((0.02, 0, -0.45)), O + Vector((0.0, 0, -0.9)))
stem(4, M_STEM, pts, 0.008, 0.003, (0.3, 0.3, 0.18))
for q in range(48):
    t = q / 47; p = O + Vector(((R.random() - 0.5) * 0.02, 0, -0.88 * t))
    s = 1 if q % 2 else -1
    dirn = Vector((s * (0.15 + 0.4 * R.random()), (R.random() - 0.5) * 0.4, -1)).normalized()
    leaf(4, M_LEAF, p, dirn, Vector((-s, -1, 0)).normalized(), 0.26 - 0.1 * t, 0.017, lance, jit((0.12, 0.25, 0.08), 0.35), fold=0.2, wave=1.2, curl=0.05, n=12)
# 5 eucalyptus: drooping twigs with grey-green sickle leaves
O = cellO(5) + Vector((0.5, 0, 0.98))
for b in range(4):
    end = O + Vector(((b - 1.5) * 0.18, 0, -0.85))
    pts = bezier(O + Vector(((b - 1.5) * 0.05, 0, 0)), O + Vector(((b - 1.5) * 0.14, 0, -0.3)), end)
    stem(5, M_STEM, pts, 0.005, 0.002, (0.55, 0.4, 0.33))
    for q in range(16):
        p = pts[1 + q % 8]; s = 1 if q % 2 else -1
        dirn = Vector((s * 0.5, 0, -1)).normalized()
        leaf(5, M_LEAF, p, dirn, Vector((-s, -1, 0)).normalized(), 0.18, 0.016, sickle, jit((0.36, 0.42, 0.3), 0.2), fold=0.1, curl=0.25, n=10)
# 6 palm frond: rachis from bottom centre arching up, paired narrow leaflets drooping out
O = cellO(6) + Vector((0.5, 0, 0.02))
pts = bezier(O, O + Vector((0.02, 0, 0.5)), O + Vector((0.0, 0, 0.97)), 30)
stem(6, M_STEM, pts, 0.012, 0.003, (0.55, 0.5, 0.3))
for q in range(1, 30):
    p = pts[q]; t = q / 30
    for s in (-1, 1):
        dirn = Vector((s, (R.random() - 0.5) * 0.5, 0.15 - t * 0.2 + (R.random() - 0.5) * 0.3)).normalized()
        leaf(6, M_LEAF, p, dirn, Vector((0, -1, 0.2)).normalized(), 0.42 * (1 - t * 0.55), 0.016, lance, jit((0.2, 0.3, 0.1), 0.25), fold=0.35, curl=-0.25, n=10)
# 7 dense filler: many small leaves all round a clump (clipped hedge face)
O = cellO(7) + Vector((0.5, 0, 0.5))
for q in range(520):
    a = R.random() * 6.283; r = R.random() ** 0.5 * 0.44
    p = O + Vector((math.cos(a) * r, -0.05 - R.random() * 0.1, math.sin(a) * r * 0.9))
    dirn = rnddir(0.2); nrm = Vector((dirn.x * 0.3, -1, 0.4)).normalized()
    depth = r / 0.44
    leaf(7, M_LEAF, p, dirn, nrm, 0.07, 0.022, oval, jit((0.17 + depth * 0.06, 0.28 + depth * 0.06, 0.1), 0.3), fold=0.2, n=4)

# Fit each whole species into its cell so stems, leaves and flowers stay
# together. Leave a gutter to avoid colour leaking into neighbouring mips.
for cell in range(8):
    verts = [v for (k, _), (bm, _) in bm_all.items() if k == cell for v in bm.verts]
    origin = cellO(cell)
    for axis in (0, 2):
        lo = min(v.co[axis] for v in verts)
        hi = max(v.co[axis] for v in verts)
        if lo < origin[axis] + .019 or hi > origin[axis] + .981:
            for vert in verts:
                vert.co[axis] = origin[axis] + .019 + (vert.co[axis] - lo) * .962 / (hi - lo)
for (cell, mname), (bm, m) in bm_all.items():
    me = bpy.data.meshes.new(f'c{cell}{mname}'); bm.to_mesh(me); me.materials.append(m)
    ob = bpy.data.objects.new(me.name, me); scene.collection.objects.link(ob)
    for p in me.polygons: p.use_smooth = True
scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print('wrote', OUT)
