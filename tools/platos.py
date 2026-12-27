# Genera las imágenes de los sets virtuales: python -m pip install bpy && python tools/platos.py <carpeta> [ancho] [muestras] [set…]
# De cada set salen dos capas con la misma luz, el fondo y la mesa, y en qué zona queda cada pantalla.
import bpy, json, math, os, random, sys
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

out = sys.argv[1]; W = int(sys.argv[2]) if len(sys.argv) > 2 else 2560; SPP = int(sys.argv[3]) if len(sys.argv) > 3 else 64
only = sys.argv[4:]
os.makedirs(out, exist_ok=True)
front, screens = [], []

def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1,)

def mat(color, rough=0.5, metal=0.0, coat=0.0, emit=0.0):
    m = bpy.data.materials.new('m'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = srgb(color); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    if emit: b.inputs['Emission Color'].default_value = srgb(color); b.inputs['Emission Strength'].default_value = emit
    return m

def textured(kind, a, b, scale, rough=0.5, stretch=(1, 1, 1), bump=0.0, coat=0.0):
    m = mat(a, rough, 0, coat); t = m.node_tree; n = t.nodes; bs = n['Principled BSDF']
    co = n.new('ShaderNodeTexCoord'); mp = n.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = stretch
    t.links.new(co.outputs['Object'], mp.inputs['Vector'])
    ramp = n.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].color = srgb(a); ramp.color_ramp.elements[1].color = srgb(b)
    if kind == 'ladrillo':
        x = n.new('ShaderNodeTexBrick'); x.inputs['Color1'].default_value = srgb(a); x.inputs['Color2'].default_value = srgb(b); x.inputs['Mortar'].default_value = srgb('#5d5149')
        x.inputs['Scale'].default_value = scale; x.inputs['Mortar Size'].default_value = 0.012; x.inputs['Bias'].default_value = -0.2
        rot = mp.inputs['Rotation'].default_value; rot[0] = math.pi / 2
        t.links.new(mp.outputs['Vector'], x.inputs['Vector']); t.links.new(x.outputs[0], bs.inputs['Base Color']); h = x.outputs[1]
    else:
        x = n.new('ShaderNodeTexNoise'); x.inputs['Scale'].default_value = scale; x.inputs['Detail'].default_value = 8; x.inputs['Distortion'].default_value = 0.6 if kind == 'madera' else 0
        ramp.color_ramp.elements[0].position = 0.32; ramp.color_ramp.elements[1].position = 0.68
        t.links.new(mp.outputs['Vector'], x.inputs['Vector']); t.links.new(x.outputs[0], ramp.inputs[0]); t.links.new(ramp.outputs[0], bs.inputs['Base Color']); h = x.outputs[0]
    if bump:
        bu = n.new('ShaderNodeBump'); bu.inputs['Strength'].default_value = bump; bu.inputs['Distance'].default_value = 0.01; bu.invert = kind == 'ladrillo'
        t.links.new(h, bu.inputs['Height']); t.links.new(bu.outputs[0], bs.inputs['Normal'])
    return m

def finish(o, m, bevel, to_front):
    o.data.materials.append(m)
    if bevel:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 4
        for p in o.data.polygons: p.use_smooth = True
        o.modifiers.new('n', 'WEIGHTED_NORMAL')
    if to_front: front.append(o)
    return o

def box(x, y, z, w, d, h, m, bevel=0.0, rz=0.0, to_front=False):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z)); o = bpy.context.object; o.scale = (w, d, h); o.rotation_euler[2] = rz
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, m, bevel, to_front)

def cyl(x, y, z, r, h, m, bevel=0.0, to_front=False, sy=1.0, verts=96):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, location=(x, y, z), vertices=verts); o = bpy.context.object; o.scale[1] = sy
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o = finish(o, m, bevel, to_front)
    for p in o.data.polygons: p.use_smooth = abs(p.normal.z) < 0.5
    return o

