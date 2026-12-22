"""
build_hand.py
-------------
Builds Signly's hand in Blender: one solid hand, with a skeleton inside, posed for every letter.
Don't run this file yourself. Run  npm run hands  (see build-hands.mjs).

The steps, in the order main() does them:
  1. SCULPT the hand from simple shapes (tubes and balls) that melt together like clay.
     It's sculpted open, with the fingers spread, so no two fingers touch.
  2. Add FINGERNAILS as separate little plates.
  3. Put a SKELETON inside: three bones per finger, plus the hand and the forearm.
  4. Decide how much each bone pulls each point of the skin (its WEIGHTS). Skin near the middle
     of a bone follows only that bone. Skin at a joint follows both, so it bends smoothly.
  5. POSE the skeleton for each letter. Frame 1 of the timeline is A, frame 2 is B, and so on.

Directions: x = toward the pinky, y = toward the fingertips, z = the way the palm faces.
This is a right hand seen in a mirror, the same as in js/handModel.js.
"""

import json
import sys

import bpy
import numpy as np
import openvdb
from mathutils import Matrix, Vector

RECIPES_FILE, BLEND_FILE = sys.argv[sys.argv.index('--') + 1:]
with open(RECIPES_FILE, encoding='utf8') as file:
    RECIPES = json.load(file)

FINGERS = ['index', 'middle', 'ring', 'pinky']
LENGTHS = RECIPES['lengths']
RADIUS = RECIPES['radius']
KNUCKLES = {finger: np.array(RECIPES['palm']['knuckles'][finger], float) for finger in FINGERS}
THUMB_BASE = np.array(RECIPES['palm']['thumbBase'], float)

# How far apart the fingers are (in degrees) while the hand is being sculpted.
SCULPT_SPREAD = {'index': -18, 'middle': -6, 'ring': 6, 'pinky': 19}
# Which way the three thumb bones point while the hand is being sculpted.
SCULPT_THUMB = [(-0.70, 0.62, 0.42), (-0.62, 0.78, 0.30), (-0.52, 0.86, 0.20)]
# Which way a relaxed thumbnail faces: away from the fingers.
THUMBNAIL = np.array([-0.55, -0.55, -0.35])

# The distance between neighboring points on the skin. Smaller = smoother, but a bigger download.
DETAIL = 0.15
# The box the hand fits in, from one corner to the other.
BOX = np.array([[-4.6, -4.0, -1.6], [3.6, 9.2, 2.6]])

# The colors you see when you open the file in Blender (the app uses its own, from js/diagram.js).
PREVIEW_COLORS = ['#f1f5f9', '#fde68a', '#bbf7d0', '#bae6fd', '#ddd6fe', '#99f6e4']


# ---------- Small math helpers ----------

def unit(v):
    """Makes a direction exactly 1 long."""
    v = np.array(v, float)
    return v / np.linalg.norm(v)


def ramp(start, end, x):
    """Goes smoothly from 0 (at start) to 1 (at end)."""
    t = np.clip((x - start) / (end - start), 0, 1)
    return t * t * (3 - 2 * t)


def bump(x, center, width):
    """A smooth hill: 1 at the center, and almost 0 a couple of widths away."""
    return np.exp(-((x - center) / width) ** 2)


def finger_directions(finger):
    """Which way a finger points, which way its side faces, and which way its palm side faces."""
    angle = np.radians(SCULPT_SPREAD[finger])
    along = np.array([np.sin(angle), np.cos(angle), 0])
    side = np.array([np.cos(angle), -np.sin(angle), 0])
    return along, side, np.array([0, 0, 1.0])


def sculpted_thumb():
    """The thumb's four points (base, knuckle, joint, tip) while the hand is being sculpted."""
    points = [THUMB_BASE]
    for direction, length in zip(SCULPT_THUMB, LENGTHS['thumb']):
        points.append(points[-1] + unit(direction) * length)
    return points


THUMB = sculpted_thumb()


# ---------- 1. Sculpting ----------
# Each shape is a function that answers "how far is this spot from my surface?"
# (negative = inside). The skin is every spot where the answer is 0.

