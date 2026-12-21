# 3D Model Credits

- **Fish models (`Copilot3D-fish.glb`, `Copilot3D-fish2.glb`, `Copilot3D-fish3.glb`)**
  - Generated with experimental Microsoft Copilot 3D (`https://copilot.microsoft.com/labs/experiments/3d-generations`).
  - Simplified and compressed with glTF Transform, meshoptimizer, and WebP (`scripts/optimize-fish-assets.mjs`).

- **Visiting cat (`cat.glb`)**
  - Source: [Bengal Cat](https://mint.gg/free-3d-models/bengal-cat) from [mintdotgg/free-3d-models](https://github.com/mintdotgg/free-3d-models).
  - License: [CC0 1.0 Universal (Public Domain)](https://creativecommons.org/publicdomain/zero/1.0/) — no attribution required, credited here for transparency.
  - Modifications: welded UV-seam duplicates, UV-delimited decimation (19,396 -> 10,666 triangles), normalized scale (0.35 m ear-tip height, paws grounded at `y = 0`), rigged with a 21-bone quadruped armature in Blender, and compressed with glTF Transform (`meshopt` high + 1024×1024 WebP textures, 374,632 bytes).
