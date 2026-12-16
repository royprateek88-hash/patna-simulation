"""Cut working front doors out of a traffic car body (both LODs).

blender -b --factory-startup --python rig_front_doors.py -- input.glb output.glb Variant

The car bodies are one welded shell, so the door is cut out along its real shut lines: the mesh is
bisected on the outline planes (sill, B-pillar latch edge, window-frame top, the hinge line up to the
belt and the A-pillar slope above it), and every face inside that outline that lies in the outer skin
layer (skin, window glass, frame, and the door card of cabins that have one) becomes the leaf. The
leaf hangs from an empty at the hinge (front_door_driver / front_door_passenger) with the same marker
empties the Fortuner rig uses (grip_outer, grip_inner, door_back), so player.js finds the doors.
Hollow shells (no modelled cabin: every low-detail body, and the Bolero) get an inner door card on the leaf, a dark jamb lining in the
aperture and simple seats so an open door never shows the void inside the body.

Outline values are Blender coordinates (x right/left, y = backwards, z up), measured from side views.
"""
from collections import defaultdict
from pathlib import Path
import re
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).parent))
from rig_scorpio_doors import marker, parent_at, prism

# yh hinge line, yl latch (B-pillar) line, zs sill, zb belt at the hinge, ya/zt top front corner
# of the window frame and the frame top; hollow = shell without a modelled cabin
DOORS = {
    'Swift':   dict(yh=-.80, yl=.235, yt=.30, zs=.31, zb=1.02, ya=-.33, zt=1.46),
    # The pane extends below the belt into the door and across the latch cut.
    'Scorpio': dict(yh=-.90, yl=.125, zs=.44, zb=1.22, ya=-.46, zt=1.64, pane_overlap=.56),
    'Alto':    dict(yh=-.71, yl=.28, yt=.34, zs=.31, zb=1.0, ya=-.15, zt=1.38),
    'Creta':   dict(yh=-.82, yl=.24, yt=.31, zs=.45, zb=1.15, ya=-.15, zt=1.56),
    'Baleno':  dict(yh=-.76, yl=.28, yt=.31, zs=.32, zb=1.0, ya=-.33, zt=1.41),
    'Brezza':  dict(yh=-.77, yl=.23, yt=.30, zs=.39, zb=1.11, ya=-.20, zt=1.51),
    'Ertiga':  dict(yh=-1.02, yl=-.02, yt=0.0, zs=.32, zb=1.06, ya=-.53, zt=1.52),
    'Innova':  dict(yh=-.99, yl=.08, yt=.13, zs=.31, zb=1.20, ya=-.49, zt=1.61),
    'Thar':    dict(yh=-.59, yl=.40, zs=.61, zb=1.21, ya=-.49, zt=1.72),
    'Roxx':    dict(yh=-.59, yl=.25, zs=.55, zb=1.20, ya=-.49, zt=1.74),
    # The Bolero's glass is part of the body atlas. The mirror projects
    # past the pane, so the usual skin depth leaves window faces on the body.
    'Bolero':  dict(yh=-.665, yl=.145, zs=.55, zb=1.24, ya=-.47, zt=1.58, hollow=True, depth=.25),
}
DEPTH = .16   # how far inside the skin the leaf reaches (skin + door card, not the seats)


def bodies():
    return [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.split('_')[0].startswith('wheel')
            and o.name.split('_')[0] not in ('head', 'tail')]


def planes(d):
    yh, yl, zs, zb, ya, zt = d['yh'], d['yl'], d['zs'], d['zb'], d['ya'], d['zt']
    slope = Vector((0, zt - zb, -(ya - yh))).normalized()   # normal of the A-pillar line, pointing inside
    if slope.dot(Vector((0, 1, 0))) < 0: slope = -slope
    # the latch edge (B-pillar) leans back toward the roof on most cars: yt is its y at the frame top
    yt = d.get('yt', yl)
    rear = Vector((0, -(zt - zs), (yt - yl))).normalized()
    # (point, inward normal)
    return [
        (Vector((0, 0, zs)), Vector((0, 0, 1))),
        (Vector((0, 0, zt)), Vector((0, 0, -1))),
        (Vector((0, yl, zs)), rear),
        (Vector((0, yh, 0)), Vector((0, 1, 0))),
        (Vector((0, yh, zb)), slope),
    ]


