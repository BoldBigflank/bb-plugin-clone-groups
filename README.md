# Clone Groups (Blockbench)

Reusable named groups with `g_` instance meshes, plus **Export to W** for a compact `models.js` dictionary.

## Prefab instances

- Name a **Group** uniquely (e.g. `eyes`, `mouth`) to define a template of cubes, primitive meshes, or nested groups.
- Create a **Mesh** named `g_{name}` (same `{name}` as the group) to instance that group. The plugin bakes the group's geometry into the mesh and keeps it in sync.

Use **Sync Prefab Instances** on the main toolbar to force a re-sync.

## Export to W

**File → Export → Export to W** writes an ES module shaped like:

```js
export const models = {
  eyes: [
    ['cy', , 4, 1, 4, -3, 10, -7.1, -71, -5, 16, -3, 10, -7.1, 1],
    // ...
  ],
  cat: [
    ['s', , 20, 16, 16, , 8, , , , , , 8, , 4],
    ['g_eyes', , , , , , , , , , , , , , 0],
  ],
}
```

Each row is always **15 slots**: `type, name, w, h, d, x, y, z, rx, ry, rz, ox, oy, oz, color`.

| Type | Meaning |
|------|---------|
| `c` | Cube |
| `s` | Sphere mesh (`sphere…`) |
| `p` | Plane mesh (`plane…`) |
| `cy` | Cylinder mesh (`cylinder…`) |
| `py` | Pyramid mesh (`pyramid…`) |
| `g_{name}` | Placeholder for the named group; the loader expands it into that group's rows |

Named groups become top-level keys. The project-named export list contains every root object,
including a `g_{name}` row for each root group. Nested groups and `g_` meshes are also emitted
as `g_` rows (not inlined). Zero values are omitted as empty slots for a smaller file. Object
and group visibility toggles in Blockbench are ignored - everything is exported regardless of
its current visibility state.

Export is blocked on blank/duplicate group names, unknown mesh types, missing `g_` targets, or cyclic group references.

## Build

```sh
npm install
npm run build
```

Output: `dist/clone_groups.js`.
