// The published blockbench-types package doesn't reliably declare the global `THREE`
// (it ships a broken `declare global` block), even though Blockbench always provides it
// at runtime. Declare it loosely here so the rest of the file can use it without imports.
declare const THREE: any;

// blockbench-types' Mesh declaration omits `origin`, even though it exists at runtime (it's
// used by Mesh.transferOrigin/getWorldCenter) - merge it in so it's typed like Cube/Group.
// This file is a module (it has exports), so the augmentation must be wrapped in
// `declare global` - otherwise it would just shadow the real ambient `Mesh` type locally.
declare global {
    interface Mesh {
        origin: ArrayVector3;
    }
}

const PREFAB_PREFIX = 'prefab_';
const INSTANCE_PREFIX = 'i_';

interface InstanceInfo {
    mesh: Mesh;
    key: string;
}

type NodeColor = 'gray' | 'black';

interface BrokenEdge {
    from: string;
    to: string;
}

// Cache of the last known content signature per prefab (keyed by the prefab group's uuid),
// used to avoid re-baking instances when the prefab hasn't actually changed.
const lastPrefabSignatures = new Map<string, string>();
// Debounce keys so repeated warnings aren't shown on every single edit while a problem persists.
let lastDuplicateWarningKey = '';
let lastCycleWarningKey = '';
let syncing = false;

function getPrefabKey(name: string): string | undefined {
    if (name.startsWith(PREFAB_PREFIX) && name.length > PREFAB_PREFIX.length) {
        return name.slice(PREFAB_PREFIX.length);
    }
    return undefined;
}

function getInstanceSuffix(name: string): string | undefined {
    if (name.startsWith(INSTANCE_PREFIX) && name.length > INSTANCE_PREFIX.length) {
        return name.slice(INSTANCE_PREFIX.length);
    }
    return undefined;
}

// Element names aren't required to be unique in Blockbench, but users may still end up with
// extra disambiguating text after the prefab's key (typed by hand, or left over from copying
// a mesh). Resolve an instance's suffix to the *longest* known prefab key that it starts with,
// as long as whatever immediately follows that key looks like a disambiguating suffix rather
// than an unrelated word - i.e. it starts with a digit, `_`, `-`, or space, or there is nothing
// left at all.
// e.g. "i_fence_c" and "i_fence2" both resolve to the "fence" prefab, but "i_fencepost" does not.
function resolveInstanceKey(suffix: string, prefabKeys: Iterable<string>): string | undefined {
    let best: string | undefined;
    for (const key of prefabKeys) {
        if (suffix === key) return key;
        if (suffix.length > key.length && suffix.startsWith(key) && /[\s_-]|[0-9]/.test(suffix[key.length])) {
            if (!best || key.length > best.length) {
                best = key;
            }
        }
    }
    return best;
}

// Prefabs are still "prefab_{name}" Groups, but instances are now "i_{name}" Mesh elements:
// syncing bakes the prefab's cube/mesh geometry directly into the instance mesh instead of
// cloning outliner nodes.
function findPrefabsAndInstances(): { prefabsByKey: Map<string, Group>; instances: InstanceInfo[] } {
    const prefabsByKey = new Map<string, Group>();
    const duplicateKeys = new Set<string>();

    for (const group of Group.all) {
        const key = getPrefabKey(group.name);
        if (!key) continue;
        if (prefabsByKey.has(key)) {
            duplicateKeys.add(key);
        } else {
            prefabsByKey.set(key, group);
        }
    }

    if (duplicateKeys.size) {
        const warningKey = Array.from(duplicateKeys).sort().join('|');
        if (warningKey !== lastDuplicateWarningKey) {
            Blockbench.showQuickMessage(
                `Multiple "${PREFAB_PREFIX}" groups share the same name for: ${Array.from(duplicateKeys).join(', ')}. Using the first one found for each.`,
                4000
            );
            lastDuplicateWarningKey = warningKey;
        }
    } else {
        lastDuplicateWarningKey = '';
    }

    const instances: InstanceInfo[] = [];
    for (const mesh of Mesh.all) {
        const suffix = getInstanceSuffix(mesh.name);
        if (!suffix) continue;
        const key = resolveInstanceKey(suffix, prefabsByKey.keys());
        if (key) {
            instances.push({ mesh, key });
        }
    }

    return { prefabsByKey, instances };
}

