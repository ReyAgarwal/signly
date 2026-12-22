"""
build_hand.py
-------------
Builds Signly's hand in Blender: a cartoon hand made of solid pieces, posed for every letter.
Don't run this file yourself. Run  npm run hands  (see build-hands.mjs).

The steps, in the order main() does them:
  1. Make the PIECES: one for each finger bone, the palm, and the sleeve. Every piece is
     made the same way: put some balls in place, then wrap them tightly, like shrink-wrap.
  2. Make a SKELETON: three bones per finger, plus the hand and the forearm.
  3. Attach each piece to ONE bone, like a wooden puppet. Nothing stretches, so a piece looks
     the same in every letter and from every side.
  4. POSE the skeleton for each letter. Frame 1 of the timeline is A, frame 2 is B, and so on.

Directions: x = toward the pinky, y = toward the fingertips, z = the way the palm faces.
This is a right hand seen in a mirror, the same as in js/handModel.js.
"""

import json
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

RECIPES_FILE, BLEND_FILE = sys.argv[sys.argv.index('--') + 1:]
with open(RECIPES_FILE, encoding='utf8') as file:
    RECIPES = json.load(file)

FINGERS = ['index', 'middle', 'ring', 'pinky']
LENGTHS = RECIPES['lengths']
RADIUS = RECIPES['radius']
KNUCKLES = {finger: np.array(RECIPES['palm']['knuckles'][finger], float) for finger in FINGERS}
THUMB_BASE = np.array(RECIPES['palm']['thumbBase'], float)

# How far apart the fingers are (in degrees) while the hand is being built.
BUILD_SPREAD = {'index': -18, 'middle': -6, 'ring': 6, 'pinky': 19}
# Which way the three thumb bones point while the hand is being built.
BUILD_THUMB = [(-0.70, 0.62, 0.42), (-0.62, 0.78, 0.30), (-0.52, 0.86, 0.20)]
# Which way a relaxed thumbnail faces: away from the fingers.
THUMBNAIL = np.array([-0.55, -0.55, -0.35])

# Every ball has this many points around it, and half as many from top to bottom.
BALL_DETAIL = 28
# Each finger piece starts a little thinner than the end of the piece before it. That way the
# round end of one always covers the start of the next, and they never fight over who's in front.
TUCK = 0.94

# The balls inside the palm: where they are, and how big. The third is the soft mound below the thumb.
# The knuckles are a bit bigger than the fingers.
PALM_BALLS = [((-0.72, 0.5, 0), 0.52), ((0.78, 0.5, 0), 0.52), ((-0.6, 0.85, 0.4), 0.6)] + [(KNUCKLES[f], RADIUS[f][0] + 0.06) for f in FINGERS]
# The balls inside the base of the thumb, besides the one at its knuckle. They make it wide where it
# leaves the palm, like the soft pad on a real hand. (A plain tube looked like an extra finger joint.)
# The first ball is centered on the thumb's hinge and small enough to stay inside the palm. When it was
# bigger, it swung out past the wrist in M and N.
THUMB_PAD_BALLS = [(THUMB_BASE, 0.3), ((-1.15, 2.3, 0.25), 0.48)]
SLEEVE_BALLS = [((x, y, 0), 0.4) for x in (-0.65, 0.65) for y in (0.1, -2.7)]

# The colors you see when you open the file in Blender (the app uses its own, from js/diagram.js).
PREVIEW_COLORS = ['#f1f5f9', '#fde68a', '#bbf7d0', '#bae6fd', '#ddd6fe', '#99f6e4', '#e2e8f0']
SLEEVE_COLOR = 6


# ---------- Small math helpers ----------

def unit(v):
    """Makes a direction exactly 1 long."""
    v = np.array(v, float)
    return v / np.linalg.norm(v)


def finger_joints(finger):
    """A finger's four points (knuckle, two joints, tip) while the hand is being built."""
    angle = np.radians(BUILD_SPREAD[finger])
    along = np.array([np.sin(angle), np.cos(angle), 0])
    return [KNUCKLES[finger] + along * distance for distance in np.cumsum([0, *LENGTHS[finger]])]


def thumb_joints():
    """The thumb's four points (base, knuckle, joint, tip) while the hand is being built."""
    points = [THUMB_BASE]
    for direction, length in zip(BUILD_THUMB, LENGTHS['thumb']):
        points.append(points[-1] + unit(direction) * length)
    return points


# For each finger: its four points, and which way its palm side faces.
CHAINS = {'thumb': (thumb_joints(), -THUMBNAIL), **{f: (finger_joints(f), np.array([0, 0, 1.0])) for f in FINGERS}}


# ---------- 1. The pieces ----------

