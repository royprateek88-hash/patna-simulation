# Builds the two Patna Junction landmarks as game models:
#   station.glb / station_lod1.glb                 Patna Junction main building (2018-19 mural facade, as photographed 2019-2024)
#   mahavir-mandir.glb / mahavir-mandir_lod1.glb   Mahavir Mandir (Hanuman temple) with its two Nagara shikharas
#
#   node tools/assets/landmark-atlas.mjs            # paints the decal atlases (Devanagari/Urdu signs, murals)
#   Blender -b --factory-startup --python tools/blender/build_patna_landmarks.py -- \
#       tools/sources/patna-junction assets/locations/patna-junction/models
#   node tools/assets/optimize.mjs                  # Draco + WebP
#
# Game axes (glTF): metres, +y up, origin = centre of the OSM footprint's oriented bounding box at ground level,
# +z = the facade / entrance direction (outward normal of the main front), +x = to the right of someone facing the front.
# Blender gets (x, -z, y).
#
# Footprints come from OpenStreetMap (ODbL): way 129093876 (station building) and way 388210933 (Mahavir Sthan),
# expressed in the Patna Junction location frame (x metres north, z metres east of 25.6030 N, 85.1370 E).
import bpy, math, sys, os, json
import numpy as np
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vertex_ao import bake_vertex_ao

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
SRC = os.path.abspath(argv[0] if argv else 'tools/sources/patna-junction')
OUT = os.path.abspath(argv[1] if len(argv) > 1 else 'assets/locations/patna-junction/models')
ONLY = argv[2] if len(argv) > 2 else None
os.makedirs(OUT, exist_ok=True)
RECTS = json.load(open(os.path.join(SRC, 'atlas_rects.json')))
TEX = os.path.join(SRC, 'tex')
TAU = math.pi * 2

# ------------------------------------------------------------------ OSM footprints (x north, z east)
STATION_OSM = [(55.76, -84.22), (19.78, -69.98), (23.57, -60.42), (26.35, -53.39), (12.24, -47.80), (72.08, 103.47),
               (59.03, 108.62), (-28.32, -112.22), (-8.24, -120.16), (-3.21, -107.47), (29.29, -120.32), (34.26, -107.76), (44.80, -111.93)]
TEMPLE_OSM = [(88.01, -47.73), (88.43, -29.21), (141.41, -30.42), (140.98, -48.95)]


def frame(poly, front_bearing_deg):
    """Local frame for a footprint: yaw so local +z points along front_bearing; origin = OBB centre (in that frame)."""
    b = math.radians(front_bearing_deg)
    yaw = math.atan2(math.cos(b), math.sin(b))           # three.js rotation.y that maps local +z to the bearing
    c, s = math.cos(yaw), math.sin(yaw)
    loc = [(x * c - z * s, x * s + z * c) for x, z in poly]
    lx = [p[0] for p in loc]; lz = [p[1] for p in loc]
    cx, cz = (min(lx) + max(lx)) / 2, (min(lz) + max(lz)) / 2
    # centre back into the location frame: world = R(yaw) * local
    wx, wz = cx * c + cz * s, -cx * s + cz * c
    pts = [(p[0] - cx, p[1] - cz) for p in loc]
    return {'yaw': yaw, 'x': wx, 'z': wz, 'pts': pts, 'hw': (max(lx) - min(lx)) / 2, 'hl': (max(lz) - min(lz)) / 2}


# ------------------------------------------------------------------ geometry accumulator (game coords)
class Mesh:
    def __init__(self):
        self.v, self.f, self.uv, self.sm = [], [], [], []

    def face(self, pts, uvs, smooth=False):
        i = len(self.v)
        self.v.extend([tuple(p) for p in pts]); self.f.append(list(range(i, i + len(pts)))); self.uv.append(list(uvs)); self.sm.append(smooth)


MESHES = {}
MATDEF = {}
LOD = 0


def M(name):
    if name not in MESHES:
        MESHES[name] = Mesh()
    return MESHES[name]


def tileuv(pts, scale):
    a, b, c = Vector(pts[0]), Vector(pts[1]), Vector(pts[2])
    n = (b - a).cross(c - a)
    if n.length < 1e-9:
        n = Vector((0, 0, 1))
    n.normalize()
    if abs(n.y) > 0.7:
        return [(p[0] / scale, -p[2] / scale) for p in pts]
    t = Vector((-n.z, 0, n.x)).normalized()
    return [((Vector(p).dot(t)) / scale, p[1] / scale) for p in pts]


SCALE = {}


def quad(mat, pts, uvs=None, smooth=False):
    M(mat).face(pts, uvs or tileuv(pts, SCALE.get(mat, 2.0)), smooth)


def box(mat, x0, x1, y0, y1, z0, z1, skip=''):
    P = lambda x, y, z: (x, y, z)
    F = {'+z': [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], '-z': [P(x1, y0, z0), P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0)],
         '+x': [P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1)], '-x': [P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)],
         '+y': [P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0)], '-y': [P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)]}
    for k, pts in F.items():
        if k not in skip:
            quad(mat, pts)


def obox(mat, cx, cz, ang, hw, hl, y0, y1, skip=''):
    """box rotated about y by ang (rad), half sizes hw (along local x) and hl (along local z)"""
    c, s = math.cos(ang), math.sin(ang)
    R = lambda x, z: (cx + x * c + z * s, cz - x * s + z * c)
    corners = [R(-hw, hl), R(hw, hl), R(hw, -hl), R(-hw, -hl)]
    prism(mat, corners, y0, y1, caps='top' if 'b' in skip else 'both')


def prism(mat, poly, y0, y1, caps='both', walls=True, wall_mat=None):
    """poly: list of (x,z) counter-clockwise seen from above (+y). Extrude y0..y1."""
    n = len(poly)
    area = sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n))
    if area > 0:       # make it clockwise in (x,z) => counter-clockwise seen from +y (z toward viewer)
        poly = poly[::-1]
    if walls:
        for i in range(n):
            (ax, az), (bx, bz) = poly[i], poly[(i + 1) % n]
            quad(wall_mat or mat, [(ax, y0, az), (bx, y0, bz), (bx, y1, bz), (ax, y1, az)])
    if caps in ('both', 'top'):
        tris = triangulate(poly)
        for t in tris:
            quad(mat, [(poly[k][0], y1, poly[k][1]) for k in t])
    if caps == 'both':
        for t in triangulate(poly):
            quad(mat, [(poly[k][0], y0, poly[k][1]) for k in t[::-1]])


def triangulate(poly):
    # ear clipping on (x, z) with orientation such that seen from +y it is CCW: in (x, -z) plane CCW
    pts = [(p[0], -p[1]) for p in poly]
    idx = list(range(len(pts)))
    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    sgn = 1 if sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts))) > 0 else -1
    out, guard = [], 0
    while len(idx) > 3 and guard < 10000:
        guard += 1
        for k in range(len(idx)):
            i0, i1, i2 = idx[k - 1], idx[k], idx[(k + 1) % len(idx)]
            a, b, c = pts[i0], pts[i1], pts[i2]
            if cross(a, b, c) * sgn <= 1e-9:
                continue
            if any(cross(a, b, pts[j]) * sgn > 0 and cross(b, c, pts[j]) * sgn > 0 and cross(c, a, pts[j]) * sgn > 0 for j in idx if j not in (i0, i1, i2)):
                continue
            out.append((i0, i1, i2) if sgn > 0 else (i0, i2, i1)); idx.pop(k); break
        else:
            break
    if len(idx) == 3:
        out.append(tuple(idx) if sgn > 0 else (idx[0], idx[2], idx[1]))
    return out


def cyl(mat, cx, cz, y0, y1, r0, r1=None, seg=16, cap=True, smooth=True):
    r1 = r0 if r1 is None else r1
    for i in range(seg):
        a0, a1 = i / seg * TAU, (i + 1) / seg * TAU
        p = [(cx + math.cos(a0) * r0, y0, cz + math.sin(a0) * r0), (cx + math.cos(a1) * r0, y0, cz + math.sin(a1) * r0),
             (cx + math.cos(a1) * r1, y1, cz + math.sin(a1) * r1), (cx + math.cos(a0) * r1, y1, cz + math.sin(a0) * r1)]
        u0, u1 = i / seg * TAU * max(r0, 0.3) / 2, (i + 1) / seg * TAU * max(r0, 0.3) / 2
        quad(mat, p[::-1], [(u0, y0 / 2), (u1, y0 / 2), (u1, y1 / 2), (u0, y1 / 2)][::-1], smooth)
        if cap and r1 > 0:
            quad(mat, [(cx, y1, cz), (cx + math.cos(a1) * r1, y1, cz + math.sin(a1) * r1), (cx + math.cos(a0) * r1, y1, cz + math.sin(a0) * r1)])


def dome(mat, cx, cz, y0, r, h, seg=16, rings=6, smooth=True, bulb=0.0):
    prev = None
    for j in range(rings + 1):
        t = j / rings; ang = t * math.pi / 2
        rr = r * math.cos(ang) * (1 + bulb * math.sin(ang * 2)); yy = y0 + h * math.sin(ang)
        ring = [(cx + math.cos(i / seg * TAU) * rr, yy, cz + math.sin(i / seg * TAU) * rr) for i in range(seg)]
        if prev:
            for i in range(seg):
                k = (i + 1) % seg
                quad(mat, [prev[i], ring[i], ring[k], prev[k]], None, smooth)
        prev = ring


def atlas_uv(atlas, key, flip=False):
    x, y, w, h = RECTS[atlas][key]
    u0, u1, v0, v1 = x / 2048, (x + w) / 2048, 1 - (y + h) / 2048, 1 - y / 2048
    inset = 0.5 / 2048
    u0, u1, v0, v1 = u0 + inset, u1 - inset, v0 + inset, v1 - inset
    if flip:
        u0, u1 = u1, u0
    return [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]