// Finds every distinct prefab key referenced by an "i_X"-style instance mesh nested anywhere
// within a prefab group's subtree.
function findNestedInstanceKeys(group: Group, prefabsByKey: Map<string, Group>): Set<string> {
    const keys = new Set<string>();
    group.forEachChild((child: OutlinerNode) => {
        if (child instanceof Mesh) {
            const suffix = getInstanceSuffix(child.name);
            const key = suffix ? resolveInstanceKey(suffix, prefabsByKey.keys()) : undefined;
            if (key) keys.add(key);
        }
    });
    return keys;
}

// Builds the "prefab depends on prefab" graph: X -> Y means prefab X contains a nested
// instance of prefab Y somewhere in its subtree, so Y must be synced before X.
function buildDependencyGraph(prefabsByKey: Map<string, Group>): Map<string, Set<string>> {
    const graph = new Map<string, Set<string>>();
    for (const [key, group] of prefabsByKey) {
        const deps = findNestedInstanceKeys(group, prefabsByKey);
        graph.set(key, deps);
    }
    return graph;
}

// DFS-based topological sort that also detects and breaks cycles (a prefab depending on
// itself, directly or transitively through other prefabs). Broken edges are returned so
// the caller can skip syncing the offending nested instance(s) instead of looping forever.
function topologicalSortWithCycleBreaking(
    graph: Map<string, Set<string>>
): { order: string[]; brokenEdges: BrokenEdge[] } {
    const color = new Map<string, NodeColor>();
    const order: string[] = [];
    const brokenEdges: BrokenEdge[] = [];

    function visit(key: string) {
        color.set(key, 'gray');
        const deps = graph.get(key) ?? new Set<string>();
        for (const dep of Array.from(deps)) {
            const depColor = color.get(dep);
            if (depColor === 'gray') {
                // dep is an ancestor of key on the current DFS path: closing this edge
                // would create a cycle, so it is removed instead of followed.
                deps.delete(dep);
                brokenEdges.push({ from: key, to: dep });
            } else if (depColor !== 'black') {
                visit(dep);
            }
        }
        color.set(key, 'black');
        order.push(key);
    }

    for (const key of graph.keys()) {
        if (!color.has(key)) {
            visit(key);
        }
    }

    return { order, brokenEdges };
}

// Converts a Three.js world-space vector into Blockbench's absolute "design space" (the same
// space `from`/`to`/`origin`/mesh vertices are stored in), matching the normalization
// Blockbench's own Cube.getGlobalVertexPositions performs.
function toDesignSpace(v: any): ArrayVector3 {
    v.sub(Canvas.scene.position);
    return [v.x, v.y, v.z];
}

// Inflate expands a cube outward on every axis before its corners are calculated.
function getAdjustedFromTo(cube: Cube): { from: ArrayVector3; to: ArrayVector3 } {
    const from = cube.from.slice() as ArrayVector3;
    const to = cube.to.slice() as ArrayVector3;
    const inflate = cube.inflate || 0;
    if (inflate) {
        for (let i = 0; i < 3; i++) {
            from[i] -= inflate;
            to[i] += inflate;
        }
    }
    return { from, to };
}

