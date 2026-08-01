import { setupActions } from "./setup_actions";
import { setupPrefabSync } from "./prefab_sync";

const deletables: Deletable[] = [];

BBPlugin.register('clone_groups', {
    title: 'Clone Groups',
    author: 'Alex Swan',
    icon: 'icon.png',
    version: '1.0.0',
    description: 'Groups named "prefab_{name}" act as templates, and Mesh objects named "i_{name}" automatically have that prefab\'s cube/mesh geometry baked into them, kept in sync as the prefab changes.',
    variant: 'both',
    min_version: '5.1.0',
    has_changelog: true,
    repository: 'https://github.com/BoldBigflank/bb-plugin-clone-groups',
    onload() {

        // Set up actions, settings, etc. synchronusly in onload to ensure they are associated with the plugin automatically
        // Actions etc. can be defined here directly, but this example shows how to do it across different files
        let actions = setupActions();
        let sync_listeners = setupPrefabSync();
        // Track anything that can be deleted
        deletables.push(...actions, ...sync_listeners);

    },
    onunload() {
        // Delete actions etc. when reloading or uninstalling the plugin
        for (let deletable of deletables) {
            deletable.delete();
        }
        deletables.empty();
    }
})
