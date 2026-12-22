"""
export_hands.py
---------------
Saves the 26 posed hands from signly-hand.blend for the app. Don't run this file yourself.
Run  npm run hands  (see build-hands.mjs).

It writes two files:
  data/hands3d.json  what's in the other file (how many points, which letters), and where
                     the joints ended up, so a test can compare them with the recipes
  data/hands3d.bin   the shapes, as plain numbers packed one after another:
    1. the triangles: 3 point numbers each. They're the same for every letter.
    2. facts about each point: finger, how far past the color line, is it a nail, how visible (arm)
    3. for each letter, where every point is: x, y, z
    4. for each letter, which way the skin faces at every point, and how much light gets in there

js/hand3d.js sends the .bin file to the graphics card exactly as it is.
"""

import json
import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

DATA_FOLDER = sys.argv[sys.argv.index('--') + 1]
# Positions are saved as whole numbers of this size, because they take half the space.
UNIT = 0.0005
# The arm fades out between these two distances below the wrist.
ARM_FADE = (1.0, 2.5)
# To see how much light reaches a point, we look in this many directions...
LIGHT_RAYS = 64
# ...and count something as blocking the light if it's closer than this.
LIGHT_REACH = 2.2

JOINT_BONES = [f'{finger}{number}' for finger in ('thumb', 'index', 'middle', 'ring', 'pinky') for number in (1, 2, 3)]


def read_fact(mesh, name):
    """Reads one of the facts build_hand.py saved for every point."""
    values = np.empty(len(mesh.vertices), np.float32)
    mesh.attributes[name].data.foreach_get('value', values)
    return values


def ray_directions():
    """Directions spread evenly over half a ball (around z). The spiral is how sunflowers place seeds."""
    number = np.arange(LIGHT_RAYS) + 0.5
    height = np.sqrt(1 - number / LIGHT_RAYS)  # more rays go straight out, where light matters most
    around = number * np.pi * (3 - np.sqrt(5))
    flat = np.sqrt(1 - height ** 2)
    return np.stack([flat * np.cos(around), flat * np.sin(around), height], -1)


def light_at(points, normals, faces):
    """How open each point is to light: 1 = nothing in the way, 0 = deep in a crease."""
    tree = BVHTree.FromPolygons(points.tolist(), faces)
    rays = ray_directions()
    light = np.empty(len(points))
    for i, (point, normal) in enumerate(zip(points, normals)):
        # Aim the half ball the way the skin faces.
        turn = Vector((0, 0, 1)).rotation_difference(Vector(normal)).to_matrix()
        start = Vector(point + normal * 0.02)
        light[i] = np.mean([
            1 if distance is None else distance / LIGHT_REACH
            for ray in rays @ np.array(turn).T
            for distance in [tree.ray_cast(start, Vector(ray), LIGHT_REACH)[3]]
        ])
    return light


def joint_positions(skeleton):
    """The 21 hand points in MediaPipe's order: the wrist, then 4 for each finger."""
    bones = skeleton.pose.bones
    points = [bones['hand'].head]
    for name in JOINT_BONES:
        points.append(bones[name].head)
        if name.endswith('3'):
            points.append(bones[name].tail)
    return [[round(value, 3) for value in point] for point in points]


def main():
    """Goes through the letters one frame at a time and writes both files."""
    scene = bpy.context.scene
    hand, skeleton = bpy.data.objects['Hand'], bpy.data.objects['Skeleton']
    mesh = hand.data
    down_the_arm = read_fact(mesh, 'down_the_arm')
    # The arm goes last. It's partly see-through, so whatever is behind it has to be drawn first.
    faces = sorted((tuple(face.vertices) for face in mesh.polygons), key=lambda face: max(down_the_arm[list(face)]) > ARM_FADE[0])
    # Graphics cards only draw triangles, so cut each four-sided face in two.
    triangles = [corner for a, b, c, d in faces for corner in (a, b, c, a, c, d)]

    facts = np.stack([
        read_fact(mesh, 'finger'),
        np.clip(read_fact(mesh, 'past_color_line') + 0.5, 0, 1) * 255,  # 127 is exactly on the line
        read_fact(mesh, 'is_nail') * 255,
        np.clip((ARM_FADE[1] - down_the_arm) / (ARM_FADE[1] - ARM_FADE[0]), 0, 1) * 255,
    ], -1)

    positions, skins, joints = [], [], {}
    for marker in sorted(scene.timeline_markers, key=lambda marker: marker.frame):
        scene.frame_set(marker.frame)
        posed = hand.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        points = np.array([vertex.co for vertex in posed.vertices])
        normals = np.array([vertex.normal for vertex in posed.vertices])
        light = light_at(points, normals, faces)
        positions.append(np.round(points / UNIT).astype('<i2'))
        skins.append(np.round(np.c_[normals, light] * 127).astype('i1'))
        joints[marker.name] = joint_positions(skeleton)

    with open(os.path.join(DATA_FOLDER, 'hands3d.bin'), 'wb') as file:
        file.write(np.array(triangles, '<u2').tobytes())
        file.write(np.round(facts).astype('u1').tobytes())
        for block in positions + skins:
            file.write(block.tobytes())
        size = file.tell()
    about = {'letters': ''.join(joints), 'points': len(mesh.vertices), 'corners': len(triangles), 'unit': UNIT, 'joints': joints}
    with open(os.path.join(DATA_FOLDER, 'hands3d.json'), 'w', encoding='utf8') as file:
        json.dump(about, file, separators=(',', ':'))
    print(f'Signly: saved {len(joints)} hands, {size / 1e6:.2f} MB')


main()