// Returns the cube's 8 corner vertices flattened into Blockbench's absolute design space,
// fully accounting for the cube's own rotation as well as every ancestor group's
// rotation/position, by going through the live Three.js scene graph. This is what lets a
// prefab's nested, independently-rotated groups get merged correctly into one flat mesh.
// Corner order matches Blockbench's own convention (see Cube.getGlobalVertexPositions):
// 0:(to,to,to) 1:(to,to,from) 2:(to,from,to) 3:(to,from,from)
// 4:(from,to,from) 5:(from,to,to) 6:(from,from,from) 7:(from,from,to)
function getCubeWorldVertices(cube: Cube): ArrayVector3[] {
    const { from, to } = getAdjustedFromTo(cube);
    const origin = cube.origin;
    const corners: ArrayVector3[] = [
        [to[0], to[1], to[2]],
        [to[0], to[1], from[2]],
        [to[0], from[1], to[2]],
        [to[0], from[1], from[2]],
        [from[0], to[1], from[2]],
        [from[0], to[1], to[2]],
        [from[0], from[1], from[2]],
        [from[0], from[1], to[2]],
    ];
    return corners.map(c => {
        const v = new THREE.Vector3(c[0] - origin[0], c[1] - origin[1], c[2] - origin[2]);
        cube.mesh.localToWorld(v);
        return toDesignSpace(v);
    });
}

// Builds the 6 quad faces of a baked cube from its already-added vertex keys, reproducing
// Blockbench's own "Convert to Mesh" UV mapping so textures line up the same way.
function bakeCubeFaces(cube: Cube, vkeys: string[], target: Mesh) {
    function addFace(direction: CubeFaceDirection, indices: number[]) {
        const cubeFace = cube.faces[direction];
        // Unlike Blockbench's built-in "Convert to Mesh" action, don't skip faces just
        // because they have no texture assigned yet - an untextured cube still renders as
        // a solid box, and instances should keep looking like the prefab even before it's
        // been textured. Only an explicitly disabled face is left out.
        if (!cubeFace || cubeFace.enabled === false) return;
        const verts = indices.map(i => vkeys[i]);
        const uvPoints: ArrayVector2[] = [
            [cubeFace.uv[0], cubeFace.uv[1]],
            [cubeFace.uv[2], cubeFace.uv[1]],
            [cubeFace.uv[2], cubeFace.uv[3]],
            [cubeFace.uv[0], cubeFace.uv[3]],
        ];
        let rotation = cubeFace.rotation || 0;
        while (rotation > 0) {
            rotation -= 90;
            uvPoints.splice(0, 0, uvPoints.pop() as ArrayVector2);
        }
        const uv: Record<string, ArrayVector2> = {
            [verts[0]]: uvPoints[1],
            [verts[1]]: uvPoints[0],
            [verts[2]]: uvPoints[2],
            [verts[3]]: uvPoints[3],
        };
        target.addFaces(
            new MeshFace(target, {
                vertices: verts,
                uv,
                texture: cubeFace.texture as any,
            })
        );
    }
    addFace('east', [1, 0, 3, 2]);
    addFace('west', [5, 4, 7, 6]);
    addFace('up', [1, 4, 0, 5]);
    addFace('down', [2, 7, 3, 6]);
    addFace('south', [0, 5, 2, 7]);
    addFace('north', [4, 1, 6, 3]);
}

// Bakes a single cube's box geometry into `target`'s local vertex/face data. The prefab's
// absolute world-space position is stored as-is (not made relative to the target's origin):
// Blockbench adds the target Mesh's own origin on top of its vertex data at render time, the
// same way a prefab's own content is positioned relative to the literal world origin - so the
// instance's origin becomes the new reference point the baked shape is drawn around. e.g. a
// prefab cube sitting at world (0,0,0) ends up exactly at the instance's origin.
function bakeCube(cube: Cube, target: Mesh) {
    const worldVerts = getCubeWorldVertices(cube);
    const vkeys = target.addVertices(...worldVerts);
    bakeCubeFaces(cube, vkeys, target);
}