def inside(p, pl, pad=0.0):
    return all((p - co).dot(no) > -pad for co, no in pl)


def door_glass(obj, side, d):
    """Find whole front panes before plane cuts split their original topology."""
    pl = planes(d)
    glass = set()
    for i, mat in enumerate(obj.data.materials):
        if not mat or re.search('tail|headlight|fog|lamp|mirror|cluster|windscreen|windshield', mat.name, re.I):
            continue
        if re.search('glass|window|41SG', mat.name, re.I) or any(
            n.type == 'BSDF_PRINCIPLED' and n.inputs['Transmission Weight'].default_value > .5
            for n in (mat.node_tree.nodes if mat.node_tree else ())
        ):
            glass.add(i)
    if not glass:
        return set()

    mw = obj.matrix_world
    coords = [mw @ v.co for v in obj.data.vertices]
    # glTF duplicates vertices at normal and UV seams. Join adjacent faces by
    # position within each glass material, while keeping their original attributes.
    adjacency = defaultdict(list)
    remaining = {}
    for f in obj.data.polygons:
        if f.material_index not in glass or side * (mw @ f.center).x < .34:
            continue
        keys = [(f.material_index, *(round(n * 4000) for n in coords[i])) for i in f.vertices]
        remaining[f.index] = keys
        for key in keys:
            adjacency[key].append(f.index)

    selected = set()
    while remaining:
        first = next(iter(remaining))
        stack = [first]
        queued = {first}
        for index in stack:
            for key in remaining.pop(index):
                for j in adjacency.pop(key, ()):
                    if j in remaining and j not in queued:
                        queued.add(j)
                        stack.append(j)
        points = [mw @ obj.data.polygons[i].center for i in stack]
        if min(side * v.x for v in points) < .38:
            continue
        if max(v.z for v in points) - min(v.z for v in points) < .09:
            continue
        if max(v.y for v in points) - min(v.y for v in points) < .13:
            continue
        # Most of a front pane lies inside the door outline. Its bonded rim
        # can reach past those planes and sits inboard of the outer sash.
        count = sum(inside(v, pl, .034) and v.z > d['zb'] - .12 for v in points)
        if count >= len(points) * d.get('pane_overlap', .73):
            selected.update(stack)
    return selected


def cut(obj, side, d):
    pl = planes(d)
    mw = obj.matrix_world
    inv = mw.inverted()
    bm = bmesh.new(); bm.from_mesh(obj.data)
    for co, no in pl:
        bm.faces.ensure_lookup_table()
        geom = [f for f in bm.faces if side * (mw @ f.calc_center_median()).x > .15 and inside(mw @ f.calc_center_median(), pl, .45)]
        if not geom: continue
        verts = {v for f in geom for v in f.verts}; edges = {e for f in geom for e in f.edges}
        lco = inv @ co; lno = (inv.to_3x3() @ no).normalized()
        bmesh.ops.bisect_plane(bm, geom=list(verts) + list(edges) + geom, plane_co=lco, plane_no=lno)
    bm.to_mesh(obj.data); bm.free(); obj.data.update()


def pick(objs, side, d):
    """faces of each object that make up the door leaf: inside the outline, in the outer skin layer"""
    pl = planes(d)
    cand = {}
    outer = defaultdict(float)
    for o in objs:
        mw = o.matrix_world
        lst = []
        for f in o.data.polygons:
            c = mw @ f.center
            if side * c.x < .2 or not inside(c, pl, -.004): continue
            k = round(c.z / .04)
            outer[k] = max(outer[k], side * c.x)
            lst.append((f.index, k, side * c.x))
        cand[o.name] = lst
    return {name: {i for i, k, x in lst if x > max(outer[k], outer[k - 1], outer[k + 1]) - d.get('depth', DEPTH)} for name, lst in cand.items()}, outer


def retain(obj, keep):
    bm = bmesh.new(); bm.from_mesh(obj.data); bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f.index)], context='FACES_ONLY')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(obj.data); bm.free(); obj.data.update()


def material(name, color, rough=.7):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = color
    bsdf.inputs['Roughness'].default_value = rough
    m.diffuse_color = color
    return m


def box(name, lo, hi, coll, mat):
    (x0, y0, z0), (x1, y1, z1) = lo, hi
    v = [(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], f); me.update(); me.materials.append(mat)
    o = bpy.data.objects.new(name, me); coll.objects.link(o)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces)); bm.to_mesh(me); bm.free()
    return o


