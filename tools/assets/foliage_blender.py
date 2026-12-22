"""Render the foliage atlas and turf tile in Blender/Cycles.
   blender -b --factory-startup -P tools/assets/foliage_blender.py -- <tmp-dir>
Then run tools/assets/trees.py <tmp-dir> to pack them and grow the tree meshes."""
import bpy, math, random, sys
from mathutils import Vector, Matrix, noise
OUT = sys.argv[sys.argv.index('--') + 1]


def reset(size, spp=64):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        try:
            p.compute_device_type = t; p.get_devices()
            for d in p.devices: d.use = True
            s.cycles.device = 'GPU'; break
        except Exception: pass
    s.cycles.samples = spp; s.cycles.use_denoising = False
    s.render.resolution_x = s.render.resolution_y = size
    s.render.film_transparent = True
    s.render.image_settings.color_mode = 'RGBA'; s.render.image_settings.color_depth = '8'
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); s.collection.objects.link(cam); s.camera = cam
    cam.data.type = 'ORTHO'; cam.location = (0, 0, 5)
    return s, cam


def leaf_material(rough=.55):
    m = bpy.data.materials.new('leaf'); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    a = n.new('ShaderNodeVertexColor'); a.layer_name = 'Col'
    b = n['Principled BSDF']; b.inputs['Roughness'].default_value = rough; b.inputs['Specular IOR Level'].default_value = .15
    l.new(a.outputs[0], b.inputs['Base Color'])
    t = n.new('ShaderNodeBsdfTranslucent'); l.new(a.outputs[0], t.inputs[0])
    mix = n.new('ShaderNodeMixShader'); mix.inputs[0].default_value = .25
    l.new(b.outputs[0], mix.inputs[1]); l.new(t.outputs[0], mix.inputs[2])
    l.new(mix.outputs[0], n['Material Output'].inputs[0])
    return m


def normal_material():
    m = bpy.data.materials.new('nrm'); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    g = n.new('ShaderNodeNewGeometry')
    v = n.new('ShaderNodeVectorMath'); v.operation = 'MULTIPLY_ADD'; v.inputs[1].default_value = (.5,) * 3; v.inputs[2].default_value = (.5,) * 3
    e = n.new('ShaderNodeEmission')
    l.new(g.outputs['Normal'], v.inputs[0]); l.new(v.outputs[0], e.inputs[0]); l.new(e.outputs[0], n['Material Output'].inputs[0])
    return m


class Mesh:
    def __init__(s): s.v, s.f, s.c = [], [], []
    def add(s, verts, faces, cols):
        o = len(s.v); s.v += verts; s.f += [tuple(i + o for i in f) for f in faces]; s.c += cols
    def build(s, mat):
        me = bpy.data.meshes.new('m'); me.from_pydata(s.v, [], s.f); me.update()
        a = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        a.data.foreach_set('color', [x for c in s.c for x in (*c, 1)])
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        o = bpy.data.objects.new('m', me); bpy.context.scene.collection.objects.link(o); me.materials.append(mat); return o


def shoot(s, obj, name):
    s.view_settings.view_transform = 'Standard'
    s.render.filepath = f'{OUT}/{name}_c.png'; bpy.ops.render.render(write_still=True)
    obj.data.materials[0] = normal_material(); s.view_settings.view_transform = 'Raw'
    s.render.filepath = f'{OUT}/{name}_n.png'; bpy.ops.render.render(write_still=True)


def outline(kind, t):
    """Half-width of a leaf at t along its blade."""
    if kind == 'linden': return .50 * math.sin(math.pi * min(1, t ** .62)) ** .8 * (1 + .05 * math.sin(t * 60))
    if kind == 'plane':  return (.50 * math.sin(math.pi * t ** .75) ** .7) * (.68 + .42 * abs(math.sin(t * 8.2 + .5)))
    return .24 * math.sin(math.pi * t ** .8) ** .9


def leaf(mesh, rnd, pos, ang, size, kind, base, tilt, z):
    seg = 12
    droop = rnd.uniform(.05, .4); fold = rnd.uniform(.12, .45)
    M = Matrix.Translation(Vector((pos[0], pos[1], z))) @ Matrix.Rotation(ang, 4, 'Z') @ Matrix.Rotation(tilt[0], 4, 'X') @ Matrix.Rotation(tilt[1], 4, 'Y')
    h = rnd.uniform(-.03, .03); b = rnd.uniform(.72, 1.28)
    v, f, c = [], [], []
    for i in range(seg + 1):
        t = i / seg; w = max(outline(kind, t), .004)
        for k, q in enumerate((-1, -.5, 0, .5, 1)):
            vein = .0022 * math.sin(t * 40 - abs(q) * 9)
            v.append(M @ Vector((t * size, q * w * size, (abs(q) * w * fold - droop * t * t * .4 + vein) * size)))
            mid = 1.28 if k == 2 else 1.0
            edge = 1 - .10 * abs(q) + .035 * math.sin(t * 40 - abs(q) * 9)
            c.append(tuple(max(0, x) for x in ((base[0] + h) * b * mid * edge, base[1] * b * mid * edge, base[2] * b * edge)))
    for i in range(seg):
        for k in range(4):
            a = i * 5 + k; f.append((a, a + 5, a + 6, a + 1))
    mesh.add(v, f, c)


