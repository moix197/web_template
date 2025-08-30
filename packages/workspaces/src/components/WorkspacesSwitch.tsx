import { ValuesSwitcher } from "@moix197/base-ui";

function WorkspacesSwitch({ noItemshref, items, cb, activeItem }) {
	return (
		<ValuesSwitcher
			noItemsLabel="Create a workspace"
			noItemshref={noItemshref}
			activeItem={activeItem}
			items={items}
			cb={cb}
		></ValuesSwitcher>
	);
}

export { WorkspacesSwitch };