def ball(center, size, axes=np.eye(3)):
    """Points on a ball. size can also be three numbers, for a squashed ball."""
    around = np.linspace(0, 2 * np.pi, BALL_DETAIL, endpoint=False)
    down = np.linspace(0, np.pi, BALL_DETAIL // 2 + 1)
    down, around = (grid.ravel() for grid in np.meshgrid(down, around))
    points = np.stack([np.sin(down) * np.cos(around), np.cos(down), np.sin(down) * np.sin(around)], -1)
    return np.array(center, float) + (points * size) @ np.array(axes).T


def wrap(balls):
    """Shrink-wraps some balls. (In math, that's called a convex hull.) Returns points and triangles."""
    shape = bmesh.new()
    for point in np.unique(np.concatenate(balls).round(6), axis=0):
        shape.verts.new(point)
    bmesh.ops.convex_hull(shape, input=shape.verts)
    bmesh.ops.delete(shape, geom=[v for v in shape.verts if not v.link_faces], context='VERTS')
    bmesh.ops.triangulate(shape, faces=shape.faces)
    bmesh.ops.recalc_face_normals(shape, faces=shape.faces)
    shape.verts.index_update()
    points = np.array([v.co for v in shape.verts])
    triangles = [[v.index for v in face.verts] for face in shape.faces]
    shape.free()
    return points, triangles


def finger_piece(joints, radii, number, axes):
    """One bone of a finger (0, 1, or 2): two balls, wrapped."""
    start = radii[number] * (TUCK if number > 0 else 1)
    return wrap([ball(joints[number], start, axes), ball(joints[number + 1], radii[number + 1], axes)])


def nail(joints, radii, axes):
    """A flat, round nail on the back of a fingertip."""
    side, along, palm = np.array(axes).T
    spot = joints[2] + (joints[3] - joints[2]) * 0.86
    return wrap([ball(spot - palm * radii[3] * 0.98, [0.2, 0.22, 0.06], axes)])


def make_pieces():
    """
    Makes every piece. For each: the bone it's attached to, its number, its color, and its shape.
    Lines are drawn between different numbers. The base of the thumb has the palm's number, so it looks like
    part of the palm. A nail has its finger's number, so it gets no line around it.
    """
    pieces = [
        {'bone': 'hand', 'number': 1, 'color': 0, 'shape': wrap([ball(*b) for b in PALM_BALLS])},
        {'bone': 'forearm', 'number': 2, 'color': SLEEVE_COLOR, 'shape': wrap([ball(*b) for b in SLEEVE_BALLS])},
    ]
    number = 3
    for color, (finger, (joints, palm)) in enumerate(CHAINS.items(), 1):
        for i in range(3):
            axes = bone_axes(joints[i + 1] - joints[i], palm)
            piece = {'bone': f'{finger}{i + 1}', 'number': number, 'color': color, 'shape': finger_piece(joints, RADIUS[finger], i, axes)}
            if finger == 'thumb' and i == 0:
                # It ends thinner than the thumb starts, so you see the thumb's round end on top of the palm.
                pad = wrap([ball(*b) for b in THUMB_PAD_BALLS] + [ball(joints[1], RADIUS['thumb'][1] - 0.08)])
                piece.update(number=1, color=0, shape=pad)
            pieces.append(piece)
            number += 1
        pieces.append({**piece, 'shape': nail(joints, RADIUS[finger], axes), 'is_nail': True})
    return pieces


# ---------- 2. The skeleton ----------

def bone_axes(along, palm):
    """The three directions of a bone, as a 3 x 3 grid of numbers: side, along, palm."""
    along = unit(along)
    palm = np.array(palm, float)
    palm = unit(palm - along * (palm @ along))
    return np.stack([np.cross(along, palm), along, palm], -1)


def add_skeleton():
    """Makes the bones. Every bone hangs from the one before it, so moving a knuckle moves the whole finger."""
    armature = bpy.data.armatures.new('Skeleton')
    skeleton = bpy.data.objects.new('Skeleton', armature)
    bpy.context.scene.collection.objects.link(skeleton)
    bpy.context.view_layer.objects.active = skeleton
    bpy.ops.object.mode_set(mode='EDIT')

    def add_bone(name, start, end, palm, parent):
        bone = armature.edit_bones.new(name)
        bone.head, bone.tail = Vector(start), Vector(end)
        bone.align_roll(Vector(bone_axes(np.array(end) - start, palm)[:, 2]))
        bone.parent = armature.edit_bones.get(parent)

    add_bone('hand', np.zeros(3), np.array([0, 3.6, 0]), [0, 0, 1], '')
    add_bone('forearm', np.zeros(3), np.array([0, -2.9, 0]), [0, 0, 1], 'hand')
    for finger, (joints, palm) in CHAINS.items():
        parent = 'hand'
        for number in (1, 2, 3):
            add_bone(f'{finger}{number}', joints[number - 1], joints[number], palm, parent)
            parent = f'{finger}{number}'
    bpy.ops.object.mode_set(mode='OBJECT')
    return skeleton


# ---------- 3. Attaching the pieces ----------

def make_hand_object(pieces, skeleton):
    """Puts all the pieces in one Blender object, and attaches each piece to its bone."""
    points, triangles, owner = [], [], []
    for index, piece in enumerate(pieces):
        piece_points, piece_triangles = piece['shape']
        triangles += [[corner + len(points) for corner in triangle] for triangle in piece_triangles]
        points += piece_points.tolist()
        owner += [index] * len(piece_points)

    mesh = bpy.data.meshes.new('Hand')
    mesh.from_pydata(points, [], triangles)
    hand = bpy.data.objects.new('Hand', mesh)
    bpy.context.scene.collection.objects.link(hand)
    hand.parent = skeleton
    hand.modifiers.new('Follow the skeleton', 'ARMATURE').object = skeleton

    # Facts about each point, for export_hands.py.
    for name in ('number', 'color', 'is_nail'):
        values = np.array([pieces[index].get(name, 0) for index in owner], np.float32)
        mesh.attributes.new(name, 'FLOAT', 'POINT').data.foreach_set('value', values)

    palette = np.array([[(int(color[i:i + 2], 16) / 255) ** 2.2 for i in (1, 3, 5)] for color in PREVIEW_COLORS])
    colors = np.array([[*(palette[pieces[i]['color']] * 0.4 + 0.6 if pieces[i].get('is_nail') else palette[pieces[i]['color']]), 1] for i in owner])
    layer = mesh.color_attributes.new('Colors', 'FLOAT_COLOR', 'POINT')
    layer.data.foreach_set('color', colors.ravel().astype(np.float32))

    for index, piece in enumerate(pieces):
        group = hand.vertex_groups.get(piece['bone']) or hand.vertex_groups.new(name=piece['bone'])
        group.add([i for i, o in enumerate(owner) if o == index], 1.0, 'REPLACE')
    return hand


# ---------- 4. Posing ----------

def place_bone(skeleton, name, start, along, palm):
    """Moves one bone so it starts at a point, goes in a direction, and has its palm side facing right."""
    matrix = Matrix(bone_axes(along, palm).tolist()).to_4x4()
    matrix.translation = Vector(start)
    skeleton.pose.bones[name].matrix = matrix
    bpy.context.view_layer.update()  # the next bone hangs from this one, so Blender must catch up


def pose_letter(skeleton, recipe):
    """Puts every bone where a letter's recipe says."""
    points = np.array(recipe['points'])
    arm = Vector(recipe['arm'])
    turn = Vector((0, -1, 0)).rotation_difference(arm)
    place_bone(skeleton, 'forearm', (0, 0, 0), np.array(arm), np.array(turn @ Vector((0, 0, 1))))

    # The thumbnail faces the side the thumb bulges toward when it bends. A straight thumb has
    # no bulge, so we add a little of the relaxed direction.
    thumb = points[1:5]
    bulge = thumb[2] - (thumb[1] + thumb[3]) / 2
    nail_side = 0.87 * bulge + 0.16 * THUMBNAIL
    for i in range(3):
        facing = nail_side if i > 0 else (nail_side + THUMBNAIL) / 2
        place_bone(skeleton, f'thumb{i + 1}', thumb[i], thumb[i + 1] - thumb[i], -facing)

    for number, finger in enumerate(FINGERS):
        joints = points[5 + 4 * number:9 + 4 * number]
        spread = np.radians(recipe['fingers'][finger]['spread'])
        lean = np.radians(recipe['fingers'][finger].get('lean', 0))
        up = np.array([np.sin(spread), np.cos(spread), 0])
        side = np.array([np.cos(spread), -np.sin(spread), 0])
        # A finger curls like a hinge. The hinge pin is square to "up" and to the way it curls.
        hinge = np.cross(up, side * np.sin(lean) + np.array([0, 0, np.cos(lean)]))
        for i in range(3):
            along = joints[i + 1] - joints[i]
            place_bone(skeleton, f'{finger}{i + 1}', joints[i], along, np.cross(hinge, along))


def pose_every_letter(skeleton):
    """Saves each letter's pose on its own frame, with a marker that says which letter it is."""
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = 1, len(RECIPES['letters'])
    for frame, (letter, recipe) in enumerate(RECIPES['letters'].items(), 1):
        pose_letter(skeleton, recipe)
        for bone in skeleton.pose.bones:
            bone.keyframe_insert('rotation_quaternion', frame=frame)
            bone.keyframe_insert('location', frame=frame)
        scene.timeline_markers.new(letter, frame=frame)
    scene.frame_set(1)


def main():
    """Does all the steps and saves the .blend file."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    pieces = make_pieces()
    skeleton = add_skeleton()
    hand = make_hand_object(pieces, skeleton)
    pose_every_letter(skeleton)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_FILE, compress=True)
    print(f'Signly: built a hand with {len(pieces)} pieces ({len(hand.data.vertices)} points) and posed it for {len(RECIPES["letters"])} letters')


main()