def twig(mesh, p, q, r0, r1, z=0):
    d = (Vector(q) - Vector(p)); n = Vector((-d.y, d.x)).normalized()
    v = [Vector((p[0] + n.x * r0, p[1] + n.y * r0, z)), Vector((p[0] - n.x * r0, p[1] - n.y * r0, z)), Vector((q[0] - n.x * r1, q[1] - n.y * r1, z)), Vector((q[0] + n.x * r1, q[1] + n.y * r1, z)),
         Vector((p[0], p[1], z + r0)), Vector((q[0], q[1], z + r1))]
    mesh.add(v, [(0, 4, 5, 3), (4, 1, 2, 5)], [(.10, .075, .05)] * 6)


def sprig(name, seed, kind, size, base, n_side, per):
    """A leafy spray one unit tall, stem entering at the bottom centre."""
    s, cam = reset(1024); cam.data.ortho_scale = 1; cam.location = (0, .5, 5)
    rnd = random.Random(seed); m = Mesh(); leaves = []
    stem = [(0, 0)]
    for i in range(1, 11): stem.append((stem[-1][0] + rnd.uniform(-.018, .018), i * .078))
    for i in range(10): twig(m, stem[i], stem[i + 1], .009 - i * .0006, .0085 - i * .0006)
    for i in range(n_side):
        t = .12 + .82 * i / n_side; k = t * 10; a = int(min(9, k)); o = Vector(stem[a]).lerp(Vector(stem[a + 1]), k - a)
        side = 1 if i % 2 else -1
        L = (.44 * math.sin(math.pi * min(.97, t * .72 + .2)) + .04) * rnd.uniform(.8, 1.08); an = math.pi / 2 - side * rnd.uniform(.7, 1.15)
        prev = o
        for j in range(per):
            an += side * rnd.uniform(-.04, .14)
            nx = prev + Vector((math.cos(an), math.sin(an))) * L / per; twig(m, prev, nx, .004, .0032, .002)
            for sd in (-1, 1): leaves.append((nx, an + sd * rnd.uniform(.5, 1.2)))
            prev = nx
        leaves.append((prev, an))
    for j in range(6): leaves.append((Vector(stem[-1 - j % 3]), math.pi / 2 + rnd.uniform(-1.1, 1.1)))
    rnd.shuffle(leaves)
    for i, (p, a) in enumerate(leaves):
        z = .01 + .16 * i / len(leaves)
        sz = size * rnd.uniform(.7, 1.15)
        x, y = p[0] + math.cos(a) * sz, p[1] + math.sin(a) * sz
        if abs(x) > .485 or y > .985 or y < .012 or abs(p[0]) > .47: continue
        leaf(m, rnd, p, a, sz, kind, base, (rnd.gauss(0, .5), rnd.gauss(0, .38)), z)
    shoot(s, m.build(leaf_material()), name)


def frond():
    s, cam = reset(1024); cam.data.ortho_scale = 1; cam.location = (0, .5, 5)
    rnd = random.Random(5); m = Mesh()
    for i in range(24): twig(m, (0, i / 27), (0, (i + 1) / 27), .011 * (1 - i / 25), .011 * (1 - (i + 1) / 25), .04)
    n = 74
    for i in range(n):
        t = i / n
        for sd in (-1, 1):
            y0 = .05 + .80 * t + rnd.uniform(-.004, .004)
            L = (.47 * math.sin(math.pi * (t * .80 + .16)) ** .7) * rnd.uniform(.9, 1.04)
            a = .22 + .95 * t ** 1.6 + rnd.uniform(-.07, .07); g = rnd.uniform(.75, 1.2); dry = rnd.random() < .05
            v, f, c = [], [], []
            for k in range(9):
                u = k / 8; aa = a - .5 * u * u * (1 - t); w = .0078 * (1 - u ** 2.4) * min(1, .5 + 4 * u) + .0004
                x = sd * L * u * math.cos(aa); y = y0 + L * u * math.sin(aa) - .05 * u * u
                if y > .995: y = .995
                nx, ny = -math.sin(aa) * sd, math.cos(aa); z = .035 - .07 * u * u + rnd.uniform(-.002, .002)
                for q in (-1, 0, 1):
                    v.append(Vector((x + nx * q * w, y + ny * q * w, z + (.004 if q == 0 else 0))))
                    col = (.20, .16, .07) if dry else (.062, .118, .028)
                    c.append(tuple(e * g * (1.35 if q == 0 else 1) for e in col))
            for k in range(8):
                for q in range(2):
                    b = k * 3 + q; f.append((b, b + 3, b + 4, b + 1))
            m.add(v, f, c)
    shoot(s, m.build(leaf_material(.45)), 'frond')