def tube(p, a, b, radius_a, radius_b, flatten=1.0):
    """Distance to a rounded tube from a to b. flatten > 1 makes it thinner from palm to back."""
    a, b = np.array(a, float), np.array(b, float)
    share = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
    away = (p - a - share[..., None] * (b - a)) * np.array([1, 1, flatten])
    return np.linalg.norm(away, axis=-1) - (radius_a + (radius_b - radius_a) * share)


def ball(p, center, radii):
    """Distance (roughly) to a stretched ball."""
    return (np.linalg.norm((p - np.array(center)) / np.array(radii), axis=-1) - 1) * min(radii)


def blend(a, b, softness):
    """Joins two shapes like clay: the smaller distance, but rounded where they meet."""
    overlap = np.maximum(softness - np.abs(a - b), 0) / softness
    return np.minimum(a, b) - overlap * overlap * softness * 0.25


def finger_shape(p, base, directions, lengths, radii):
    """Distance to one finger: a tube that's wider at the joints, with soft pads on the palm side."""
    along, side, palm = directions
    s, u, v = (p - base) @ along, (p - base) @ side, (p - base) @ palm
    first, second, tip = np.cumsum(lengths)  # how far along the two joints and the tip are
    r0, r1, r2, r3 = radii

    # The thickness along the finger, smoothed so there are no sudden changes.
    where = [-0.6, 0, first / 2, first, (first + second) / 2, second, (second + tip) / 2, tip, tip + 0.5]
    thick = [r0, r0, (r0 + r1) * 0.49, r1 * 1.05, (r1 + r2) * 0.485, r2 * 1.04, (r2 + r3) * 0.53, r3, r3]
    spots = np.linspace(-0.6, tip + 0.5, 200)
    window = np.exp(-np.linspace(-2, 2, 25) ** 2)
    profile = np.convolve(np.pad(np.interp(spots, where, thick), 12, 'edge'), window / window.sum(), 'valid')
    radius = np.interp(s, spots, profile)

    # Real fingers aren't round: soft pads and folds on the palm side, bony joints on the back.
    palm_side = v / (np.sqrt(u * u + v * v) + 1e-9)
    pads = bump(s, 0.62 * first, 0.45) + bump(s, (first + second) / 2, 0.33) + 1.1 * bump(s, second + 0.62 * (tip - second), 0.4)
    folds = bump(s, first, 0.13) + bump(s, second, 0.12)
    joints = bump(s, first, 0.28) + 0.6 * bump(s, second, 0.2)
    radius = radius + np.clip(palm_side, 0, 1) * (0.055 * pads - 0.05 * folds)
    radius = radius + np.clip(-palm_side, 0, 1) * (0.035 * joints - 0.035)

    past_tip, before_base = np.maximum(s - tip, 0), np.minimum(s, 0)
    return np.sqrt(u * u + v * v + 1.15 * past_tip ** 2 + before_base ** 2) - radius


def thumb_directions():
    """Like finger_directions, for the last two thumb bones."""
    along = unit(THUMB[3] - THUMB[1])
    palm = -unit(THUMBNAIL - along * (THUMBNAIL @ along))
    return along, np.cross(along, palm), palm


def thumb_shape(p):
    """Distance to the thumb. Its first bone is inside the palm, so it's a plain tube."""
    r = RADIUS['thumb']
    first_bone = tube(p, THUMB[0], THUMB[1], r[0], r[1])
    rest = finger_shape(p, THUMB[1], thumb_directions(), [0.001, *LENGTHS['thumb'][1:]], [r[1], *r[1:]])
    return blend(first_bone, rest, 0.12)