// Bakes another mesh's vertices/faces into `target`'s local vertex/face data (see `bakeCube`
// for how absolute world positions map onto the target's origin). This is also how nested
// prefab instances get flattened: by the time a prefab is baked, any "i_Y" instance mesh
// nested inside it has already been synced (see the dependency ordering in runSync), so
// merging its current vertices/faces in here automatically pulls in Y's content.
function bakeMesh(source: Mesh, target: Mesh) {
    const oldKeys = Object.keys(source.vertices);
    if (!oldKeys.length) return;

    const localVerts: ArrayVector3[] = oldKeys.map(key => {
        const v = new THREE.Vector3(source.vertices[key][0], source.vertices[key][1], source.vertices[key][2]);
        source.mesh.localToWorld(v);
        return toDesignSpace(v);
    });
    const newKeys = target.addVertices(...localVerts);

    for (const fkey in source.faces) {
        const oldFace = source.faces[fkey];
        if (!oldFace.vertices.length) continue;
        const mappedVertices = oldFace.vertices.map(vkey => newKeys[oldKeys.indexOf(vkey)]);
        const uv: Record<string, ArrayVector2> = {};
        for (const vkey in oldFace.uv) {
            const idx = oldKeys.indexOf(vkey);
            if (idx === -1) continue;
            uv[newKeys[idx]] = oldFace.uv[vkey];
        }
        const newFace = new MeshFace(target, oldFace as any);
        newFace.extend({ vertices: mappedVertices, uv } as any);
        target.addFaces(newFace);
    }
}

// Collects every Cube and Mesh anywhere in a prefab's subtree (including inside nested
// groups), which is everything that needs to be baked into an instance.
function collectPrefabContent(group: Group): { cubes: Cube[]; meshes: Mesh[] } {
    const cubes: Cube[] = [];
    const meshes: Mesh[] = [];
    function walk(node: OutlinerNode) {
        if (node instanceof Group) {
            node.children.forEach(walk);
        } else if (node instanceof Cube) {
            cubes.push(node);
        } else if (node instanceof Mesh) {
            meshes.push(node);
        }
    }
    group.children.forEach(walk);
    return { cubes, meshes };
}

function clearMesh(mesh: Mesh) {
    for (const key in mesh.vertices) delete mesh.vertices[key];
    for (const key in mesh.faces) delete mesh.faces[key];
}

function getAncestorGroups(node: OutlinerNode): Group[] {
    const ancestors: Group[] = [];
    let current = node.parent;
    while (current && current !== 'root') {
        ancestors.push(current);
        current = current.parent;
    }
    return ancestors;
}

// Builds a signature of a prefab's live content (including its own transform, its ancestors'
// transforms, and its full recursive children), used to detect whether it actually changed
// since the last sync. Since prefabs are processed in dependency order, this is only computed
// after any nested instances inside the prefab have already been refreshed, so it always
// reflects up-to-date nested content too.
function snapshotNode(node: OutlinerNode): any {
    if (node instanceof Group) {
        return {
            type: 'group',
            name: node.name,
            origin: node.origin,
            rotation: node.rotation,
            children: node.children.map(snapshotNode),
        };
    }
    const element = node as OutlinerElement;
    if (typeof element.getSaveCopy === 'function') {
        return element.getSaveCopy();
    }
    return { name: node.name, type: (node as any).type };
}

function computeSignature(prefab: Group): string {
    const ancestors = getAncestorGroups(prefab).map(g => ({ origin: g.origin, rotation: g.rotation }));
    return JSON.stringify({ ancestors, self: snapshotNode(prefab) });
}

// Replaces `instance`'s geometry with a freshly baked merge of every cube and mesh found in
// `prefab`'s subtree. The instance mesh element itself (name, origin, rotation, visibility)
// is left untouched - only its vertices and faces are replaced - and the instance's own
// origin/rotation act as the reference frame the baked shape is drawn relative to, the same
// way the prefab's content is drawn relative to the literal world origin. So moving or
// rotating the instance moves/rotates the baked content along with it.
function syncInstance(prefab: Group, instance: Mesh) {
    if (!prefab.mesh || !instance.mesh) return;
    // Force the whole scene's world matrices to be current before reading any transforms,
    // since edits may not have triggered a render tick yet.
    Canvas.scene.updateMatrixWorld(true);

    clearMesh(instance);

    const { cubes, meshes } = collectPrefabContent(prefab);
    for (const cube of cubes) {
        bakeCube(cube, instance);
    }
    for (const mesh of meshes) {
        if (mesh === instance) continue;
        bakeMesh(mesh, instance);
    }

    Canvas.updateView({
        elements: [instance],
        element_aspects: { geometry: true, faces: true, uv: true },
    });
}