def ball(x, y, z, r, m, sz=1.0):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=(x, y, z), segments=48, ring_count=24); o = bpy.context.object; o.scale[2] = sz
    for p in o.data.polygons: p.use_smooth = True
    o.data.materials.append(m); return o

def light(x, y, z, sx, sy, watts, color='#ffffff', at=(0, 0, 1)):
    d = bpy.data.lights.new('l', 'AREA'); d.shape = 'RECTANGLE'; d.size = sx; d.size_y = sy; d.energy = watts; d.color = srgb(color)[:3]
    o = bpy.data.objects.new('l', d); o.location = (x, y, z); o.rotation_euler = (Vector(at) - Vector((x, y, z))).to_track_quat('-Z', 'Y').to_euler()
    o.visible_camera = False; o.visible_glossy = False; bpy.context.collection.objects.link(o)

def screen(x, y, z, w, h, glow='#1c3a5c', power=0.5, frame='#0a0b0d', edge=0.05):
    box(x, y + 0.05, z, w + edge * 2, 0.08, h + edge * 2, mat(frame, 0.3, 0.6), 0.012)
    o = box(x, y - 0.0, z, w, 0.02, h, mat(glow, 0.25, 0, 0.3, power)); screens.append((x, y - 0.01, z, w, h)); return o

def room(floor, wall, wy=3.2, half=6.0, tall=4.6):
    box(0, 0, -0.05, 24, 24, 0.1, floor); box(0, wy + 0.1, tall / 2, half * 2, 0.2, tall, wall)
    box(-half, -2, tall / 2, 0.2, 14, tall, wall); box(half, -2, tall / 2, 0.2, 14, tall, wall); box(0, -2, tall + 0.05, half * 2, 14, 0.1, mat('#0c0d10', 0.9))

def news_desk(top, body, line, w=3.6, y=-2.2, h=0.98):
    # Sobre fino que vuela, cuerpo retranqueado y una línea de luz bajo el canto.
    box(0, y, h, w, 0.95, 0.055, top, 0.02, to_front=True)
    box(0, y + 0.06, h / 2 - 0.04, w * 0.86, 0.62, h - 0.14, body, 0.015, to_front=True)
    box(0, y - 0.26, h - 0.085, w * 0.86, 0.02, 0.022, line, to_front=True)
    box(0, y - 0.05, 0.03, w * 0.82, 0.6, 0.06, mat('#08090b', 0.4, 0.5), to_front=True)

def informativo():
    room(textured('ruido', '#12161d', '#181d26', 3, 0.16, coat=0.5), mat('#131c2a', 0.55))
    blue = mat('#4d9dff', emit=9); dim = mat('#1f5fc4', emit=2.2)
    for i in range(-5, 6):
        if -1 < i < 5: continue
        box(i * 0.92, 3.0, 2.2, 0.82, 0.18, 4.2, textured('ruido', '#1b2a40', '#22344f', 2, 0.38), 0.015)
    for x in (-1.32, 5.1): box(x, 2.98, 2.2, 0.035, 0.05, 4.2, blue)
    for x in (-3.22, -4.14): box(x, 2.94, 2.2, 0.02, 0.05, 4.2, dim)
    box(1.9, 3.0, 2.2, 6.2, 0.12, 4.2, mat('#0f1826', 0.45, 0.2))
    screen(1.72, 2.72, 2.12, 4.5, 2.53, '#17395f', 0.55)
    box(0, 2.2, 0.06, 11.5, 0.05, 0.05, blue); box(0, 2.7, 0.03, 11.5, 1.0, 0.1, mat('#0d1119', 0.3, 0.3), 0.01)
    news_desk(mat('#d7dde6', 0.12, 0, 0.8), textured('ruido', '#1c3353', '#24426b', 2, 0.25, coat=0.6), blue)
    light(-3, -5, 4.3, 2.5, 1.2, 190, '#fff2e2', (0, -1, 1)); light(3.5, -4.5, 4.3, 2.5, 1.2, 130, '#eaf2ff', (0, 1, 1)); light(0, 1.6, 4.4, 8, 0.6, 130, '#7fb2ff', (0, 3, 1.2))

