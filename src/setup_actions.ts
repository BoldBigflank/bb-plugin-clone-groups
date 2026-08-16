import { runSync } from "./prefab_sync";
import { setupWExport } from "./w_export";

export function setupActions(): Deletable[] {

    const actions: Deletable[] = [];

    let sync_prefab_instances = new Action('sync_prefab_instances', {
        name: 'Sync Prefab Instances',
        icon: 'flip_to_front',
        category: 'edit',
        click() {
            let count = runSync(true);
            Blockbench.showQuickMessage(`Synced ${count} instance mesh${count === 1 ? '' : 'es'}`);
        }
    })
    // Place it on the Main Toolbar (the toolbar above the viewport) by default, so it's
    // usable right away without requiring the user to manually customize the toolbar first.
    // Users can still remove or move it like any other toolbar button afterwards.
    Toolbars.tools.add(sync_prefab_instances);

    actions.push(sync_prefab_instances);
    actions.push(...setupWExport());

    return actions;
}