def palm_shape(p):
    """Distance to the palm, wrist, and arm."""
    k = KNUCKLES
    middle = k['middle'] * 0.1
    d = tube(p, [-0.52, 0.35, 0.02], k['index'] + [0.02, -0.1, -0.02], 0.62, 0.50, 1.12)
    d = blend(d, tube(p, middle, k['middle'] + [0, -0.1, -0.04], 0.70, 0.52, 1.1), 0.5)
    d = blend(d, tube(p, middle, k['ring'] + [0, -0.1, -0.03], 0.70, 0.50, 1.1), 0.5)
    d = blend(d, tube(p, [0.55, 0.35, 0.02], k['pinky'] + [-0.02, -0.1, 0], 0.62, 0.45, 1.1), 0.5)
    # The soft pads under the thumb and along the pinky side.
    d = blend(d, ball(p, [-0.62, 1.45, 0.42], [0.72, 1.15, 0.52]), 0.45)
    d = blend(d, ball(p, [0.78, 1.35, 0.25], [0.55, 1.25, 0.5]), 0.45)
    # Between each pair of fingers: the pad below them, and the skin that joins them.
    for a, b in zip(FINGERS, FINGERS[1:]):
        up_a, up_b = finger_directions(a)[0], finger_directions(b)[0]
        d = blend(d, tube(p, k[a] + up_a * 0.05 + [0, 0, 0.16], k[b] + up_b * 0.05 + [0, 0, 0.16], 0.44, 0.42), 0.35)
        d = blend(d, tube(p, k[a] + up_a * 0.52, k[b] + up_b * 0.52, 0.30, 0.28), 0.22)
    # Press a hollow into the middle of the palm.
    d = -blend(-d, ball(p, [0.05, 2.2, 1.22], [0.75, 1.15, 0.62]), 0.4)
    # The skin between the thumb and the index finger.
    d = blend(d, tube(p, THUMB_BASE * 0.55 + THUMB[1] * 0.45, k['index'] * 0.62, 0.42, 0.36), 0.75)
    # The arm is two tubes side by side, so it's wider than it is thick.
    left = blend(tube(p, [-0.36, 0.25, 0], [-0.36, -1.2, 0], 0.6, 0.6), tube(p, [-0.36, -1.2, 0], [-0.42, -2.9, 0], 0.6, 0.68), 0.5)
    right = blend(tube(p, [0.36, 0.25, 0], [0.36, -1.2, 0], 0.6, 0.6), tube(p, [0.36, -1.2, 0], [0.42, -2.9, 0], 0.6, 0.68), 0.5)
    return blend(d, blend(left, right, 0.6), 0.5)


def hand_shape(p):
    """Distance to the whole hand."""
    d = blend(palm_shape(p), thumb_shape(p), 0.45)
    for finger in FINGERS:
        d = blend(d, finger_shape(p, KNUCKLES[finger], finger_directions(finger), LENGTHS[finger], RADIUS[finger]), 0.14)
        d = blend(d, ball(p, KNUCKLES[finger] + [0, 0, -0.24], [0.34, 0.42, 0.33]), 0.25)  # the bony knuckle
    return d


def sculpt():
    """
    Turns the shapes into a skin made of points and four-sided faces.
    We measure the distance on a 3D grid, and OpenVDB (part of Blender) builds the skin where it's 0.
    """
    axes = [np.arange(low, high, DETAIL) for low, high in BOX.T]
    grid_spots = np.stack(np.meshgrid(*axes, indexing='ij'), -1)
    grid = openvdb.FloatGrid(2.0)
    grid.copyFromArray(hand_shape(grid_spots).astype(np.float32))
    points, faces = grid.convertToQuads(0.0)
    points = points * DETAIL + BOX[0]

    # The grid makes tiny steps. Slide every point onto the exact surface to smooth them out.
    step = 0.01
    for _ in range(4):
        slope = np.stack([hand_shape(points + offset) - hand_shape(points - offset) for offset in np.eye(3) * step], -1) / (2 * step)
        points = points - slope * (hand_shape(points) / np.maximum((slope ** 2).sum(-1), 0.2))[:, None]
    return points, [tuple(int(i) for i in face) for face in faces]


# ---------- 2. Fingernails ----------

def nail(tip, directions, radius, first_number):
    """A curved plate on the back of a fingertip. Returns its points and faces."""
    along, side, palm = directions
    size = 9  # the plate is a 9 x 9 grid of points, squeezed into a rounded shape
    points, faces = [], []
    for a in np.linspace(-1, 1, size):
        for b in np.linspace(-1, 1, size):
            x, y = a * np.sqrt(1 - b * b * 0.42), b * np.sqrt(1 - a * a * 0.42)
            spot = tip + along * radius * (x * 0.86 - 0.36) + side * radius * y * 0.72 - palm * radius * 2.2
            for _ in range(40):  # start above the finger, and move down until we touch it
                spot = spot + palm * float(hand_shape(spot[None])[0]) * 0.9
            is_edge = max(abs(a), abs(b)) > 0.99
            points.append(spot + palm * (0.05 if is_edge else -0.03))  # edges tuck into the skin
    for row in range(size - 1):
        for column in range(size - 1):
            corner = first_number + row * size + column
            faces.append((corner, corner + 1, corner + size + 1, corner + size))
    # Every face should point outward. If the first one points into the finger, flip them all.
    outward = np.cross(points[1] - points[0], points[size + 1] - points[1])
    if outward @ palm > 0:
        faces = [face[::-1] for face in faces]
    return np.array(points), faces