def entrevista():
    room(textured('madera', '#4a3626', '#6a4e36', 3, 0.28, (0.35, 5, 1), 0.05, 0.3), mat('#25303a', 0.7))
    slat = textured('madera', '#6b4a30', '#8d6644', 4, 0.45, (6, 6, 0.6), 0.05); warm = mat('#ffc58a', emit=5)
    box(0, 3.05, 2.2, 12, 0.1, 4.4, mat('#171310', 0.8))
    for s in (-1, 1):
        for i in range(17): box(s * (1.95 + i * 0.17), 2.93, 2.2, 0.095, 0.12, 4.3, slat, 0.006)
        box(s * 1.8, 2.9, 2.2, 0.03, 0.05, 4.3, warm)
    box(0, 2.95, 2.2, 3.5, 0.14, 4.3, textured('ruido', '#2b3843', '#33434f', 2, 0.6), 0.01)
    screen(0, 2.75, 2.15, 2.9, 1.63, '#2a4b5c', 0.5)
    box(0, 2.5, 0.05, 3.6, 0.5, 0.1, slat, 0.01); box(0, 2.24, 0.05, 3.6, 0.02, 0.03, warm)
    leaf = mat('#2f5a37', 0.5)
    for x in (-3.9, 3.9):
        cyl(x, 2.0, 0.28, 0.24, 0.56, mat('#e6e1d8', 0.5), 0.02); random.seed(5)
        for k in range(46):
            a = random.random() * 6.28; l = 0.5 + random.random() * 0.75; t = 0.18 + random.random() * 0.75
            bpy.ops.mesh.primitive_uv_sphere_add(radius=1, segments=14, ring_count=8, location=(x + math.cos(a) * math.sin(t) * l * 0.62, 2.0 + math.sin(a) * math.sin(t) * l * 0.62, 0.55 + math.cos(t) * l * 0.95))
            o = bpy.context.object; o.scale = (0.055, 0.012, 0.3); o.rotation_euler = (0, t, a); o.data.materials.append(leaf)
            for p in o.data.polygons: p.use_smooth = True
    news_desk(textured('madera', '#7a5436', '#9c7048', 4, 0.22, (0.5, 7, 1), 0.02, 0.6), mat('#33404a', 0.35, 0, 0.4), warm, 4.4)
    light(-3.2, -5, 4.2, 2.2, 1.2, 180, '#fff0dd', (-0.5, -1, 1)); light(3.2, -5, 4.2, 2.2, 1.2, 180, '#fff0dd', (0.5, -1, 1)); light(0, 1.5, 4.4, 7, 0.5, 120, '#ffdcb0', (0, 3, 1.5))