def decal(mat, atlas, key, cx, cy, z, w, h, ang=0.0, ox=0.0, oz=0.0, flip=False):
    """vertical decal facing +z rotated by ang about y (about origin ox,oz)"""
    c, s = math.cos(ang), math.sin(ang)
    def T(x, y, zz):
        return (ox + x * c + zz * s, y, oz - x * s + zz * c)
    pts = [T(cx - w / 2, cy - h / 2, z), T(cx + w / 2, cy - h / 2, z), T(cx + w / 2, cy + h / 2, z), T(cx - w / 2, cy + h / 2, z)]
    quad(mat, pts, atlas_uv(atlas, key, flip))


def arch_wall(mat, x0, x1, ytop, z, openings, depth=0.0, inner_mat=None, seg=10, facing=1):
    """Wall plane at z (facing +z if facing=1) from x0..x1, 0..ytop, with arched openings [(xc, w, spring)].
    depth>0 adds reveals (soffits and jambs) of that thickness going -z."""
    xs = sorted(openings)
    cur = x0
    for (xc, w, hs) in xs:
        a, b = xc - w / 2, xc + w / 2
        if a > cur:
            quad(mat, [(cur, 0, z), (a, 0, z), (a, ytop, z), (cur, ytop, z)])
        # jambs up to spring
        quad(mat, [(a, hs, z), (a, ytop, z), (a, ytop, z), (a, hs, z)]) if False else None
        r = w / 2
        arc = [(xc - math.cos(t / seg * math.pi) * r, hs + math.sin(t / seg * math.pi) * r) for t in range(seg + 1)]
        for t in range(seg):
            (px, py), (qx, qy) = arc[t], arc[t + 1]
            quad(mat, [(px, py, z), (qx, qy, z), (qx, ytop, z), (px, ytop, z)])
        if depth > 0:
            im = inner_mat or mat
            quad(im, [(a, 0, z - depth), (a, 0, z), (a, hs, z), (a, hs, z - depth)])
            quad(im, [(b, 0, z), (b, 0, z - depth), (b, hs, z - depth), (b, hs, z)])
            for t in range(seg):
                (px, py), (qx, qy) = arc[t], arc[t + 1]
                quad(im, [(px, py, z), (px, py, z - depth), (qx, qy, z - depth), (qx, qy, z)])
        cur = b
    if x1 > cur:
        quad(mat, [(cur, 0, z), (x1, 0, z), (x1, ytop, z), (cur, ytop, z)])


def grime(mat, a, b, y0, y1, out=0.012, kind='base'):
    """dirt overlay strip along wall segment a->b (x,z) from y0..y1, pushed `out` metres along the outward normal"""
    (ax, az), (bx, bz) = a, b
    L = math.hypot(bx - ax, bz - az)
    if L < 0.2:
        return
    nx, nz = (bz - az) / L, -(bx - ax) / L        # right-hand normal of a->b in (x,z)
    ax, az, bx, bz = ax + nx * out, az + nz * out, bx + nx * out, bz + nz * out
    v0, v1 = (0.0, 0.5) if kind == 'base' else (0.5, 1.0)
    u1 = L / 6.0
    quad(mat, [(ax, y0, az), (bx, y0, bz), (bx, y1, bz), (ax, y1, az)], [(0, v0), (u1, v0), (u1, v1), (0, v1)])