def build(src, dst, variant):
    d = DOORS[variant]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src))
    root = bpy.data.objects['veh_' + variant]
    objs = bodies()
    coll = objs[0].users_collection[0]
    card = material(variant + ' door card', (.035, .033, .032, 1))
    lining = material(variant + ' cabin lining', (.028, .027, .026, 1), .85)
    seatm = material(variant + ' seat cloth', (.05, .047, .045, 1), .9)
    for side, role in [(-1, 'driver'), (1, 'passenger')]:
        panes = []
        for o in objs:
            selected = door_glass(o, side, d)
            if selected:
                pane = o.copy(); pane.data = o.data.copy(); coll.objects.link(pane)
                pane.name = f'door {role} glass {o.name}'
                retain(pane, lambda i: i in selected)
                retain(o, lambda i: i not in selected)
                panes.append(pane)
            cut(o, side, d)
        sel, outer = pick(objs, side, d)
        n = sum(len(s) for s in sel.values())
        if n < 20: raise RuntimeError(f'{variant}: no door faces on the {role} side')
        kb = round((d['zs'] + d['zb']) / 2 / .04)
        skin = max(outer[k] for k in range(kb - 2, kb + 3) if k in outer)
        zp = (d['zs'] + d['zb']) / 2
        pivot = bpy.data.objects.new('front_door_' + role, None); coll.objects.link(pivot)
        pivot.parent = root; pivot.location = (side * skin, d['yh'], zp)
        bpy.context.view_layer.update()
        for pane in panes: parent_at(pane, pivot)
        for o in objs:
            if not sel[o.name]: continue
            leaf = o.copy(); leaf.data = o.data.copy(); coll.objects.link(leaf)
            leaf.name = f'door {role} {o.name}'
            s = sel[o.name]
            retain(leaf, lambda i: i in s)
            retain(o, lambda i: i not in s)
            parent_at(leaf, pivot)
        yh, yl, zs, zb = d['yh'], d['yl'], d['zs'], d['zb']
        if d.get('hollow', '/hi/' not in str(src)):   # the low-detail bodies are all shells
            # inner door card on the leaf and a dark lining round the aperture on the body
            c = prism(f'{variant} door card {role}', [(yh + .05, zs + .04), (yl - .03, zs + .04), (yl - .03, zb + .02), (yh + .05, zb + .02)],
                      side * (skin - .085), side * (skin - .05), coll, card.name)
            parent_at(c, pivot)
            for nm, lo, hi in [
                ('floor', (-skin + .1, yh - .05, zs - .02), (skin - .1, yl + .9, zs + .02)),
                ('wall', (-skin + .08, yh - .05, zs) if side > 0 else (skin - .12, yh - .05, zs), (-skin + .12, yl + .9, zb) if side > 0 else (skin - .08, yl + .9, zb)),
                ('dash', (-skin + .1, yh - .25, zb - .3), (skin - .1, yh + .05, zb + .02)),
            ]:
                if nm == 'dash' and side > 0: continue
                box(f'{variant} lining {nm} {role}', lo, hi, coll, lining).parent = root
            # front seat on this side: cushion and backrest
            sx, sz0 = side * (skin * .46), zs + .02
            hip = (yh + yl) / 2 + .18
            box(f'{variant} seat {role}', (sx - .25, hip - .28, sz0), (sx + .25, hip + .22, sz0 + .38), coll, seatm).parent = root
            box(f'{variant} seatback {role}', (sx - .25, hip + .22, sz0 + .3), (sx + .25, hip + .34, sz0 + .95), coll, seatm).parent = root
        mid = (yh + yl) / 2
        marker('front_grip_outer_' + role, (side * (skin + .02), yl - .20, zb - .06), pivot, coll)
        marker('front_grip_inner_' + role, (side * (skin - .14), mid, zb - .10), pivot, coll)
        marker('front_door_back_' + role, (side * skin, yl, zp), pivot, coll)
        print(variant, role, 'door faces', n, 'skin x', round(skin, 3))
    dst.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(dst), export_format='GLB', export_yup=True, export_apply=True,
                              export_cameras=False, export_lights=False,
                              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                              export_draco_position_quantization=16)


if __name__ == '__main__':
    a = sys.argv[sys.argv.index('--') + 1:]
    build(Path(a[0]), Path(a[1]), a[2])