def loft():
    room(textured('madera', '#7b5c40', '#99755a', 3, 0.35, (0.3, 4.5, 1), 0.06, 0.2), textured('ladrillo', '#8d4f3b', '#a5634b', 3.4, 0.85, bump=0.7))
    wood = textured('madera', '#5a3d27', '#795539', 4, 0.42, (0.8, 6, 6), 0.05); iron = mat('#17181a', 0.45, 0.7); random.seed(11)
    colors = ['#c9b68c', '#355a6d', '#a4452f', '#e2ddd2', '#50614a', '#26313a', '#d08a3e', '#7c8f99']
    for z in (0.75, 1.45, 2.15, 2.85):
        box(-3.05, 2.86, z, 3.0, 0.38, 0.05, wood, 0.006); x = -4.45
        while x < -1.75:
            if random.random() < 0.24: x += 0.12 + random.random() * 0.4; continue
            w = 0.03 + random.random() * 0.045; hh = 0.24 + random.random() * 0.2
            box(x + w / 2, 2.84, z + 0.025 + hh / 2, w, 0.22 + random.random() * 0.06, hh, mat(random.choice(colors), 0.7), 0.004); x += w + 0.003
    for x in (-4.57, -1.53): box(x, 2.86, 1.7, 0.04, 0.38, 3.2, iron)
    ball(-2.2, 2.75, 2.31, 0.13, mat('#d9d3c6', 0.35)); cyl(-3.9, 2.75, 1.62, 0.09, 0.3, mat('#3b6a72', 0.25, 0, 0.6), 0.02)
    screen(1.85, 2.9, 2.0, 3.0, 1.69, '#31434a', 0.45)
    box(1.85, 2.72, 0.45, 3.5, 0.5, 0.55, wood, 0.012); box(1.85, 2.46, 0.45, 0.012, 0.01, 0.5, iron)
    for x in (0.32, 3.38): box(x, 2.72, 0.09, 0.05, 0.4, 0.18, iron)
    ball(3.15, 2.7, 0.98, 0.16, mat('#ffd9a0', emit=7)); cyl(3.15, 2.7, 0.78, 0.05, 0.12, iron)
    for x in (-0.55, 4.25):
        cyl(x, 1.7, 3.95, 0.008, 1.3, iron); cyl(x, 1.7, 3.28, 0.17, 0.2, iron, 0.02); ball(x, 1.7, 3.16, 0.075, mat('#ffcf8f', emit=30))
    box(-0.6, -2.2, 0.98, 3.4, 0.9, 0.07, textured('madera', '#8a6241', '#b08358', 3, 0.3, (0.5, 6, 1), 0.04, 0.4), 0.012, to_front=True)
    for x in (-2.1, 0.9): box(x, -2.2, 0.47, 0.06, 0.75, 0.95, iron, 0.006, to_front=True)
    cyl(0.55, -2.12, 1.07, 0.042, 0.1, mat('#ece6da', 0.3, 0, 0.6), 0.006, to_front=True)
    light(-3.5, -5, 4.2, 2.6, 1.4, 190, '#fff0df', (-0.5, 0, 1)); light(4.5, -3, 4.0, 1.5, 1.5, 110, '#ffe2bd', (1, 3, 1)); light(-3, 0.8, 4.3, 3, 0.4, 50, '#ffd9a8', (-3, 3, 1.5))

def deportes():
    room(textured('ruido', '#0d0e12', '#14161b', 3, 0.1, coat=0.7), mat('#0f1116', 0.5))
    hot = mat('#ff4a24', emit=8); cold = mat('#e8eefc', emit=6); panel = mat('#1a1d25', 0.3, 0.5)
    for s in (-1, 1):
        for i in range(4):
            o = box(s * (1.35 + i * 1.28), 3.0 - i * 0.02, 2.2, 0.09, 0.08, 5.4, hot if i % 2 == 0 else cold); o.rotation_euler[1] = s * 0.32
            o = box(s * (1.35 + i * 1.28 + 0.36), 3.06, 2.2, 0.52, 0.1, 5.4, panel); o.rotation_euler[1] = s * 0.32
        screen(s * 2.62, 2.45, 2.15, 2.55, 1.44, '#3a2222', 0.5)
        box(s * 2.62, 2.5, 1.36, 2.65, 0.05, 0.02, hot)
    box(0, 3.0, 2.2, 1.9, 0.1, 4.4, mat('#15181f', 0.35, 0.4))
    for r, m in ((3.4, hot), (3.36, mat('#0c0d11', 0.12, 0, 0.8))): cyl(0, -0.4, 0.02 if m is hot else 0.045, r, 0.05, m, sy=0.72)
    cyl(0, -2.0, 0.98, 1.25, 0.055, mat('#f1f3f7', 0.12, 0, 0.8), 0.015, True, 0.55); cyl(0, -1.98, 0.48, 0.95, 0.9, mat('#2a2e38', 0.25, 0.3, 0.6), 0.01, True, 0.52)
    cyl(0, -1.98, 0.9, 0.965, 0.03, hot, 0, True, 0.525); cyl(0, -1.98, 0.08, 0.965, 0.03, hot, 0, True, 0.525)
    light(-3, -5, 4.3, 2.4, 1.2, 170, '#ffffff', (0, -1, 1)); light(3, -5, 4.3, 2.4, 1.2, 170, '#eef3ff', (0, -1, 1)); light(0, 1.2, 4.4, 8, 0.5, 90, '#ff9a7a', (0, 3, 1))