# ------------------------------------------------------------------ materials
def material(name, color=(1, 1, 1), rough=0.8, metal=0.0, tex=None, normal=None, nstrength=1.0, alpha=None, emit=None, emit_tex=False, blend=False, cull=True):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    img_node = None
    if tex:
        img_node = nt.nodes.new('ShaderNodeTexImage'); img_node.image = load_img(tex)
        if color != (1, 1, 1):
            mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
            mix.inputs['Factor'].default_value = 1.0
            nt.links.new(img_node.outputs['Color'], mix.inputs[6]); mix.inputs[7].default_value = (*color, 1)
            nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
        else:
            nt.links.new(img_node.outputs['Color'], bsdf.inputs['Base Color'])
        if alpha is not None:
            nt.links.new(img_node.outputs['Alpha'], bsdf.inputs['Alpha'])
    if normal:
        nimg = nt.nodes.new('ShaderNodeTexImage'); nimg.image = load_img(normal, data=True)
        nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = nstrength
        nt.links.new(nimg.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    if emit is not None:
        bsdf.inputs['Emission Strength'].default_value = 1.0
        if emit_tex and img_node:
            nt.links.new(img_node.outputs['Color'], bsdf.inputs['Emission Color'])
        else:
            bsdf.inputs['Emission Color'].default_value = (*emit, 1)
    if alpha is not None:
        try:
            m.surface_render_method = 'BLENDED' if blend else 'DITHERED'
        except Exception:
            pass
        m.blend_method = 'BLEND' if blend else 'CLIP'
        if not blend:
            m.alpha_threshold = alpha
    m.use_backface_culling = cull
    return m


IMGS = {}


def load_img(path, data=False):
    if path in IMGS:
        return IMGS[path]
    im = bpy.data.images.load(path)
    if data:
        im.colorspace_settings.name = 'Non-Color'
    IMGS[path] = im
    return im


def srgb(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


def make_aux_textures():
    """grime strip (base splash + monsoon streaks), solar cell grid, interior floor tiles: written next to the atlases"""
    out = {}
    rs = np.random.default_rng(7)
    # grime: 1024 wide x 512 tall; lower half = base splash (alpha high at the bottom), upper half = streaks hanging from the top
    W, H = 1024, 512
    img = np.zeros((H, W, 4), np.float32)
    img[..., 0], img[..., 1], img[..., 2] = 0.30, 0.25, 0.19
    # splash (rows H/2..H in image space = v 0..0.5, bottom of image = v0)
    y = np.linspace(1, 0, H // 2)[:, None]           # 1 at top of the band -> 0 at the bottom
    noise = rs.random((H // 2, W)) * 0.25
    cols = np.convolve(rs.random(W), np.ones(31) / 31, 'same')[None, :]
    a = np.clip((1 - y) ** 1.6 * (0.55 + 0.45 * cols) + noise * (1 - y) * 0.6, 0, 0.85)
    img[H // 2:, :, 3] = a
    # streaks (rows 0..H/2 = v 0.5..1; top of image = top of wall)
    st = np.zeros((H // 2, W), np.float32)
    x = 0
    while x < W:
        w = rs.integers(2, 14); L = rs.uniform(0.2, 1.0); s = rs.uniform(0.15, 0.6)
        prof = np.clip(1 - np.linspace(0, 1, H // 2) / L, 0, 1) ** 1.3 * s
        st[:, x:x + w] = np.maximum(st[:, x:x + w], prof[:, None] * (0.6 + 0.4 * rs.random(min(w, W - x)))[None, :])
        x += w + rs.integers(0, 30)
    st[:12, :] = np.maximum(st[:12, :], 0.55)
    st = st * (0.7 + 0.3 * rs.random(st.shape))
    img[:H // 2, :, 3] = np.clip(st, 0, 0.8)
    img[:H // 2, :, 0:3] = [0.22, 0.21, 0.18]
    out['grime'] = save_np('grime.png', img)
    # solar panels: 256x256 dark-blue cells with silver frame lines
    S = 256; im = np.zeros((S, S, 4), np.float32); im[..., 3] = 1
    im[..., 0:3] = [0.05, 0.08, 0.16]
    for k in range(0, S, 32):
        im[k:k + 2, :, 0:3] = [0.55, 0.58, 0.62]; im[:, k:k + 2, 0:3] = [0.55, 0.58, 0.62]
    im[..., 0:3] += rs.random((S, S, 1)) * 0.03
    out['solar'] = save_np('solar.png', im)
    # floor tiles: 512 granite-ish 600mm tiles (inside the booking hall / porch floor)
    S = 512; im = np.ones((S, S, 4), np.float32)
    base = 0.36 + rs.random((S, S)) * 0.12
    im[..., 0], im[..., 1], im[..., 2] = base * 1.02, base * 0.95, base * 0.9
    for k in range(0, S, 128):
        im[k:k + 3, :, 0:3] = 0.18; im[:, k:k + 3, 0:3] = 0.18
    out['floor'] = save_np('floor.png', im)
    # Weathered vermilion facing and the white woven chevrons on the
    # station screen. Tile in metres so corners and LODs retain the pattern.
    y, x = np.indices((512,512))
    im = np.ones((512,512,4),np.float32)
    joints = ((y%64)<2) | (((x+32*(y//64))%128)<2)
    tile = rs.random((8,4))[y//64,((x+32*(y//64))%512)//128]
    stone = .71+.23*tile+.055*rs.random(x.shape)-.32*joints
    im[:,:,:3] = stone[:,:,None]
    out['oxide'] = save_np('oxide.png',im)
    # Three groups of parallel grooves interlock across the facade.
    zig = abs((x%128)-64)
    groove = ((y+zig)%128)//32
    offset = np.where(groove<2, y-zig, y+zig)
    im[:,:,:3] = np.where(offset%16<5,.47,.96)[:,:,None]
    out['screen_stone'] = save_np('screen_stone.png',im)
    return out


def save_np(name, arr):
    H, W = arr.shape[:2]
    im = bpy.data.images.new(name, W, H, alpha=True)
    im.pixels.foreach_set(np.flipud(arr).astype(np.float32).ravel())
    p = os.path.join(SRC, name)
    im.filepath_raw = p; im.file_format = 'PNG'; im.save()
    bpy.data.images.remove(im)
    return p


# ------------------------------------------------------------------ STATION
def build_station(lod):
    F = frame(STATION_OSM, 338.4)
    pts = F['pts']
    S = 'station'
    # the long front: edge (12.3,-47.9) -> (72.2,103.6) of the OSM way, index 4 -> 5
    fa, fb = Vector((pts[4][0], 0, pts[4][1])), Vector((pts[5][0], 0, pts[5][1]))
    zf = (fa.z + fb.z) / 2                      # facade plane (local z) of the long front
    xa, xb = min(fa.x, fb.x), max(fa.x, fb.x)   # x extent of the long front
    H = 11.2                                    # two storeys + parapet (the 2002 extra floor, clad in 2018)
    SCALE.update({'plaster_white': 3.0, 'plaster_grey': 3.0, 'concrete': 2.5, 'jali': 3.8, 'stone_floor': 1.2, 'solar': 2.0, 'steel': 1.0})
    # body: the whole OSM polygon extruded; roof cap concrete, walls white plaster
    # Leave the existing playable station corridor open through both long walls.
    prism('roof_concrete', pts, 0, H, caps='top', walls=False)
    for i, (ax, az) in enumerate(pts):
        bx, bz = pts[(i+1) % len(pts)]
        def wall(a, b, base):
            za, zb = (az, bz) if a == ax and b == bx else (az + (q-ax)*(bz-az)/(bx-ax) for q in (a,b))
            quad('plaster_white', [(a,base,za),(b,base,zb),(b,H,zb),(a,H,za)][::-1])
        if i in (4,6):
            a, b = (-6,2) if ax < bx else (2,-6)
            wall(ax,a,0); wall(a,b,5.2); wall(b,bx,0)
        else:
            wall(ax,bx,0)
    # crisp parapet coping + red-and-cream Indo-Saracenic cornice band all round
    n = len(pts)
    poly = pts[::-1] if sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n)) > 0 else pts
    for i in range(n):
        (ax, az), (bx, bz) = poly[i], poly[(i + 1) % n]
        L = math.hypot(bx - ax, bz - az); nx, nz = (bz - az) / L, -(bx - ax) / L
        o = 0.14
        quad('terracotta_red', [(ax + nx * o, H - 0.55, az + nz * o), (bx + nx * o, H - 0.55, bz + nz * o), (bx + nx * o, H - 0.15, bz + nz * o), (ax + nx * o, H - 0.15, az + nz * o)])
        quad('porch_cream', [(ax + nx * o, H, az + nz * o), (bx + nx * o, H, bz + nz * o), (bx + nx * o, H + 0.42, bz + nz * o), (ax + nx * o, H + 0.42, az + nz * o)])
        quad('porch_cream', [(ax + nx * o, H + 0.42, az + nz * o), (bx + nx * o, H + 0.42, bz + nz * o), (bx - nx * 0.25, H + 0.42, bz - nz * 0.25), (ax - nx * 0.25, H + 0.42, az - nz * 0.25)])
        quad('terracotta_red', [(ax + nx * o, H - 0.15, az + nz * o), (ax, H - 0.15, az), (bx, H - 0.15, bz), (bx + nx * o, H - 0.15, bz + nz * o)])

    # local helper: position along the long front, s metres from its west (left, low-x) end... front runs along x
    ang = math.atan2(-(fb.z - fa.z), fb.x - fa.x) if fb.x > fa.x else math.atan2(-(fa.z - fb.z), fa.x - fb.x)
    left = fa if fa.x < fb.x else fb

    def along(s, out=0.0):
        """point on the long front s metres from its left end, pushed `out` metres outward (+z-ish)"""
        c, sn = math.cos(ang), math.sin(ang)
        return (left.x + s * c + out * sn, left.z - s * sn + out * c)

    flen = (fb - fa).length
    # everything on the front is authored in a 'front frame' (u along, w outward) and mapped with along()
    c0, s0 = math.cos(ang), math.sin(ang)

    def FP(u, y, w):
        x, z = along(u, w)
        return (x, y, z)

    def fquad(mat, u0, u1, y0, y1, w, uvs=None):
        quad(mat, [FP(u0, y0, w), FP(u1, y0, w), FP(u1, y1, w), FP(u0, y1, w)], uvs)

    def fbox(mat, u0, u1, y0, y1, w0, w1, skip=''):
        P = [FP(u0, 0, w1), FP(u1, 0, w1), FP(u1, 0, w0), FP(u0, 0, w0)]
        cx = sum(p[0] for p in P) / 4; cz = sum(p[2] for p in P) / 4
        obox(mat, cx, cz, ang, (u1 - u0) / 2, (w1 - w0) / 2, y0, y1, skip)

    def fdecal(key, u, y, w, wd, ht, atlas='station', mat='decal_station', flip=False):
        quad(mat, [FP(u - wd / 2, y - ht / 2, w), FP(u + wd / 2, y - ht / 2, w), FP(u + wd / 2, y + ht / 2, w), FP(u - wd / 2, y + ht / 2, w)], atlas_uv(atlas, key, flip))

    # s runs from the east end (left, seen from the forecourt) to the corner where the west block juts forward.
    # The entrance tower stands opposite Mahavir Mandir (temple centre projects to local x ~ -2).
    TU = -2.0 - left.x
    # ---- murals (gold on white), as on the 2018-19 facade: left of the tower Bodhi tree, Buddha, heritage panel;
    # right of it a second Bodhi tree and the sun-ray spiral on the corner
    fdecal('bodhiB', TU + 22.0, 5.8, 0.03, 24, 11.4)
    fdecal('spiral', flen - 5.2, 5.6, 0.03, 9.6, 11.0)
    fdecal('bodhiA', TU - 23.5, 5.8, 0.03, 24, 11.4)
    fdecal('buddha', TU - 40.0, 5.6, 0.03, 8.8, 10.8)
    fdecal('heritage', TU - 58.0, 5.7, 0.03, 24, 11.2)
    fdecal('bodhiB', TU - 80.0, 5.6, 0.03, 20, 10, flip=True)
    # A continuous mural field with low recessed bays, no bands across the trees.
    for u in range(5, int(flen)-5, 9):
        if abs(u-TU) < 14:
            continue
        fbox('steel_frame', u-1.55, u+1.55, 0, 2.94, 0, .09)
        fquad('interior_dark', u-1.43, u+1.43, 0, 2.83, .11)
        fbox('porch_cream', u-1.75, u+1.75, 2.94, 3.12, 0, .7)
        if not lod:
            for offset in (-.7,0,.7):
                fbox('steel_frame', u+offset-.035, u+offset+.035, 0, 2.85, .11, .17)
    fdecal('gate1', TU-40, 3.85, .16, 3.6, .9)
    # Continue window reveals along the return wing facing the drop-off.
    for z in range(-15,32,5):
        for y in (1.1,5.8):
            x = pts[0][0] if z > -4 else pts[3][0]
            for a,b,mat in ((-.19,.04,'steel_frame'),(-.23,-.19,'concourse_glass')):
                inset = .11 if mat == 'concourse_glass' else 0
                box(mat,x+a,x+b,y+inset,y+2.45-inset,z-1.56+inset,z+1.56-inset)
            box('porch_cream',x-.7,x+.02,y+2.45,y+2.61,z-1.72,z+1.72)
    # Patterned white central screen and railway crest (Patna_junction.jpg).
    TW, TH, TD = 19.4, 15.6, 1.6
    fbox('jali', TU-TW/2, TU+TW/2, 5.2, TH, -.5, TD)
    for side in (-1,1):
        u = TU+side*(TW/2+4)/2
        fbox('jali', u-(TW/2-4)/2, u+(TW/2-4)/2, 0, 5.2, -.5, TD)
    R = 4.8; segs = 18
    for k in range(segs):
        a0, a1 = math.pi * k / segs, math.pi * (k + 1) / segs
        p0, p1 = (TU - math.cos(a0) * R, TH + math.sin(a0) * R), (TU - math.cos(a1) * R, TH + math.sin(a1) * R)
        quad('jali', [FP(TU, TH, TD), FP(p0[0], p0[1], TD), FP(p1[0], p1[1], TD)][::-1])
        quad('jali', [FP(TU, TH, -0.5), FP(p1[0], p1[1], -0.5), FP(p0[0], p0[1], -0.5)][::-1])
        quad('jali', [FP(p0[0], p0[1], TD), FP(p0[0], p0[1], -0.5), FP(p1[0], p1[1], -0.5), FP(p1[0], p1[1], TD)][::-1])
    fdecal('emblem', TU, TH+.35, TD+.06, 5.1, 5.1)
    fbox('steel_dark', TU-4.3, TU+4.3, 7.1, 11.55, TD, TD+.35)
    fdecal('led', TU, 9.32, TD+.38, 8.15, 4.1, mat='screen')
    for side in (-1,1):
        u = TU + side*7.15
        for du in (-1.8,1.8):
            fbox('steel_frame', u+du-.06, u+du+.06, TH, TH+2.25, .26, .38)
        for j,key in enumerate(('signHi',) if side < 0 else ('signUr','signEn')):
            y = TH+1.02+j*1.21
            fbox('steel_frame',u-2.55,u+2.55,y-.59,y+.59,.38,.48)
            fdecal(key,u,y,.51,5.06,1.14,mat='sign_lit')
    # ---- porch: three arches, cream with brown dado (2024 repaint), single storey, interior hall behind
    PW, PD, PH = 21.0, 7.5, 5.6
    p0u, p1u = TU - PW / 2, TU + PW / 2
    w0, w1 = TD, TD + PD
    arches = [(TU, 5.4, 2.6), (TU - 6.9, 3.8, 2.4), (TU + 6.9, 3.8, 2.4)]
    # front arched wall in front frame -> build in a temporary local frame then map: write a mapper
    def mapq(mat, q, uvs=None):
        quad(mat, [FP(p[0], p[1], p[2]) for p in q], uvs)
    # front face (w = w1) arched
    tmp = Mesh(); keep = MESHES.get('porch_cream')
    MESHES['__tmp'] = tmp
    arch_wall('__tmp', p0u, p1u, PH, w1, arches, depth=0.6, inner_mat='__tmp')
    MESHES.pop('__tmp')
    for f, uv in zip(tmp.f, tmp.uv):
        q = [tmp.v[i] for i in f]
        mapq('porch_cream', q)
    # sides and roof of the porch
    fquad('porch_cream', p0u, p0u, 0, PH, 0)   # placeholder no-op (zero width)
    quad('porch_cream', [FP(p0u, 0, w0), FP(p0u, 0, w1 - 0.6), FP(p0u, PH, w1 - 0.6), FP(p0u, PH, w0)][::-1])
    quad('porch_cream', [FP(p1u, 0, w0), FP(p1u, 0, w1 - 0.6), FP(p1u, PH, w1 - 0.6), FP(p1u, PH, w0)])
    fbox('porch_cream', p0u - 0.3, p1u + 0.3, PH, PH + 0.45, w0, w1 + 0.3)          # roof slab with drip edge
    fbox('porch_cream', p0u - 0.3, p1u + 0.3, PH + 0.45, PH + 1.2, w1 + 0.05, w1 + 0.3)   # parapet front
    fbox('porch_cream', p0u - 0.3, p0u, PH + 0.45, PH + 1.2, w0, w1 + 0.3)
    fbox('porch_cream', p1u, p1u + 0.3, PH + 0.45, PH + 1.2, w0, w1 + 0.3)
    # Projecting hipped shades on the three entrance bays.
    for xc,w,hs in arches:
        for side in (-1,1):
            u = xc + side*(w/2+.44)
            fbox('porch_cream',u-.44,u+.44,0,PH,w1,w1+.22)
            fbox('brown_paint',u-.46,u+.46,0,1.17,w1,w1+.25)
            if not lod:
                fdecal('poster',u,2.35,w1+.26,.8,.44)
        span = w/2+1.18
        y = PH + (1.34 if xc == TU else .18)
        fbox('porch_cream',xc-span,xc+span,y-.24,y,w1-.1,w1+1.2)
        corners = [(xc-span,w1+1.2),(xc+span,w1+1.2),(xc+span,w1-2.8),(xc-span,w1-2.8)]
        for (a,b),(d,e) in zip(corners,corners[1:]+corners[:1]):
            quad('plaster_white',[FP(a,y,b),FP(d,y,e),FP(xc+(d-xc)*.64,y+.86,e+(w1-.8-e)*.48),FP(xc+(a-xc)*.64,y+.86,b+(w1-.8-b)*.48)])
        fbox('porch_cream',xc-span*.64,xc+span*.64,y+.84,y+.93,w1-1.85,w1+.25)
    fdecal('board1861', TU, PH+.52, w1+.34, 4.6, .82, mat='sign_lit')
    fdecal('tickets', TU+6.9, PH-.64, w1+.04, 3.2, .8)
    fdecal('gate1', TU-6.9, PH-.64, w1+.04, 3.2, .8)
    # Continue the walkable ramp to platform level behind the arch.
    for side in (-1,1):
        u = TU+side*4.1
        fbox('interior_wall',u-.1,u+.1,0,5.21,-14.2,w0)
        fbox('marble_cream',u-.12,u+.12,1.3,1.49,-14.2,w0)
    fbox('ceiling',TU-4,TU+4,5.18,5.25,-14.2,w0)
    for q in (-12,-8,-4,0):
        fbox('lamp',TU-1.3,TU+1.3,5.12,5.18,q,q+.24)
    for a,b,y,h in ((-14.2,0,1.12,1.12),(0,8.9,1.12,.05)):
        quad('stone_floor',[FP(TU-4,y,a),FP(TU-4,h,b),FP(TU+4,h,b),FP(TU+4,y,a)])
    # interior booking hall inside the porch: floor, ceiling, back wall with counters, lights
    if lod == 0:
        for a,b in ((p0u,TU-4),(TU+4,p1u)):
            fquad('interior_wall',a,b,0,PH,w0+.02)
            fbox('stone_floor',a,b,0,.05,w0,w1-.6,skip='-y')
        # inner side walls
        quad('interior_wall', [FP(p0u + 0.12, 0, w1 - 0.6), FP(p0u + 0.12, 0, w0), FP(p0u + 0.12, PH, w0), FP(p0u + 0.12, PH, w1 - 0.6)])
        quad('interior_wall', [FP(p1u - 0.12, 0, w0), FP(p1u - 0.12, 0, w1 - 0.6), FP(p1u - 0.12, PH, w1 - 0.6), FP(p1u - 0.12, PH, w0)])
        # ticket windows + counter
        for k in (0,5):
            u = p0u + 2.5 + k * 3.2
            fbox('counter_wood', u - 1.2, u + 1.2, 0, 1.05, w0 + 0.02, w0 + 0.7)
            fquad('window_lit', u - 0.8, u + 0.8, 1.15, 2.2, w0 + 0.04)
            fdecal('tickets' if k % 2 else 'resv', u, 2.65, w0 + 0.05, 2.2, 0.55)
    for a,b in ((-1,TU-4),(TU+4,flen+1)):
        fbox('concrete',a,b,0,.18,0,3)
        fbox('kerb',a,b,0,.2,3,3.25)
    # ---- 100+ ft national flag mast in front of the porch (left of the entrance, as in the photos)
    MU, MW = TU - 2.0, w1 + 14.0
    mx, mz = along(MU, MW)
    cyl('steel_white', mx, mz, 0, 1.0, 2.2, 2.2, seg=8)          # podium
    cyl('steel_white', mx, mz, 1.0, 1.4, 1.6, 1.6, seg=8)
    cyl('steel_white', mx, mz, 1.4, 34.0, 0.42, 0.16, seg=12)
    cyl('steel_white', mx, mz, 34.0, 34.4, 0.38, 0.38, seg=10)
    global FLAG_AT
    FLAG_AT = (mx, mz)
    flagmesh(mx, mz, 33.6, 9.0, 6.0, ang)
    # ---- roof: solar arrays, water tanks, stair rooms, AC units
    if lod == 0:
        for (u0, u1) in ((2, TU - 10), (TU + 10, flen - 2)):
            for row in range(3):
                w = -2.0 - row * 3.4
                u = u0
                while u < u1 - 4:
                    sx, sz = along(u, w)
                    ex, ez = along(min(u + 12, u1), w)
                    p = [(sx, H + 0.7, sz), (ex, H + 0.7, ez)]
                    tx, tz = math.sin(ang) * 1.0, math.cos(ang) * 1.0
                    quad('solar', [(sx, H + 0.55, sz), (ex, H + 0.55, ez), (ex - tx * 2.0, H + 1.35, ez - tz * 2.0), (sx - tx * 2.0, H + 1.35, sz - tz * 2.0)][::-1],
                         [(0, 0), ((min(u + 12, u1) - u) / 2, 0), ((min(u + 12, u1) - u) / 2, 1), (0, 1)])
                    u += 12.5
        # west block: arrays over its whole roof (it reads as solar from the satellite)
        for gx in range(-110, -60, 4):
            for gz in range(-24, 22, 6):
                pass
        for i, (u, w) in enumerate(((TU + 30, -6), (TU + 72, -8), (12, -7))):
            cx, cz = along(u, w)
            cyl('plastic_black', cx, cz, H, H + 1.6, 0.85, seg=12)
            cyl('plastic_black', cx + 2.1, cz, H, H + 1.6, 0.85, seg=12)
        fbox('plaster_grey', TU - 6, TU + 6, H, H + 3.2, -9, -3)
    pc = along(TU, (w0 + w1) / 2 + 0.15)
    tc = along(TU, (TD - 0.5) / 2)
    COLL['station'] = [{'pts': [[round(a, 2), round(b, 2)] for a, b in pts]},
                       {'x': round(pc[0], 2), 'z': round(pc[1], 2), 'hw': round(PW / 2 + 0.3, 2), 'hl': round((PD + 0.3) / 2, 2), 'yaw': round(ang, 4), 'y1': PH + 1.2},
                       {'x': round(tc[0], 2), 'z': round(tc[1], 2), 'hw': TW / 2, 'hl': (TD + 0.5) / 2, 'yaw': round(ang, 4)},
                       {'x': round(mx, 2), 'z': round(mz, 2), 'r': 2.2, 'y1': 1.4}]
    return F


FLAG_AT = (0, 0)
FLAGINFO = {}
COLL = {}


def flagmesh(mx, mz, top, w, h, ang):
    """tricolour on a subdivided sheet (animated in the loader); hoist at the mast, flying along +u"""
    nx, ny = 12, 6
    c, s = math.cos(ang), math.sin(ang)
    for i in range(nx):
        for j in range(ny):
            def P(a, b):
                u = a / nx * w; y = top - h + b / ny * h
                wave = math.sin(a / nx * 5.0) * 0.35 * (a / nx)
                return (mx + 0.4 * c + u * c + wave * s, y, mz - 0.4 * s - u * s + wave * c)
            quad('flag', [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)], [(i / nx, j / ny), ((i + 1) / nx, j / ny), ((i + 1) / nx, (j + 1) / ny), (i / nx, (j + 1) / ny)])
    FLAGINFO['station'] = {'mast': [mx, mz], 'top': top, 'w': w, 'h': h}


# ------------------------------------------------------------------ MAHAVIR MANDIR
def build_temple(lod):
    F = frame(TEMPLE_OSM, 88.6)       # entrance faces east, onto the station forecourt
    pts = F['pts']
    hx = F['hw']; hz = F['hl']        # half sizes: x (north-south) ~26.5, z ~9.3
    SCALE.update({'marble': 1.2, 'marble_cream': 1.2, 'maroon': 2.0, 'shikhara_white': 2.0, 'concrete': 2.5, 'plaster_white': 3.0})
    PL = 1.05                         # plinth height (six steps)
    box('concrete', -hx, hx, 0, PL, -hz, hz)
    # south base block under the big shikhara (Dholpur sandstone ashlar + dark granite balcony pillars, ref_3.jpg)
    BH = 9.0
    xs0, xs1 = -hx, -4.5
    box('marble_cream', xs0, xs1, PL, PL + 4.6, -hz + 0.7, hz - 0.7)                    # ground floor (recessed)
    box('marble', xs0 - 0.22, xs1 + 0.22, PL + 4.6, PL + 5.15, -hz - 0.05, hz + 0.05)   # first-floor balcony ledge (where 'महावीर मन्दिर, पटना' plaque sits)
    box('interior_dark', xs0 + 0.6, xs1 - 0.6, PL + 5.15, BH - 0.85, -hz + 1.4, hz - 1.4) # shaded open upper mandapa interior
    box('marble', xs0 - 0.32, xs1 + 0.32, BH - 0.85, BH + 0.05, -hz - 0.14, hz + 0.14)  # Doha plaque cornice frieze
    # ground-floor colonnade on the east front (dark granite & sandstone)
    for k in range(9):
        x = xs0 + 1.0 + k * (xs1 - xs0 - 2) / 8
        if abs(x + 16) < 2.3: continue
        box('granite', x - 0.32, x + 0.32, PL, PL + 4.6, hz - 0.5, hz + 0.06)
    # upper-floor open balcony granite columns + low parapet wall (ref_3.jpg)
    for k in range(7):
        x = xs0 + 1.5 + k * (xs1 - xs0 - 3) / 6
        box('granite', x - 0.36, x + 0.36, PL + 5.15, BH - 0.85, hz - 0.25, hz + 0.08)
    for k in range(6):
        x0 = xs0 + 1.5 + k * (xs1 - xs0 - 3) / 6 + 0.36; x1 = xs0 + 1.5 + (k + 1) * (xs1 - xs0 - 3) / 6 - 0.36
        quad('decal_temple', [(x0, PL + 5.15, hz - 0.06), (x1, PL + 5.15, hz - 0.06), (x1, PL + 6.25, hz - 0.06), (x0, PL + 6.25, hz - 0.06)], atlas_uv('temple', 'jaali'))
        quad('window_lit_warm', [(x0, PL + 6.25, hz - 0.45), (x1, PL + 6.25, hz - 0.45), (x1, BH - 1.05, hz - 0.45), (x0, BH - 1.05, hz - 0.45)])
    # authentic curved plaque 'महावीर बिनवउँ हनुमाना...' above + 'महावीर मन्दिर, पटना' on balcony wall (ref_3.jpg)
    quad('decal_temple', [(xs0 + 0.4, BH - 0.78, hz + 0.16), (xs1 - 0.4, BH - 0.78, hz + 0.16), (xs1 - 0.4, BH - 0.06, hz + 0.16), (xs0 + 0.4, BH - 0.06, hz + 0.16)], atlas_uv('temple', 'bandHi'))
    quad('decal_temple', [(xs0 + 4.0, PL + 4.62, hz + 0.07), (xs1 - 4.0, PL + 4.62, hz + 0.07), (xs1 - 4.0, PL + 5.14, hz + 0.07), (xs0 + 4.0, PL + 5.14, hz + 0.07)], atlas_uv('temple', 'name'))
    # The side facing the station is a second public facade. Carry the
    # balcony around the corner with dark granite piers and recessed bays.
    for k in range(7):
        z = -hz+1.15+k*(2*hz-2.3)/6
        for y0,y1 in ((PL,PL+4.6),(PL+5.15,BH-.85)):
            box('granite',xs0-.09,xs0+1.48,y0,y1,z-.25,z+.25)
            if not lod:
                box('marble_cream',xs0-.14,xs0+.22,y1-.23,y1,z-.32,z+.32)
        if k == 6:
            continue
        za,zb = z+.26,z+(2*hz-2.3)/6-.26
        box('marble_cream',xs0-.03,xs0+.31,PL+5.15,PL+5.66,za,zb)
        if not lod:
            box('steel_dark',xs0-.04,xs0+.08,PL+5.96,PL+6.02,za,zb)
            for j in range(1,8):
                q=za+(zb-za)*j/8
                box('steel_dark',xs0,xs0+.05,PL+5.66,PL+5.96,q-.02,q+.02)
            box('granite',xs0-.025,xs0+.1,PL+.03,PL+.42,za,zb)
    sx = xs0-.348
    quad('decal_temple', [(sx,BH-.78,-7.4),(sx,BH-.78,7.4),(sx,BH-.06,7.4),(sx,BH-.06,-7.4)],atlas_uv('temple','bandHi'))
    # north block: newer three-storey annexe (dharamshala/offices) with recessed dark window frames & parapet
    xn0, xn1 = -4.5, hx
    box('plaster_cream', xn0, xn1, PL, BH + 1.4, -hz + 0.2, hz - 0.2)
    box('marble', xn0, xn1 + 0.2, BH + 1.4, BH + 1.9, -hz, hz)
    # rooftop parapet walls around north block
    for side in (-1, 1):
        box('marble', xn0, xn1 + 0.1, BH + 1.9, BH + 2.75, side * (hz - 0.15) - 0.15, side * (hz - 0.15) + 0.15)
    box('marble', xn1 - 0.2, xn1 + 0.1, BH + 1.9, BH + 2.75, -hz, hz)
    for side in (-1, 1):
        z = side * (hz - .15)
        box('terracotta_red', xn0, xn1 + .15, BH + 2.69, BH + 2.82, z - .19, z + .19)
    box('terracotta_red', xn1 - .24, xn1 + .15, BH + 2.69, BH + 2.82, -hz - .04, hz + .04)
    for fl in range(3):
        y = PL + 1.0 + fl * 3.4
        for k in range(int((xn1 - xn0 - 2) / 2.6)):
            x = xn0 + 2.0 + k * 2.6
            if x > xn1 - 1.5:
                break
            box('steel_dark', x - 0.72, x + 0.72, y - 0.04, y + 1.72, hz - 0.22, hz - 0.10)
            quad('window_lit_warm', [(x - 0.58, y + 0.04, hz - 0.09), (x + 0.58, y + 0.04, hz - 0.09), (x + 0.58, y + 1.60, hz - 0.09), (x - 0.58, y + 1.60, hz - 0.09)])
            box('marble', x - 0.80, x + 0.80, y - 0.14, y - 0.02, hz - 0.2, hz + 0.08)
            box('marble', x - 0.80, x + 0.80, y + 1.72, y + 1.84, hz - 0.2, hz + 0.08)
            if not lod:
                box('granite',x-.032,x+.032,y,y+1.68,hz-.08,hz-.035)
                box('granite',x-.65,x+.65,y+1.26,y+1.32,hz-.08,hz-.035)
                box('marble_cream',x-.88,x+.88,y+1.84,y+1.93,hz-.17,hz+.36)
    # west (back) faces: annexe windows with recessed dark frames and upper jaali panels
    for fl in range(3):
        y = PL + 1.0 + fl * 3.4
        for k in range(int((xn1 - xn0 - 2) / 2.6)):
            x = xn0 + 2.0 + k * 2.6
            if x > xn1 - 1.5:
                break
            box('steel_dark', x - 0.72, x + 0.72, y - 0.04, y + 1.72, -hz + 0.10, -hz + 0.22)
            quad('window_lit_warm', [(x + 0.58, y + 0.04, -hz + 0.09), (x - 0.58, y + 0.04, -hz + 0.09), (x - 0.58, y + 1.60, -hz + 0.09), (x + 0.58, y + 1.60, -hz + 0.09)])
            box('marble', x - 0.80, x + 0.80, y - 0.14, y - 0.02, -hz - 0.08, -hz + 0.2)
            box('marble', x - 0.80, x + 0.80, y + 1.72, y + 1.84, -hz - 0.08, -hz + 0.2)
    for k in range(6):
        x0 = xs0 + 1.5 + k * (xs1 - xs0 - 3) / 6 + 0.35; x1 = xs0 + 1.5 + (k + 1) * (xs1 - xs0 - 3) / 6 - 0.35
        quad('decal_temple', [(x1, PL + 5.6, -hz + 0.28), (x0, PL + 5.6, -hz + 0.28), (x0, BH - 1.0, -hz + 0.28), (x1, BH - 1.0, -hz + 0.28)], atlas_uv('temple', 'jaali'))
        box('steel_dark', x0, x1, PL + 1.15, PL + 3.45, -hz + 0.52, -hz + 0.62)
        quad('window_glass', [(x1 - 0.08, PL + 1.25, -hz + 0.50), (x0 + 0.08, PL + 1.25, -hz + 0.50), (x0 + 0.08, PL + 3.35, -hz + 0.50), (x1 - 0.08, PL + 3.35, -hz + 0.50)])
    # roof terrace slab + parapet over the south block
    box('marble', xs0, xs1, BH, BH + 0.25, -hz + 0.1, hz - 0.1)
    for side in (-1, 1):
        box('marble', xs0, xs1, BH + 0.25, BH + 1.15, side * (hz - 0.1) - 0.15, side * (hz - 0.1) + 0.15)
    box('marble', xs0, xs0 + 0.3, BH + 0.25, BH + 1.15, -hz, hz)
    for side in (-1, 1):
        z = side * (hz - .10)
        box('terracotta_red', xs0 - .05, xs1 + .05, BH + 1.11, BH + 1.26, z - .19, z + .19)
    box('terracotta_red', xs0 - .05, xs0 + .34, BH + 1.11, BH + 1.26, -hz - .02, hz + .02)

    # Square setbacks, red fascia above the pale ledges and a short top drum.
    # Reference: Bihar Tourism Ready Reckoner, p.86, and the 2025 Ram Navami
    # side view on Wikimedia Commons. Dimensions are fitted to the mapped site.
    def shikhara(cx, cz, width, tiers, pitch, y, large):
        def course(mat, half, y0, y1):
            box(mat, cx-half, cx+half, y0, y1, cz-half, cz+half, skip='-y')
        # Recessed gallery below the first red course
        course('interior_dark', width*.39, y, y+1.46)
        for side in (-1, 1):
            for j in range(-2, 3):
                a, b = j*width*.21, side*width*.44
                for x, z in ((a,b),(b,a)):
                    box('granite', cx+x-.19,cx+x+.19,y,y+1.46,cz+z-.19,cz+z+.19)
        y += 1.46
        for i in range(tiers):
            half = (width - (width - (3.85 if large else 3.1)) * i/(tiers-1))*.5
            if i:
                # Each band belongs to the foot of the next step, leaving a
                # broad red plinth and a red (not white) final course.
                trim = ('rose_stone','warm_stone','violet_stone','rose_stone','warm_stone','rose_stone','warm_stone','violet_stone')[i-1]
                course(trim, half+.23, y, y+pitch*.235)
                if not lod:
                    course('marble_cream', half+.25, y+pitch*.235, y+pitch*.28)
            course('maroon', half, y+pitch*(.28 if i and not lod else .235 if i else 0), y+pitch)
            if not lod:
                course('terracotta_red', half+.075, y+pitch*.925, y+pitch*.99)
                for sign in (-1,1):
                    for edge in (-1,1):
                        x,z = cx+sign*(half-.14),cz+edge*(half-.14)
                        box('terracotta_red',x-.18,x+.18,y+pitch*.29,y+pitch*.925,z-.18,z+.18)
            y += pitch
        # Square cap, ribbed lotus base and diminishing brass kalash rings.
        course('maroon', half*.83, y, y+.28)
        cyl('marble_cream',cx,cz,y+.28,y+.50,half*.82,half*.58,seg=16)
        cyl('gold',cx,cz,y+.50,y+3.65,.43,.065,seg=12)
        for i in range(7):
            radius = .63 - i*.075
            yb = y+.52+i*.41
            cyl('gold',cx,cz,yb,yb+.16,radius*.72,radius,seg=16)
            cyl('gold',cx,cz,yb+.16,yb+.38,radius,radius*.56,seg=16)
        dome('gold', cx,cz,y+3.5,.16,.28,seg=10,rings=4)
        cyl('steel',cx,cz,y+3.72,y+5.7 if large else y+4.1,.042,.028,seg=8)
        if large:
            flag_tri(cx,cz,y+5.68,2.55,1.35,'big')
        return y+2.1

    top_big = shikhara(-15.5, 0, 17.5, 9, 3.02, BH+.25, True)
    top_small = shikhara(.5, -.5, 13.1, 6, 2.67, BH+1.9, False)
    # Diagonal night string-light festoon between big and small shikhara peaks (visible in ref_3.jpg & ref_4.jpg)
    for k in range(10):
        t = (k + 0.5) / 10
        fx = -15.5 + t * 16.0
        fz = -0.5 * t
        fy = (top_big + 1.6) * (1 - t) + (top_small + 1.6) * t - 2.4 * t * (1 - t)
        box('led_yellow', fx - 0.08, fx + 0.08, fy - 0.08, fy + 0.08, fz - 0.08, fz + 0.08)
    # chhatri pavilion on the north-east of the roof
    cx, cz = 11.5, 5.0; y0 = BH + 1.9
    box('marble', cx - 2.4, cx + 2.4, y0, y0 + 0.4, cz - 2.4, cz + 2.4)
    for k in range(8):
        a = k / 8 * TAU
        cyl('marble', cx + math.cos(a) * 1.9, cz + math.sin(a) * 1.9, y0 + 0.4, y0 + 3.0, 0.14, seg=8, cap=False)
    cyl('shikhara_white', cx, cz, y0 + 3.0, y0 + 3.35, 2.6, 2.6, seg=16)
    cyl('maroon', cx, cz, y0 + 3.35, y0 + 3.9, 2.3, 1.9, seg=16)
    dome('shikhara_white', cx, cz, y0 + 3.9, 1.8, 1.6, seg=16, rings=5, bulb=0.15)
    cyl('gold', cx, cz, y0 + 5.5, y0 + 6.4, 0.18, 0.02, seg=8)
    flag_tri(cx, cz, y0 + 7.2, 1.6, 1.0, 'chhatri')
    cyl('steel', cx, cz, y0 + 5.5, y0 + 7.3, 0.04, seg=6, cap=False)

    # ---- ornate arched entrance gate on the east, in front of the big shikhara
    gx = -16.0
    for k in range(6):
        box('marble', gx - 3.6, gx + 3.6, k * PL / 6, (k + 1) * PL / 6, hz + (6 - k) * 0.34 - 0.34, hz + (6 - k) * 0.34)
    gz0, gz1 = hz, hz + 2.6
    for side in (-1, 1):
        px = gx + side * 2.9
        box('marble', px - 0.55, px + 0.55, PL, PL + 0.55, gz0 - 0.1, gz1 + 0.15)           # moulded pillar base
        box('marble', px - 0.44, px + 0.44, PL + 0.55, PL + 4.55, gz0, gz1)                 # carved shaft
        box('maroon', px - 0.52, px + 0.52, PL + 4.55, PL + 5.05, gz0 - 0.05, gz1 + 0.1)    # vermilion capital
        # golden kalash finials on gate corners
        cyl('gold', px, gz1 + 0.05, PL + 5.75, PL + 6.1, 0.16, 0.24, seg=10)
        dome('gold', px, gz1 + 0.05, PL + 6.1, 0.24, 0.4, seg=10, rings=4, bulb=0.25)
        cyl('gold', px, gz1 + 0.05, PL + 6.5, PL + 7.1, 0.06, 0.01, seg=8)
    box('marble', gx - 3.7, gx + 3.7, PL + 5.05, PL + 5.75, gz0, gz1 + 0.24)
    # cusped / scalloped Hindu temple arch inside the portal opening
    seg = 18; R0 = 3.7
    for k in range(seg):
        a0, a1 = math.pi * k / seg, math.pi * (k + 1) / seg
        p0 = (gx - math.cos(a0) * R0, PL + 5.75 + math.sin(a0) * R0 * 0.80)
        p1 = (gx - math.cos(a1) * R0, PL + 5.75 + math.sin(a1) * R0 * 0.80)
        quad('marble', [(p0[0], p0[1], gz1 + 0.24), (p1[0], p1[1], gz1 + 0.24), (p1[0], p1[1], gz0), (p0[0], p0[1], gz0)][::-1])
        quad('maroon', [(gx, PL + 5.75, gz1 + 0.25), (p1[0], p1[1], gz1 + 0.25), (p0[0], p0[1], gz1 + 0.25)])
        # The light stone archivolt stands proud of the red tympanum.
        for r, band, mat in ((R0, .19, 'marble_cream'), (R0-.29, .085, 'gold')):
            quad(mat, [(gx-math.cos(a)*radius, PL+5.75+math.sin(a)*radius*.8, gz1+.305)
                       for a,radius in ((a0,r),(a0,r-band),(a1,r-band),(a1,r))])
    # inner decorative cusped arch ribs
    for k in range(12):
        a0, a1 = math.pi * k / 12, math.pi * (k + 1) / 12
        r_in = 2.45 - 0.14 * abs(math.sin(a0 * 5.0))
        r_in2 = 2.45 - 0.14 * abs(math.sin(a1 * 5.0))
        q0 = (gx - math.cos(a0) * r_in, PL + 2.55 + math.sin(a0) * r_in)
        q1 = (gx - math.cos(a1) * r_in2, PL + 2.55 + math.sin(a1) * r_in2)
        quad('maroon', [(q0[0], q0[1], gz1 + 0.04), (q1[0], q1[1], gz1 + 0.04), (q1[0], PL + 5.05, gz1 + 0.04), (q0[0], PL + 5.05, gz1 + 0.04)])
    # crown kalash above portal arch
    cyl('gold', gx, gz1 + 0.05, PL + 8.65, PL + 9.0, 0.20, 0.30, seg=10)
    dome('gold', gx, gz1 + 0.05, PL + 9.0, 0.30, 0.5, seg=10, rings=4, bulb=0.25)
    cyl('gold', gx, gz1 + 0.05, PL + 9.5, PL + 10.2, 0.08, 0.015, seg=8)
    quad('decal_temple', [(gx - 0.95, PL + 5.95, gz1 + 0.27), (gx + 0.95, PL + 5.95, gz1 + 0.27), (gx + 0.95, PL + 7.55, gz1 + 0.27), (gx - 0.95, PL + 7.55, gz1 + 0.27)], atlas_uv('temple', 'om'))
    quad('decal_temple', [(gx - 3.45, PL + 5.10, gz1 + 0.26), (gx + 3.45, PL + 5.10, gz1 + 0.26), (gx + 3.45, PL + 5.68, gz1 + 0.26), (gx - 3.45, PL + 5.68, gz1 + 0.26)], atlas_uv('temple', 'name'))
    # iron gates (open leaves) and the sanctum glimpse
    # Open grille leaves, turned back against the two jambs.
    for side in (-1,1):
        x = gx+side*2.24
        for y in (PL+.08,PL+1.2,PL+3.45):
            box('iron',x-.055,x+.055,y,y+.085,gz1-1.88,gz1-.02)
        for i in range(9):
            z=gz1-.06-i*.22
            cyl('iron',x,z,PL,PL+3.55,.032,seg=6)
            if not lod:
                cyl('gold',x,z,PL+3.55,PL+3.72,.07,.006,seg=6)
    quad('interior_glow', [(gx - 2.3, PL, hz - 0.58), (gx + 2.3, PL, hz - 0.58), (gx + 2.3, PL + 4.4, hz - 0.58), (gx - 2.3, PL + 4.4, hz - 0.58)])
    quad('decal_temple', [(gx - 0.9, PL + 0.6, hz - 0.55), (gx + 0.9, PL + 0.6, hz - 0.55), (gx + 0.9, PL + 2.9, hz - 0.55), (gx - 0.9, PL + 2.9, hz - 0.55)], atlas_uv('temple', 'hanuman'))
    # yellow-and-orange striped festival entry canopy awning extending out over the steps (ref_4.jpg)
    if lod == 0:
        quad('decal_temple', [(gx - 4.4, 3.3, gz1 + 4.2), (gx + 4.4, 3.3, gz1 + 4.2), (gx + 4.4, 4.4, gz1 + 0.15), (gx - 4.4, 4.4, gz1 + 0.15)], atlas_uv('temple', 'canopy'))
        quad('decal_temple', [(gx + 4.4, 3.3, gz1 + 4.2), (gx - 4.4, 3.3, gz1 + 4.2), (gx - 4.4, 4.4, gz1 + 0.15), (gx + 4.4, 4.4, gz1 + 0.15)], atlas_uv('temple', 'canopy'))
        for spx in (gx - 4.2, gx + 4.2):
            cyl('steel', spx, gz1 + 4.1, 0, 3.35, 0.06, seg=6)
    # Outer torana, aligned with the covered walkway, with a stepped central
    # crown and paired corner shrines. Keep the stair axis free of pillars.
    gate = gz1+4.2
    for side in (-1,1):
        x = gx+side*3.55
        for y0,y1,r,mat in [(0,.55,.74,'granite'),(.55,.82,.68,'maroon'),(.82,4.68,.55,'marble'),
                            (4.68,4.95,.64,'gold'),(4.95,5.32,.76,'maroon')]:
            box(mat,x-r,x+r,y0,y1,gate-r,gate+r)
        if not lod:
            for dx in (-.38,.38):
                box('granite',x+dx-.055,x+dx+.055,.82,4.68,gate+.55,gate+.61)
    for y0,y1,w,d,mat in [(5.32,5.57,4.5,.9,'maroon'),(5.57,6.68,4.24,.8,'marble'),
                           (6.68,6.89,4.56,1,'maroon'),(6.89,7.04,4.72,1.1,'marble_cream')]:
        box(mat,gx-w,gx+w,y0,y1,gate-d,gate+d)
    decal('decal_temple','temple','name',gx,6.12,gate+.84,7.96,.96)
    for x,r,n in [(gx,2.03,7),(gx-3.42,.96,4),(gx+3.42,.96,4)]:
        y=7.04
        for j in range(n):
            a=r*(1-.83*j/n)
            box('warm_stone',x-a,x+a,y,y+.18,gate-a,gate+a)
            box('maroon',x-a+.09,x+a-.09,y+.18,y+.64,gate-a+.09,gate+a-.09)
            y+=.64
        cyl('gold',x,gate,y,y+1.12,.19,.02,seg=10)
        dome('gold',x,gate,y+.12,.27,.45,seg=10,rings=4,bulb=.22)
    if not lod:
        for j in range(-3,4):
            x = gx+j*.78
            cyl('gold',x,gate+.34,4.91,5.32,.026,seg=6)
            cyl('gold',x,gate+.34,4.65,4.91,.17,.064,seg=10)
            cyl('gold',x,gate+.34,4.58,4.66,.05,seg=8)
    # marigold garlands over the portal
    if lod == 0:
        quad('decal_temple_cut', [(gx - 3.0, PL + 4.0, gz1 + 0.25), (gx + 3.0, PL + 4.0, gz1 + 0.25), (gx + 3.0, PL + 4.9, gz1 + 0.25), (gx - 3.0, PL + 4.9, gz1 + 0.25)], atlas_uv('temple', 'garland'))
    # Ground-level stone frames and recessed metal grilles on the station side.
    for j in range(6):
        z = -hz+1.15+(j+.5)*(2*hz-2.3)/6
        box('steel_dark', xs0-.055,xs0+.01,PL+.56,PL+3.76,z-.88,z+.88)
        box('marble_cream', xs0-.19,xs0+.04,PL+3.76,PL+3.93,z-.97,z+.97)
        box('marble', xs0-.16,xs0+.04,PL+.42,PL+.56,z-.94,z+.94)
        if not lod:
            for k in range(-4,5):
                q = z+k*.18
                box('granite',xs0-.091,xs0-.065,PL+.56,PL+3.76,q-.021,q+.021)
            for y in (PL+1.1,PL+2.16,PL+3.22):
                box('granite',xs0-.108,xs0-.092,y-.04,y+.04,z-.88,z+.88)
    # roof-edge flags (saffron pennants on the parapet)
    for k, x in enumerate((xs0 + 0.5, xs1 - 0.5, xn1 - 0.5)):
        for zz in (-hz + 0.4, hz - 0.4):
            yb = BH + 1.15 if x < xs1 else BH + 1.9
            cyl('steel', x, zz, yb, yb + 3.0, 0.035, seg=6, cap=False)
            flag_tri(x, zz, yb + 2.95, 1.2, 0.8, 'p%d' % k)
    # ---- flower / prasad stalls along the east front (yellow-painted kiosks, striped awnings, marigold strings)
    if True:
        keys = ['prasad', 'naivedyam', 'phool', 'prasad', 'phool', 'naivedyam', 'shoes', 'prasad']
        xsl = [-25.0, -22.2, -9.8, -7.0, -4.2, -1.4, 1.4, 4.2]
        for i, x in enumerate(xsl):
            z0, z1 = hz + 0.8, hz + 2.9
            if lod == 0:
                box('stall_yellow', x - 1.35, x + 1.35, 0, 0.95, z0 + 0.6, z1)                          # counter
                box('stall_yellow', x - 1.35, x - 1.25, 0, 2.6, z0, z1); box('stall_yellow', x + 1.25, x + 1.35, 0, 2.6, z0, z1)
                box('stall_yellow', x - 1.35, x + 1.35, 0, 2.6, z0, z0 + 0.1)                           # back wall
                box('stall_yellow', x - 1.4, x + 1.4, 2.6, 2.75, z0, z1 + 0.1)                          # roof
                # counter goods
                quad('decal_temple', [(x - 1.2, 0.96, z1 - 0.1), (x + 1.2, 0.96, z1 - 0.1), (x + 1.2, 0.96, z0 + 0.7), (x - 1.2, 0.96, z0 + 0.7)],
                     atlas_uv('temple', 'ladoo' if keys[i] == 'naivedyam' or keys[i] == 'prasad' else 'flowers'))
                # awning (sloped, striped)
                quad('decal_temple', [(x - 1.45, 2.2, z1 + 1.0), (x + 1.45, 2.2, z1 + 1.0), (x + 1.45, 2.7, z1), (x - 1.45, 2.7, z1)], atlas_uv('temple', 'canopy'))
                quad('decal_temple', [(x + 1.45, 2.2, z1 + 1.0), (x - 1.45, 2.2, z1 + 1.0), (x - 1.45, 2.7, z1), (x + 1.45, 2.7, z1)], atlas_uv('temple', 'canopy'))
                # hanging marigold strings
                quad('decal_temple_cut', [(x - 1.3, 1.6, z1 + 0.02), (x + 1.3, 1.6, z1 + 0.02), (x + 1.3, 2.55, z1 + 0.02), (x - 1.3, 2.55, z1 + 0.02)], atlas_uv('temple', 'garland'))
                quad('stall_back', [(x - 1.24, 0.95, z0 + 0.11), (x + 1.24, 0.95, z0 + 0.11), (x + 1.24, 2.6, z0 + 0.11), (x - 1.24, 2.6, z0 + 0.11)])
                quad('lamp', [(x - 0.5, 2.58, z0 + 1.2), (x + 0.5, 2.58, z0 + 1.2), (x + 0.5, 2.58, z0 + 1.6), (x - 0.5, 2.58, z0 + 1.6)][::-1])
            else:
                box('stall_yellow', x - 1.4, x + 1.4, 0, 2.75, z0, z1)
            quad('decal_temple', [(x - 1.3, 2.78, z1 + 0.12), (x + 1.3, 2.78, z1 + 0.12), (x + 1.3, 3.4, z1 + 0.12), (x - 1.3, 3.4, z1 + 0.12)], atlas_uv('temple', keys[i]))
            box('stall_yellow', x - 1.35, x + 1.35, 2.75, 3.45, z1 + 0.02, z1 + 0.1)
    COLL['mahavir-mandir'] = [{'pts': [[round(a, 2), round(b, 2)] for a, b in pts]},
                              {'x': -23.6, 'z': round(hz+1.85,2), 'hw': 2.8, 'hl': 1.15, 'yaw': 0, 'y1': 3.5},
                              {'x': -2.8, 'z': round(hz+1.85,2), 'hw': 8.4, 'hl': 1.15, 'yaw': 0, 'y1': 3.5},
                              *[{'x': gx+side*3.55, 'z': round(gate,2), 'hw': .7, 'hl': .7, 'yaw': 0, 'y1': 5.32} for side in (-1,1)],
                              {'x': -16.0, 'z': round(hz + 1.1, 2), 'hw': 3.6, 'hl': 1.1, 'yaw': 0, 'y1': PL}]
    return F


def flag_tri(x, z, ytop, L, h, tag):
    """triangular saffron pennant flying toward +x (wind from the west), slight droop"""
    n = 6
    for i in range(n):
        t0, t1 = i / n, (i + 1) / n
        def P(t, side):
            hh = h * (1 - t) / 2
            return (x + t * L, ytop - h / 2 + side * hh - t * 0.25 * L * 0.3, z + math.sin(t * 4) * 0.12)
        quad('flag_saffron', [P(t0, -1), P(t1, -1), P(t1, 1), P(t0, 1)], [(t0, 0.15), (t1, 0.15), (t1, 0.85), (t0, 0.85)])


# ------------------------------------------------------------------ export
def make_materials(aux, lod):
    st = os.path.join(SRC, 'station_decals.png'); tp = os.path.join(SRC, 'temple_decals.png')
    T = lambda n, m: os.path.join(TEX, f'{n}_1K-JPG_{m}.jpg')
    pp, pl, cc = 'PaintedPlaster017', 'Plaster001', 'Concrete034'
    big = lod == 0
    D = {
        'plaster_white': dict(color=srgb(0xf5f2eb), rough=0.82, tex=T(pp, 'Color'), normal=T(pp, 'NormalGL') if big else None, nstrength=0.5),
        'plaster_grey': dict(color=srgb(0xdcd8cf), rough=0.82, tex=T(pp, 'Color'), normal=T(pp, 'NormalGL') if big else None, nstrength=0.5),
        'plaster_cream': dict(color=srgb(0xf7f2e6), rough=0.82, tex=T(pl, 'Color'), normal=T(pl, 'NormalGL') if big else None, nstrength=0.55),
        'terracotta_red': dict(color=srgb(0x9e3628), rough=0.82, tex=T(cc, 'Color'), normal=T(cc, 'NormalGL') if big else None, nstrength=0.65),
        'roof_concrete': dict(color=srgb(0x96928b), rough=0.90, tex=T(cc, 'Color'), normal=T(cc, 'NormalGL') if big else None),
        'concrete': dict(color=srgb(0xb8b2a8), rough=0.88, tex=T(cc, 'Color'), normal=T(cc, 'NormalGL') if big else None),
        'kerb': dict(color=srgb(0xd9d2c0), rough=0.88, tex=T(cc, 'Color')),
        'jali': dict(color=srgb(0xfffefa), rough=0.78, tex=aux['screen_stone'], normal=os.path.join(SRC, 'jali_normal.png'), nstrength=1.6),
        'porch_cream': dict(color=srgb(0xf4ead6), rough=0.80, tex=T(pl, 'Color'), normal=T(pl, 'NormalGL') if big else None, nstrength=0.5),
        'brown_paint': dict(color=srgb(0x6b3a22), rough=0.7),
        'interior_dark': dict(color=srgb(0x3b352d), rough=0.9),
        'interior_wall': dict(color=srgb(0xcfc6b2), rough=0.9, tex=T(pl, 'Color')),
        'ceiling': dict(color=srgb(0xe6e1d6), rough=0.9),
        'stone_floor': dict(tex=aux['floor'], rough=0.45),
        'counter_wood': dict(color=srgb(0x5a3a22), rough=0.6),
        'window_lit': dict(color=srgb(0x8a8f7a), rough=0.2, emit=srgb(0xffe2a8)),
        'window_lit_warm': dict(color=srgb(0x30302c), rough=0.15, emit=srgb(0xffc879)),
        'concourse_glass': dict(color=srgb(0x9fb8a2), rough=0.22, metal=0.2, emit=srgb(0xa8d6ac)),
        'window_glass': dict(color=srgb(0x2b3236), rough=0.1, metal=0.3),
        'platform_glow': dict(color=srgb(0xd9d4c2), rough=0.9, emit=srgb(0xfff1d6)),
        'interior_glow': dict(color=srgb(0x8a4a1a), rough=0.8, emit=srgb(0xffa04a)),
        'lamp': dict(color=srgb(0xffffff), rough=0.3, emit=srgb(0xfff6e0)),
        'steel_frame': dict(color=srgb(0x3b3d40), rough=0.5, metal=0.8),
        'steel_dark': dict(color=srgb(0x121314), rough=0.4, metal=0.6),
        'steel': dict(color=srgb(0x8d9196), rough=0.35, metal=1.0),
        'steel_white': dict(color=srgb(0xe8e9e8), rough=0.3, metal=0.6),
        'iron': dict(color=srgb(0x23201d), rough=0.5, metal=0.8),
        'plastic_black': dict(color=srgb(0x1b1c1d), rough=0.6),
        'solar': dict(tex=aux['solar'], rough=0.12, metal=0.4),
        'screen': dict(tex=st, rough=0.2, emit=(1, 1, 1), emit_tex=True),
        'sign_lit': dict(tex=st, rough=0.5, emit=(1, 1, 1), emit_tex=True),
        'decal_station': dict(tex=st, rough=0.8, alpha=0.5),
        'decal_temple': dict(tex=tp, rough=0.75, alpha=0.5),
        'decal_temple_cut': dict(tex=tp, rough=0.8, alpha=0.5, cull=False),
        'grime': dict(tex=aux['grime'], rough=0.95, alpha=0.0, blend=True),
        'flag': dict(tex=os.path.join(SRC, 'tricolour.png'), rough=0.7, cull=False),
        'flag_saffron': dict(color=srgb(0xff6a00), rough=0.7, cull=False),
        'marble': dict(color=srgb(0xf0e9dc), rough=0.62, tex=tp_marble(tp), normal=T(cc, 'NormalGL') if big else None, nstrength=0.42),
        'marble_cream': dict(color=srgb(0xe4d9c8), rough=0.74, tex=tp_marble(tp), normal=T(cc, 'NormalGL') if big else None, nstrength=0.38),
        'granite': dict(color=srgb(0x464a50), rough=0.48),
        'rose_stone': dict(color=srgb(0xffebd4), rough=.64, emit=srgb(0xff79a9)),
        'warm_stone': dict(color=srgb(0xffebd4), rough=.64, emit=srgb(0xffb444)),
        'violet_stone': dict(color=srgb(0xffebd4), rough=.64, emit=srgb(0x8a57ff)),
        'maroon': dict(color=srgb(0xb84032), rough=0.68, tex=aux['oxide'], normal=T(pp, 'NormalGL') if big else None, nstrength=0.45),
        'shikhara_white': dict(color=srgb(0xf5f1e6), rough=0.68, tex=T(pp, 'Color')),
        'gold': dict(color=srgb(0xe8ba38), rough=0.22, metal=1.0),
        'led_yellow': dict(color=srgb(0x6a5a20), rough=0.5, emit=srgb(0xffd23a)),
        'led_pink': dict(color=srgb(0x6e2444), rough=0.45, emit=srgb(0xff3898)),
        'led_purple': dict(color=srgb(0x4a2a5a), rough=0.5, emit=srgb(0x9b4aff)),
        'led_white': dict(color=srgb(0x6a6a6a), rough=0.5, emit=srgb(0xfff4dc)),
        'stall_yellow': dict(color=srgb(0xf2b705), rough=0.6, tex=T(pp, 'Color')),
        'stall_back': dict(color=srgb(0x7a1f12), rough=0.8),
    }
    return D


_MARBLE = {}


def tp_marble(tp):
    """crop the marble swatch from the temple atlas into its own tiling image"""
    if 'p' in _MARBLE:
        return _MARBLE['p']
    im = bpy.data.images.load(tp)
    W, H = im.size
    px = np.array(im.pixels[:], np.float32).reshape(H, W, 4)
    x, y, w, h = RECTS['temple']['marble']
    crop = px[H - (y + h):H - y, x:x + w][::2, ::2]    # 512²
    _MARBLE['p'] = save_np('marble.png', np.flipud(crop))
    bpy.data.images.remove(im)
    return _MARBLE['p']


def tricolour():
    W, H = 600, 400
    a = np.ones((H, W, 4), np.float32)
    a[:H // 3, :, 0:3] = srgb(0xff9933); a[H // 3:2 * H // 3, :, 0:3] = 1.0; a[2 * H // 3:, :, 0:3] = srgb(0x138808)
    yy, xx = np.mgrid[0:H, 0:W]
    r = np.hypot(xx - W / 2, yy - H / 2); ang = np.arctan2(yy - H / 2, xx - W / 2)
    navy = srgb(0x000080)
    wheel = (np.abs(r - 58) < 5) | ((r < 58) & (np.abs(((ang / TAU * 24) % 1) - 0.5) > 0.45)) | (r < 9)
    a[wheel] = (*navy, 1)
    return save_np('tricolour.png', a)


def export(name, defs):
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    mats = {}
    root = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(root)
    for mname, mesh in MESHES.items():
        if not mesh.f:
            continue
        if mname not in mats:
            d = dict(defs[mname]); mats[mname] = material(mname, **d)
        me = bpy.data.meshes.new(name + '_' + mname)
        verts = [(p[0], -p[2], p[1]) for p in mesh.v]
        faces = mesh.f
        if name == 'golghar' and mname == 'weathered_lime':
            # The dome's face loops keep distinct UVs across the wrap seam.
            # Share their geometric vertices so shading follows the curved shell.
            positions = {}
            remap = []
            for vertex in verts:
                key = tuple(round(value, 6) for value in vertex)
                remap.append(positions.setdefault(key, len(positions)))
            verts = list(positions)
            faces = [[remap[index] for index in face] for face in faces]
        me.from_pydata(verts, [], faces)
        uvl = me.uv_layers.new(name='UVMap')
        k = 0
        for poly, uvs in zip(me.polygons, mesh.uv):
            if mname.startswith('window_lit'):
                cx, cy, cz = (sum(mesh.v[i][axis] for i in poly.vertices) / len(poly.vertices) for axis in range(3))
                key = round(cx * 13.3 + cy * 67.7 + cz * 37.1)
                uvs = [(key, 0)] * len(poly.vertices)
            for li, uv in zip(poly.loop_indices, uvs):
                uvl.data[li].uv = uv
            poly.use_smooth = False
        for poly, sm in zip(me.polygons, mesh.sm):
            poly.use_smooth = sm
        me.validate(); me.update()
        me.materials.append(mats[mname])
        ob = bpy.data.objects.new(mname, me); ob.parent = root
        bpy.context.scene.collection.objects.link(ob)
    if name.startswith(('station', 'mahavir-mandir', 'golghar', 'karuna-stupa')):
        bake_vertex_ao(root)
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=True, export_image_format='AUTO',
                              export_materials='EXPORT', use_selection=False, export_extras=False, export_vertex_color='ACTIVE')
    tris = sum(sum(len(f) - 2 for f in m.f) for m in MESHES.values())
    print(f'[landmarks] {name}: {len(MESHES)} materials, {tris} tris -> {path}')


def run():
    aux = make_aux_textures()
    tricolour()
    info = {}
    for lod in (0, 1):
        defs = make_materials(aux, lod)
        for which, fn in (('station', build_station), ('mahavir-mandir', build_temple)):
            if ONLY and ONLY != which:
                continue
            MESHES.clear(); SCALE.clear()
            F = fn(lod)
            export(which + ('' if lod == 0 else '_lod1'), defs)
            info[which] = {'x': round(F['x'], 2), 'z': round(F['z'], 2), 'yaw': round(F['yaw'], 5), 'hw': round(F['hw'], 2), 'hl': round(F['hl'], 2),
                           'pts': [[round(a, 2), round(b, 2)] for a, b in F['pts']]}
    info['flag'] = FLAGINFO.get('station')
    info['colliders'] = COLL
    info['note'] = 'Patna Junction frame: x metres north, z metres east of 25.6030 N 85.1370 E. Model local +z = front; world = R_y(yaw) * local + (x, 0, z).'
    if not ONLY:
        json.dump(info, open(os.path.join(OUT, 'landmarks.json'), 'w'), indent=1)
    print('[landmarks] PLACEMENT ' + json.dumps(info))


if __name__ == "__main__":
    run()