def turf():
    T = 1.5  # metres per tile
    s, cam = reset(1024, 96); cam.data.ortho_scale = T; cam.location = (T / 2, T / 2, 5)
    rnd = random.Random(3); m = Mesh()
    soil = []
    m.add([Vector((-1, -1, 0)), Vector((3, -1, 0)), Vector((3, 3, 0)), Vector((-1, 3, 0))], [(0, 1, 2, 3)], [(.055, .042, .024)] * 4)
    TAU = math.tau
    def field(x, y, k, o):  # periodic noise on a torus
        a, b = x / T * TAU, y / T * TAU
        return noise.noise(Vector((math.cos(a) * k + o, math.sin(a) * k + math.cos(b) * k, math.sin(b) * k - o)))
    for i in range(52000):
        x, y = rnd.random() * T, rnd.random() * T
        clump = field(x, y, 2.3, 4) + .6 * field(x, y, 6, 9)
        L = rnd.uniform(.028, .062) * (1 + .5 * clump); w = rnd.uniform(.0013, .0024)
        a = rnd.random() * TAU; lean = rnd.uniform(.35, 1.1)
        dry = rnd.random() < .10 + .10 * max(0, -clump)
        g = rnd.uniform(.7, 1.3); yel = rnd.uniform(0, 1) ** 2 * .05
        col = (.30 * g, .235 * g, .10 * g) if dry else ((.078 + yel) * g, .165 * g, .030 * g)
        vs = []; cs = []
        for k in range(4):
            u = k / 3; r = L * math.sin(lean * u) ; z = L * u * math.cos(lean * u * .8) * .8; ww = w * (1 - .92 * u ** 1.6)
            for q in (-1, 1):
                vs.append((x + math.cos(a) * r - math.sin(a) * q * ww, y + math.sin(a) * r + math.cos(a) * q * ww, z)); cs.append(tuple(e * (.55 + .6 * u) for e in col))
        fs = [(0, 1, 3, 2), (2, 3, 5, 4), (4, 5, 7, 6)]
        ox = [0] + ([T] if x < .08 else []) + ([-T] if x > T - .08 else []); oy = [0] + ([T] if y < .08 else []) + ([-T] if y > T - .08 else [])
        for dx in ox:
            for dy in oy: m.add([Vector((p[0] + dx, p[1] + dy, p[2])) for p in vs], fs, cs)
    shoot(s, m.build(leaf_material(.6)), 'turf')


def tuft():
    """Side-on clump of blades for the near-field grass cards."""
    s, cam = reset(512); cam.data.ortho_scale = 1; cam.location = (0, .5, 5)
    rnd = random.Random(12); m = Mesh()
    for i in range(170):
        x = rnd.gauss(0, .19); L = rnd.uniform(.35, .95) * math.exp(-x * x * 4); lean = rnd.gauss(x * 1.3, .28); w = rnd.uniform(.006, .011)
        g = rnd.uniform(.7, 1.3); col = (.29 * g, .23 * g, .10 * g) if rnd.random() < .1 else ((.08 + rnd.random() * .04) * g, .165 * g, .03 * g)
        v, c = [], []
        for k in range(7):
            u = k / 6; px = x + math.sin(lean * u) * L * u; py = L * u * math.cos(lean * u * .7); ww = w * (1 - .95 * u ** 1.7)
            for q in (-1, 1):
                v.append(Vector((max(-.49, min(.49, px + q * ww)), min(.985, py), i * .002 + q * .002))); c.append(tuple(e * (.35 + .8 * u) for e in col))
        m.add(v, [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(6)], c)
    shoot(s, m.build(leaf_material(.6)), 'tuft')


sprig('linden', 1, 'linden', .098, (.060, .118, .026), 18, 5)
sprig('plane', 2, 'plane', .132, (.080, .135, .034), 15, 4)
sprig('small', 3, 'small', .086, (.088, .150, .038), 21, 7)
frond(); turf(); tuft()
