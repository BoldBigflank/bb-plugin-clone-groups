## Clone Groups

Set up reusable "prefabs" in your model:

- Name a group `prefab_{name}` to define a template made of any cubes, meshes, or nested groups.
- Create a **Mesh** element and name it `i_{name}` (using the same `{name}`) to make it an **instance** of that prefab.

Whenever you edit the prefab, rename a group or mesh, undo/redo, or open a project, every matching instance mesh's geometry is automatically cleared and rebuilt from the prefab's current cubes and meshes. Cubes are converted to box geometry on the fly, and their UVs/textures carry over. The instance mesh itself - its name, origin, rotation, and visibility - is left untouched; only its vertices and faces are replaced, positioned using the instance's own origin/rotation. Move, rotate, or nest an `i_` mesh anywhere in the model and the baked geometry follows it.

Prefabs can even contain instances of other prefabs, nested as deep as you like - their baked geometry gets flattened right into the parent prefab's instances too. The only rule: a prefab can never contain an instance of itself (directly or through another prefab), since that would create an infinite loop - the plugin detects this automatically and skips the offending nested instance with a warning instead.

Use the **Sync Prefab Instances** action (Edit menu, and in the main toolbar) at any time to force an immediate re-sync of every instance.