def presentacion():
    room(mat('#dfe4e8', 0.22, 0, 0.3), mat('#dde3e8', 0.8))
    for i in range(13): box(-5.4 + i * 0.9, 3.05, 2.3, 0.86, 0.12, 4.4, mat('#e6ebef' if i % 2 else '#dbe2e7', 0.6), 0.012)
    glow = mat('#ffffff', emit=4)
    box(-0.95, 2.86, 2.08, 5.28, 0.1, 3.06, mat('#b9c4cc', 0.4, 0.3), 0.03); screen(-0.95, 2.74, 2.08, 5.0, 2.81, '#5f7f92', 0.55, '#20262b', 0.04)
    box(0, 2.55, 0.1, 12, 1.1, 0.2, mat('#c5ced5', 0.35, 0, 0.3), 0.02); box(0, 1.99, 0.03, 12, 0.02, 0.03, glow)
    box(0, 2.5, 4.45, 12, 0.3, 0.06, glow)
    light(-3, -5, 4.4, 3, 1.6, 170, '#ffffff', (0, 0, 1)); light(3.2, -5, 4.4, 3, 1.6, 190, '#fff8ee', (2, 0, 1)); light(0, 0.5, 4.4, 9, 1, 110, '#eef6ff', (0, 3, 1))

SETS = {f.__name__: f for f in (informativo, entrevista, loft, deportes, presentacion)}
data = {}
for name, build in SETS.items():
    if only and name not in only: continue
    bpy.ops.wm.read_factory_settings(use_empty=True); front.clear(); screens.clear()
    s = bpy.context.scene; build()
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); cam.data.lens = 34; cam.location = (0, -7.1, 1.6); cam.rotation_euler = (math.pi / 2, 0, 0); cam.data.shift_y = 0.012
    bpy.context.collection.objects.link(cam); s.camera = cam
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.07, 0.08, 0.1, 1)
    s.render.engine = 'CYCLES'; c = s.cycles; c.samples = SPP; c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.max_bounces = 6; c.caustics_reflective = c.caustics_refractive = False; c.sample_clamp_indirect = 6
    r = s.render; r.resolution_x = W; r.resolution_y = W * 9 // 16; r.resolution_percentage = 100; r.image_settings.color_depth = '8'; r.threads_mode = 'FIXED'; r.threads = int(os.environ.get('HILOS', '4'))
    s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Base Contrast'; s.view_settings.exposure = 0.75
    for o in front: o.visible_camera = False
    r.image_settings.file_format = 'PNG'; r.filepath = f'{out}/{name}.png'; bpy.ops.render.render(write_still=True)
    if front:
        for o in bpy.data.objects:
            if o.type == 'MESH': o.visible_camera = o in front
        r.film_transparent = True; r.image_settings.color_mode = 'RGBA'; r.filepath = f'{out}/{name}-mesa.png'; bpy.ops.render.render(write_still=True)
    pos = []
    for (x, y, z, ww, hh) in screens:
        a = world_to_camera_view(s, cam, Vector((x - ww / 2, y, z + hh / 2))); b = world_to_camera_view(s, cam, Vector((x + ww / 2, y, z - hh / 2)))
        pos.append([round(v * 100, 2) for v in (a.x, 1 - a.y, b.x - a.x, a.y - b.y)])
    data[name] = pos; print('SET', name, pos, flush=True)
