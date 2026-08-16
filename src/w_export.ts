const INSTANCE_PREFIX = 'g_';

// These properties exist on Blockbench Mesh elements at runtime but are missing from the
// published blockbench-types declaration.
declare global {
	interface Mesh {
		position: ArrayVector3;
		rotation: ArrayVector3;
	}
}

type Slot = string | number;

class ExportError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ExportError';
	}
}

function roundHundredth(num: number): Slot {
	const roundedFloat = Math.round(num * 100) / 100;
	if (roundedFloat === 0) return '';
	return parseFloat(roundedFloat.toFixed(2));
}

function roundWhole(num: number): Slot {
	const roundedFloat = Math.round(num);
	if (roundedFloat === 0) return '';
	return parseInt(roundedFloat.toFixed(0), 10);
}

function minifyArray(arr: Slot[]): string {
	let result = '[';
	arr.forEach((item, index) => {
		const itemString =
			item !== '' && Number.isNaN(parseFloat(String(item))) ? `'${item}'` : item;
		result += itemString;
		if (index < arr.length - 1) result += ',';
	});
	result += ']';
	return result;
}

function shortName(fullName: string): string {
	return fullName.split('_')[2] || '';
}

function getInstanceSuffix(name: string): string | undefined {
	if (name.startsWith(INSTANCE_PREFIX) && name.length > INSTANCE_PREFIX.length) {
		return name.slice(INSTANCE_PREFIX.length);
	}
	return undefined;
}

function resolveInstanceKey(suffix: string, groupKeys: Iterable<string>): string | undefined {
	let best: string | undefined;
	for (const key of groupKeys) {
		if (suffix === key) return key;
		if (suffix.length > key.length && suffix.startsWith(key) && /[\s_-]|[0-9]/.test(suffix[key.length])) {
			if (!best || key.length > best.length) {
				best = key;
			}
		}
	}
	return best;
}

// Blockbench only computes a geometry's bounding box lazily, so it can still be null for a
// mesh that hasn't been selected or re-rendered yet.
function meshBounds(mesh: Mesh): { min: any; max: any } {
	const geometry = (mesh.mesh as any)?.geometry;
	if (!geometry) {
		throw new ExportError(`Mesh "${mesh.name}" has no geometry to measure.`);
	}
	if (!geometry.boundingBox) {
		geometry.computeBoundingBox();
	}
	const box = geometry.boundingBox;
	if (!box) {
		throw new ExportError(`Could not measure the size of mesh "${mesh.name}".`);
	}
	return { min: box.min, max: box.max };
}

function meshBoundingSize(mesh: Mesh): { width: number; height: number; depth: number } {
	const { min, max } = meshBounds(mesh);
	return {
		width: max.x - min.x,
		height: max.y - min.y,
		depth: max.z - min.z,
	};
}

function row(
	type: string,
	name: Slot,
	w: Slot,
	h: Slot,
	d: Slot,
	x: Slot,
	y: Slot,
	z: Slot,
	rx: Slot,
	ry: Slot,
	rz: Slot,
	ox: Slot,
	oy: Slot,
	oz: Slot,
	textureIndex: Slot,
): string {
	return minifyArray([type, name, w, h, d, x, y, z, rx, ry, rz, ox, oy, oz, textureIndex]);
}

function convertCube(cube: Cube): string {
	const name = shortName(cube.name);
	const width = roundHundredth(cube.to[0] - cube.from[0]);
	const height = roundHundredth(cube.to[1] - cube.from[1]);
	const depth = roundHundredth(cube.to[2] - cube.from[2]);
	const w = typeof width === 'number' ? width : 0;
	const h = typeof height === 'number' ? height : 0;
	const d = typeof depth === 'number' ? depth : 0;
	const x = roundHundredth(cube.from[0] + 0.5 * w);
	const y = roundHundredth(cube.from[1] + 0.5 * h);
	const z = roundHundredth(cube.from[2] + 0.5 * d);
	const textureIndex = cube.faces['north']?.getTexture()?.name?.split('_')[0];
	return row(
		'c',
		name,
		width,
		height,
		depth,
		x,
		y,
		z,
		roundWhole(cube.rotation[0]),
		roundWhole(cube.rotation[1]),
		roundWhole(cube.rotation[2]),
		roundHundredth(cube.origin[0]),
		roundHundredth(cube.origin[1]),
		roundHundredth(cube.origin[2]),
		textureIndex,
	);
}

function convertSphere(sphere: Mesh): string {
	const name = shortName(sphere.name);
	const { width, height, depth } = meshBoundingSize(sphere);
	const [x, y, z] = sphere.position;
	const textureIndex = sphere.faces['north']?.getTexture()?.name?.split('_')[0];
	return row(
		's',
		name,
		roundHundredth(width),
		roundHundredth(height),
		roundHundredth(depth),
		roundHundredth(x),
		roundHundredth(y),
		roundHundredth(z),
		roundWhole(sphere.rotation[0]),
		roundWhole(sphere.rotation[1]),
		roundWhole(sphere.rotation[2]),
		roundHundredth(sphere.origin[0]),
		roundHundredth(sphere.origin[1]),
		roundHundredth(sphere.origin[2]),
		textureIndex,
	);
}