def add_nails(points, faces):
    """Adds all five nails. Also returns which finger's nail each point is on (0 = skin)."""
    nail_of = [np.zeros(len(points), int)]
    tips = [(THUMB[3], thumb_directions(), RADIUS['thumb'][3] * 1.08)]
    for finger in FINGERS:
        directions = finger_directions(finger)
        tips.append((KNUCKLES[finger] + directions[0] * sum(LENGTHS[finger]), directions, RADIUS[finger][3]))
    for number, (tip, directions, radius) in enumerate(tips, 1):
        new_points, new_faces = nail(tip, directions, radius, len(points))
        points = np.concatenate([points, new_points])
        faces = faces + new_faces
        nail_of.append(np.full(len(new_points), number))
    return points, faces, np.concatenate(nail_of)


# ---------- 3. The skeleton ----------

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
    chains = {'thumb': (THUMB, -THUMBNAIL)}
    for finger in FINGERS:
        along = finger_directions(finger)[0]
        joints = [KNUCKLES[finger] + along * distance for distance in np.cumsum([0, *LENGTHS[finger]])]
        chains[finger] = (joints, [0, 0, 1])
    for finger, (joints, palm) in chains.items():
        parent = 'hand'
        for number in (1, 2, 3):
            add_bone(f'{finger}{number}', joints[number - 1], joints[number], palm, parent)
            parent = f'{finger}{number}'
    bpy.ops.object.mode_set(mode='OBJECT')
    return skeleton


# ---------- 4. Weights ----------

BONES = ['hand', 'forearm'] + [f'{finger}{number}' for finger in ['thumb', *FINGERS] for number in (1, 2, 3)]


def split_by_joint(start, first, second):
    """Shares one finger's pull between its 3 bones. Inputs go from 0 to 1 at each joint."""
    return start * (1 - first), start * first * (1 - second), start * first * second


def find_weights(points, faces, nail_of):
    """How much each bone pulls each point. Every row adds up to 1."""
    weights = np.zeros((len(points), len(BONES)))
    column = {name: number for number, name in enumerate(BONES)}
    distances = np.stack([finger_shape(points, KNUCKLES[f], finger_directions(f), LENGTHS[f], RADIUS[f]) for f in FINGERS], -1)
    to_thumb = thumb_shape(points)

    # Fingers: nearby skin belongs mostly to the closest finger, and changes bones around each joint.
    closeness = np.exp(-np.maximum(distances, 0) / 0.10)
    closeness /= np.maximum(closeness.sum(-1, keepdims=True), 1e-9)
    for number, finger in enumerate(FINGERS):
        s = (points - KNUCKLES[finger]) @ finger_directions(finger)[0]
        first, second = LENGTHS[finger][0], LENGTHS[finger][0] + LENGTHS[finger][1]
        shares = split_by_joint(ramp(-0.5, 0.55, s), ramp(first - 0.36, first + 0.36, s), ramp(second - 0.3, second + 0.3, s))
        for bone, share in enumerate(shares, 1):
            weights[:, column[f'{finger}{bone}']] = closeness[:, number] * share

    # Thumb: its first bone also gently pulls the soft pad of the palm around it.
    past = [(points - THUMB[i]) @ unit(THUMB[i + 1] - THUMB[i]) for i in range(3)]
    pad = ramp(0.55, -0.02, tube(points, THUMB[0], THUMB[1], RADIUS['thumb'][0], RADIUS['thumb'][1])) * ramp(-0.35, 0.9, past[0])
    on_thumb = ramp(0.45, 0, to_thumb) * (to_thumb < distances.min(-1))
    knuckle, joint = ramp(-0.36, 0.36, past[1]) * on_thumb, ramp(-0.3, 0.3, past[2]) * on_thumb
    weights *= (1 - knuckle)[:, None]
    pull = np.maximum(pad * (1 - weights.sum(-1)), knuckle)
    for bone, share in enumerate(split_by_joint(pull, knuckle, joint), 1):
        weights[:, column[f'thumb{bone}']] = share

    weights[:, column['forearm']] = ramp(0.35, -0.75, points[:, 1])
    weights /= np.maximum(weights.sum(-1), 1)[:, None]
    weights[:, column['hand']] = 1 - weights.sum(-1)  # the palm takes whatever is left

    # Average each point with its neighbors a few times, so the skin has no sharp folds.
    edges = np.array([(face[i], face[i - 1]) for face in faces for i in range(4)])
    neighbors = np.bincount(edges.ravel(), minlength=len(points))[:, None]
    for _ in range(3):
        total = np.zeros_like(weights)
        np.add.at(total, edges[:, 0], weights[edges[:, 1]])
        np.add.at(total, edges[:, 1], weights[edges[:, 0]])
        weights = (weights + total / neighbors) / 2
    # Nails are hard, so they only follow the last bone.
    for number, finger in enumerate(['thumb', *FINGERS], 1):
        weights[nail_of == number] = 0
        weights[nail_of == number, column[f'{finger}3']] = 1
    return weights / weights.sum(-1, keepdims=True)


