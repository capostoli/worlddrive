"""repack.py -- in.glb out.glb [max px] [largest px for ground]: shrink a self-contained site: smaller WebP textures, meshopt geometry."""
import bpy, sys
a = sys.argv[sys.argv.index('--') + 1:]; big = int(a[2]) if len(a) > 2 else 1024; ground = int(a[3]) if len(a) > 3 else 2048
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=a[0])
for im in bpy.data.images:
    w, h = im.size; top = ground if 'ground' in im.name.lower() else big
    if max(w, h) > top: k = top / max(w, h); im.scale(max(1, int(w * k)), max(1, int(h * k)))
kw = dict(filepath=a[1], export_format='GLB', export_image_format='WEBP', export_image_quality=80, export_meshopt_compression_enable=True)
bpy.ops.export_scene.gltf(**kw)