/**
 * Re-scans the whole project for prefab_ groups and i_ mesh instances, and bakes every
 * matching prefab's geometry into its instance mesh(es). Safe to call as often as needed;
 * unchanged prefabs are skipped unless `force` is set.
 * @returns the number of instance meshes that were actually re-synced.
 */
export function runSync(force = false): number {
    if (syncing) return 0;
    syncing = true;
    let syncedCount = 0;
    try {
        const { prefabsByKey, instances } = findPrefabsAndInstances();
        if (prefabsByKey.size === 0) return 0;

        const graph = buildDependencyGraph(prefabsByKey);
        const { order, brokenEdges } = topologicalSortWithCycleBreaking(graph);

        const blockedInstanceUuids = new Set<string>();
        if (brokenEdges.length) {
            const messages: string[] = [];
            for (const edge of brokenEdges) {
                const fromGroup = prefabsByKey.get(edge.from) as Group;
                const toGroup = prefabsByKey.get(edge.to) as Group;
                const offending = instances.filter(
                    inst => inst.key === edge.to && inst.mesh.isChildOf(fromGroup, Infinity)
                );
                for (const inst of offending) {
                    blockedInstanceUuids.add(inst.mesh.uuid);
                }
                const message = edge.from === edge.to
                    ? `Prefab "${fromGroup.name}" cannot contain an instance of itself. Skipping that nested instance.`
                    : `Prefab "${fromGroup.name}" cannot contain an instance of "${toGroup.name}" because it would create a cycle. Skipping that nested instance.`;
                messages.push(message);
                console.warn('[Prefab Instance Meshes] ' + message);
            }
            const warningKey = brokenEdges.map(e => `${e.from}>${e.to}`).sort().join('|');
            if (warningKey !== lastCycleWarningKey) {
                Blockbench.showQuickMessage(
                    messages[0] + (messages.length > 1 ? ` (+${messages.length - 1} more)` : ''),
                    5000
                );
                lastCycleWarningKey = warningKey;
            }
        } else {
            lastCycleWarningKey = '';
        }

        for (const key of order) {
            const prefab = prefabsByKey.get(key) as Group;
            const signature = computeSignature(prefab);
            const changed = force || lastPrefabSignatures.get(prefab.uuid) !== signature;
            lastPrefabSignatures.set(prefab.uuid, signature);
            if (!changed) continue;

            const targetInstances = instances.filter(
                inst => inst.key === key && !blockedInstanceUuids.has(inst.mesh.uuid)
            );
            for (const inst of targetInstances) {
                syncInstance(prefab, inst.mesh);
                syncedCount++;
            }
        }
    } finally {
        syncing = false;
    }
    return syncedCount;
}

// Renaming a group or mesh can change which prefab it defines or which instance it points at,
// so it must always trigger a re-sync. `saveName()` already triggers Blockbench's generic
// `finished_edit` event (handled below), but that relies on an implementation detail of the
// undo system, so we also hook the rename commit directly to make the behavior explicit and
// guaranteed regardless of how the rename was triggered (outliner UI, keybind, API, etc).
// Group and OutlinerElement (the base class for Mesh, Cube, etc) each define their own
// `saveName`, so both need to be patched to cover prefab groups and instance meshes.
function patchRename(target: { prototype: { saveName: (this: OutlinerNode, save?: boolean) => any } }): Deletable {
    const original = target.prototype.saveName;
    target.prototype.saveName = function (this: OutlinerNode, save?: boolean) {
        const old_name = (this as any).temp_data?.old_name;
        const result = original.call(this, save);
        if (old_name !== undefined && this.name !== old_name) {
            runSync();
        }
        return result;
    };
    return {
        delete() {
            target.prototype.saveName = original;
        },
    };
}

export function setupPrefabSync(): Deletable[] {
    return [
        Blockbench.on('finished_edit', () => runSync()),
        Blockbench.on('undo', () => runSync()),
        Blockbench.on('redo', () => runSync()),
        Blockbench.on('load_project', () => runSync()),
        patchRename(Group),
        patchRename(OutlinerElement),
    ];
}