# ---------- Putting it together ----------

def finger_colors(points, nail_of):
    """
    For the colors: which finger each point is closest to (1 = thumb ... 5 = pinky), and how far
    past the line where that finger's color starts it is (negative = palm color).
    """
    distances = [thumb_shape(points)]
    past = [(points - THUMB[1]) @ unit(THUMB[2] - THUMB[1]) - 0.12]
    for finger in FINGERS:
        distances.append(finger_shape(points, KNUCKLES[finger], finger_directions(finger), LENGTHS[finger], RADIUS[finger]))
        past.append((points - KNUCKLES[finger]) @ finger_directions(finger)[0] - 0.72)
    part = np.where(nail_of > 0, nail_of, np.argmin(distances, 0) + 1)
    return part, np.choose(part - 1, past)


def make_hand_object(points, faces, nail_of, weights, skeleton):
    """Makes the Blender object, saves the extra facts export_hands.py needs, and connects the skeleton."""
    mesh = bpy.data.meshes.new('Hand')
    mesh.from_pydata(points.tolist(), [], faces)
    mesh.shade_smooth()
    hand = bpy.data.objects.new('Hand', mesh)
    bpy.context.scene.collection.objects.link(hand)
    hand.parent = skeleton

    part, past = finger_colors(points, nail_of)
    facts = {'finger': part, 'past_color_line': past, 'is_nail': nail_of > 0, 'down_the_arm': -points[:, 1]}
    for name, values in facts.items():
        mesh.attributes.new(name, 'FLOAT', 'POINT').data.foreach_set('value', values.astype(np.float32))

    palette = np.array([[(int(color[i:i + 2], 16) / 255) ** 2.2 for i in (1, 3, 5)] for color in PREVIEW_COLORS])
    colors = palette[np.where(past > 0, part, 0)]
    colors[nail_of > 0] = colors[nail_of > 0] * 0.3 + 0.7
    layer = mesh.color_attributes.new('Colors', 'FLOAT_COLOR', 'POINT')
    layer.data.foreach_set('color', np.c_[colors, np.ones(len(colors))].ravel().astype(np.float32))

    for number, name in enumerate(BONES):
        group = hand.vertex_groups.new(name=name)
        for i in np.nonzero(weights[:, number] > 0.004)[0]:
            group.add([int(i)], float(weights[i, number]), 'REPLACE')

    follow = hand.modifiers.new('Follow the skeleton', 'ARMATURE')
    follow.object = skeleton
    follow.use_deform_preserve_volume = True  # keeps fingers thick where they bend
    smooth = hand.modifiers.new('Smooth the skin at joints', 'CORRECTIVE_SMOOTH')
    smooth.iterations = 6
    return hand


# ---------- 5. Posing ----------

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
    points, faces = sculpt()
    points, faces, nail_of = add_nails(points, faces)
    weights = find_weights(points, faces, nail_of)
    skeleton = add_skeleton()
    make_hand_object(points, faces, nail_of, weights, skeleton)
    pose_every_letter(skeleton)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_FILE, compress=True)
    print(f'Signly: built a hand with {len(points)} points and posed it for {len(RECIPES["letters"])} letters')


main()
