## Clone Groups

Set up reusable named groups in your model:

- Give each **Group** a unique name (e.g. `eyes`) to define a template of cubes, primitive meshes, or nested groups.
- Create a **Mesh** named `g_{name}` (same `{name}`) to make it an **instance** of that group.

Whenever you edit the group, rename a group or mesh, undo/redo, or open a project, every matching instance mesh's geometry is automatically cleared and rebuilt from the group's current cubes and meshes. The instance mesh itself — its name, origin, rotation, and visibility — is left untouched; only its vertices and faces are replaced. Move, rotate, or nest a `g_` mesh anywhere and the baked geometry follows it.

Groups can contain instances of other groups. A group must never contain an instance of itself (directly or through another group); the plugin detects cycles and skips the offending nested instance with a warning.

Use **Sync Prefab Instances** (main toolbar) to force an immediate re-sync.

### Export to W

**File → Export → Export to W** writes a `.js` ES module:

```js
export const models = { eyes: [ /* rows */ ], cat: [ /* rows */, ['g_eyes', …] ] }
```

Each row has 15 slots: type, name, size (w/h/d), position (x/y/z), rotation (rx/ry/rz), pivot (ox/oy/oz), color. Types are `c`, `s`, `p`, `cy`, `py`, or `g_{groupName}`. Named groups are dictionary keys; `g_` rows are placeholders a loader expands into the referenced group's meshes. The project-named export list includes every visible root object, including all root groups as `g_` rows. Group names must be unique; unknown types, missing targets, and cycles block the export.
