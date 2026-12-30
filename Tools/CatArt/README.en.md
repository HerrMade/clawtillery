# Characters for the Unreal version

[Deutsch](README.md) · **English** · [Clawtillery](../../README.en.md)

The eight head shapes, the joints and the face masks come from `Sculpt66.py`. The locally generated Blender file `Ensemble.blend` contains the sculpted heads and the shape keys for facial expressions. The engine adds eyes, nose, mouth, ears, accessories and fur when it builds the character. For the playable character, the X axis stays forward and the Y axis stays up.

## Recalculating the heads

1. Run this in the `Tools/CatArt` folder with Blender 4.5. `blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python Sculpt66.py`
2. The script calculates ambient occlusion in Cycles on the RTX 4090 with OptiX, otherwise on the CPU. It replaces `Ensemble.blend` and `sculpt.json`. Back up any manual changes to the Blender file separately beforehand. The automatic export reads the geometry from the script.
3. In the project root, run `node Tools/Sync-Core.cjs` and then `node Tools/Sync-Core.cjs --check`. The changes to eyes, ears and mouth are in `Portrait.patch.json`. The sync leaves the browser project unchanged. It expects the matching source version in the neighboring `clawtillery` folder.
4. The drawing layer in `runtime/Acting.cjs` positions the eyelids only while a frame is being rendered. `node --test Tools/Acting.test.cjs Tools/Expression.test.cjs` checks the return to the original pose, among other things.

## Regenerating the material

The eight source images from ComfyUI on Beast are in `plates`. They are sufficient for a local rebuild. Only if images are missing do you need to run `python Beast.py` and then `python Beast66.py` from this folder, the latter for the three additions Ruff, Silk and Tabby. Both scripts contain the prompts, the model and the seeds used.

`blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python Weave66.py` generates `Pelt.png`. Red contains fine fibers, green contains larger tufts of fur and blue contains the iris structure. Copy the file to `Tools/Surfaces/Pelt.png`. The regular Windows build checks the hash, imports changes into Unreal and rebuilds the materials.

The source files in this folder are not needed to play the game.

For an external ComfyUI machine, the environment variable `COMFYUI_URL` can be set before running the scripts. The default is the local instance on port 8188. The normal build works with the included source images.
