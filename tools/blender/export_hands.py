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
    2. facts about each point: which piece it's on, which color, and if it's part of a nail
    3. for each letter, where every point is: x, y, z

js/hand3d.js sends the .bin file to the graphics card exactly as it is.
"""

import json
import os
import sys

import bpy
import numpy as np

DATA_FOLDER = sys.argv[sys.argv.index('--') + 1]
# Positions are saved as whole numbers of this size, because they take half the space.
UNIT = 0.0005
JOINT_BONES = [f'{finger}{number}' for finger in ('thumb', 'index', 'middle', 'ring', 'pinky') for number in (1, 2, 3)]


def read_fact(mesh, name):
    """Reads one of the facts build_hand.py saved for every point."""
    values = np.empty(len(mesh.vertices), np.float32)
    mesh.attributes[name].data.foreach_get('value', values)
    return values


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
    triangles = [corner for face in mesh.polygons for corner in face.vertices]
    facts = np.stack([
        read_fact(mesh, 'number'), read_fact(mesh, 'color'), read_fact(mesh, 'is_nail'),
        np.zeros(len(mesh.vertices)),  # unused: the graphics card reads these in groups of four
    ], -1)

    positions, joints = [], {}
    for marker in sorted(scene.timeline_markers, key=lambda marker: marker.frame):
        scene.frame_set(marker.frame)
        posed = hand.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        points = np.array([vertex.co for vertex in posed.vertices])
        positions.append(np.round(points / UNIT).astype('<i2'))
        joints[marker.name] = joint_positions(skeleton)

    with open(os.path.join(DATA_FOLDER, 'hands3d.bin'), 'wb') as file:
        file.write(np.array(triangles, '<u2').tobytes())
        file.write(facts.astype('u1').tobytes())
        for block in positions:
            file.write(block.tobytes())
        size = file.tell()
    about = {'letters': ''.join(joints), 'points': len(mesh.vertices), 'corners': len(triangles), 'unit': UNIT, 'joints': joints}
    with open(os.path.join(DATA_FOLDER, 'hands3d.json'), 'w', encoding='utf8') as file:
        json.dump(about, file, separators=(',', ':'))
    print(f'Signly: saved {len(joints)} hands, {size / 1e6:.2f} MB')


main()