function convertPlane(plane: Mesh): string {
	const name = shortName(plane.name);
	const { min, max } = meshBounds(plane);
	const width = max.x - min.x;
	const height = max.z - min.z;
	const [x, y, z] = plane.position;
	const textureIndex = plane.faces['north']?.getTexture()?.name?.split('_')[0];
	return row(
		'p',
		name,
		roundHundredth(width),
		roundHundredth(height),
		roundHundredth(0),
		roundHundredth(x),
		roundHundredth(y),
		roundHundredth(z),
		roundHundredth(plane.rotation[0]),
		roundHundredth(plane.rotation[1]),
		roundHundredth(plane.rotation[2]),
		roundHundredth(plane.origin[0]),
		roundHundredth(plane.origin[1]),
		roundHundredth(plane.origin[2]),
		textureIndex,
	);
}

function convertCylinder(cylinder: Mesh): string {
	const name = shortName(cylinder.name);
	const { width, height, depth } = meshBoundingSize(cylinder);
	const [x, y, z] = cylinder.position;
	const textureIndex = cylinder.faces['north']?.getTexture()?.name?.split('_')[0];
	return row(
		'cy',
		name,
		roundHundredth(width),
		roundHundredth(height),
		roundHundredth(depth),
		roundHundredth(x),
		roundHundredth(y),
		roundHundredth(z),
		roundWhole(cylinder.rotation[0]),
		roundWhole(cylinder.rotation[1]),
		roundWhole(cylinder.rotation[2]),
		roundHundredth(cylinder.origin[0]),
		roundHundredth(cylinder.origin[1]),
		roundHundredth(cylinder.origin[2]),
		textureIndex,
	);
}

function convertPyramid(pyramid: Mesh): string {
	const name = shortName(pyramid.name);
	const { width, height, depth } = meshBoundingSize(pyramid);
	const [x, y, z] = pyramid.position;
	const textureIndex = pyramid.faces['north']?.getTexture()?.name?.split('_')[0];
	return row(
		'py',
		name,
		roundHundredth(width),
		roundHundredth(height),
		roundHundredth(depth),
		roundHundredth(x),
		roundHundredth(y),
		roundHundredth(z),
		roundWhole(pyramid.rotation[0]),
		roundWhole(pyramid.rotation[1]),
		roundWhole(pyramid.rotation[2]),
		roundHundredth(pyramid.origin[0]),
		roundHundredth(pyramid.origin[1]),
		roundHundredth(pyramid.origin[2]),
		textureIndex,
	);
}

function convertGroupInstance(
	type: string,
	position: ArrayVector3,
	rotation: ArrayVector3,
	origin: ArrayVector3,
): string {
	return row(
		type,
		'',
		'',
		'',
		'',
		roundHundredth(position[0]),
		roundHundredth(position[1]),
		roundHundredth(position[2]),
		roundWhole(rotation[0]),
		roundWhole(rotation[1]),
		roundWhole(rotation[2]),
		roundHundredth(origin[0]),
		roundHundredth(origin[1]),
		roundHundredth(origin[2]),
		0
	);
}

function convertPrimitiveMesh(mesh: Mesh): string {
	if (mesh.name.startsWith('sphere')) return convertSphere(mesh);
	if (mesh.name.startsWith('plane')) return convertPlane(mesh);
	if (mesh.name.startsWith('cylinder')) return convertCylinder(mesh);
	if (mesh.name.startsWith('pyramid')) return convertPyramid(mesh);
	throw new ExportError(`Unknown mesh type: ${mesh.name}`);
}

function collectGroups(): Map<string, Group> {
	const groupsByKey = new Map<string, Group>();
	const duplicateKeys = new Set<string>();

	for (const group of Group.all) {
		const key = group.name?.trim();
		if (!key) {
			throw new ExportError('All groups must have a non-empty name before exporting.');
		}
		if (groupsByKey.has(key)) {
			duplicateKeys.add(key);
		} else {
			groupsByKey.set(key, group);
		}
	}

	if (duplicateKeys.size) {
		throw new ExportError(
			`Duplicate group names: ${Array.from(duplicateKeys).join(', ')}. Group names must be unique.`,
		);
	}

	return groupsByKey;
}

function findNestedInstanceKeys(group: Group, groupKeys: Map<string, Group>): Set<string> {
	const keys = new Set<string>();
	for (const child of group.children) {
		if (child instanceof Group) {
			keys.add(child.name);
		} else if (child instanceof Mesh) {
			const suffix = getInstanceSuffix(child.name);
			if (!suffix) continue;
			const key = resolveInstanceKey(suffix, groupKeys.keys());
			if (!key) {
				throw new ExportError(`Mesh "${child.name}" references unknown group "${suffix}".`);
			}
			keys.add(key);
		}
	}
	return keys;
}

function detectCycles(groupsByKey: Map<string, Group>): void {
	const graph = new Map<string, Set<string>>();
	for (const [key, group] of groupsByKey) {
		graph.set(key, findNestedInstanceKeys(group, groupsByKey));
	}

	const color = new Map<string, 'gray' | 'black'>();

	function visit(key: string, path: string[]) {
		color.set(key, 'gray');
		for (const dep of graph.get(key) ?? []) {
			if (!groupsByKey.has(dep)) {
				throw new ExportError(`Group "${key}" references unknown group "${dep}".`);
			}
			const depColor = color.get(dep);
			if (depColor === 'gray') {
				throw new ExportError(
					`Cyclic group reference: ${[...path, key, dep].join(' -> ')}.`,
				);
			}
			if (depColor !== 'black') {
				visit(dep, [...path, key]);
			}
		}
		color.set(key, 'black');
	}

	for (const key of graph.keys()) {
		if (!color.has(key)) {
			visit(key, []);
		}
	}
}

// Visibility is intentionally ignored here: it's a viewport/editing convenience in
// Blockbench, and toggling a group hidden automatically shows its children as hidden too
// (even though only the group was actually toggled), so relying on it would silently drop
// content the user never meant to exclude. Every object is exported regardless of its
// current visibility state.
function convertChild(child: OutlinerNode, groupsByKey: Map<string, Group>): string | null {
	if (child instanceof Cube) {
		return convertCube(child);
	}

	if (child instanceof Mesh) {
		const suffix = getInstanceSuffix(child.name);
		if (suffix) {
			const key = resolveInstanceKey(suffix, groupsByKey.keys());
			if (!key) {
				throw new ExportError(`Mesh "${child.name}" references unknown group "${suffix}".`);
			}
			return convertGroupInstance(
				`${INSTANCE_PREFIX}${key}`,
				child.position,
				child.rotation,
				child.origin,
			);
		}
		return convertPrimitiveMesh(child);
	}

	if (child instanceof Group) {
		if (!groupsByKey.has(child.name)) {
			throw new ExportError(`Nested group "${child.name}" is missing from the group map.`);
		}
		// Nested groups are referenced by placeholder; their content lives under their own key.
		return convertGroupInstance(
			`${INSTANCE_PREFIX}${child.name}`,
			child.origin,
			child.rotation,
			child.origin,
		);
	}

	return null;
}

function serializeGroup(group: Group, groupsByKey: Map<string, Group>): string {
	const rows: string[] = [];
	for (const child of group.children) {
		const converted = convertChild(child, groupsByKey);
		if (converted) rows.push(converted);
	}
	return `[\n        ${rows.join(',\n        ')}\n    ]`;
}

function serializeRootObjects(groupsByKey: Map<string, Group>): string[] {
	const rows: string[] = [];
	for (const obj of Outliner.root) {
		const converted = convertChild(obj, groupsByKey);
		if (converted) rows.push(converted);
	}
	return rows;
}

function objectKey(name: string): string {
	return /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
}

/** Compile the current project into an ES module `models` dictionary. */
export function compileWExport(): string {
	const groupsByKey = collectGroups();
	detectCycles(groupsByKey);

	const entries: string[] = [];

	// Every named group is a reusable template that may be referenced elsewhere via a `g_`
	// instance mesh, so its definition is always emitted.
	for (const [key, group] of groupsByKey) {
		entries.push(`    ${objectKey(key)}: ${serializeGroup(group, groupsByKey)}`);
	}

	// The project-level entry is the export list: it contains every root object, including a
	// g_<name> reference for each root group.
	const rootRows = serializeRootObjects(groupsByKey);
	if (rootRows.length) {
		const rootKey = (Project?.name || 'root').replace(/[^\w$]/g, '_') || 'root';
		if (groupsByKey.has(rootKey)) {
			throw new ExportError(
				`The project export list needs the key "${rootKey}", but a group already uses that name.`,
			);
		}
		entries.push(`    ${objectKey(rootKey)}: [\n        ${rootRows.join(',\n        ')}\n    ]`);
	}

	if (!entries.length) {
		throw new ExportError('Nothing to export: add at least one group or primitive.');
	}

	return `export const models = {\n${entries.join(',\n')},\n}\n`;
}

export function setupWExport(): Deletable[] {
	const codec = new Codec('w_export', {
		name: 'W Export',
		remember: true,
		extension: 'js',
		compile() {
			return compileWExport();
		},
		parse(_model: string, _path: string) {
			// Export-only codec.
		},
	});

	const button = new Action('w_export', {
		name: 'Export to W',
		description: 'Exports the current project to a W-compatible .js models file',
		icon: 'view_in_ar',
		category: 'file',
		click() {
			// Compile up front so a naming/geometry problem reports a readable message and
			// aborts, instead of opening a save dialog for a file that can't be generated.
			try {
				compileWExport();
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				Blockbench.showQuickMessage(message, 5000);
				console.warn('[W Export]', message);
				return;
			}
			codec.export();
		},
	});

	codec.export_action = button;
	MenuBar.addAction(button, 'file.export');

	return [button, codec];
}
