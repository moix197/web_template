import { ValuesSwitcher } from "@moix197/base-ui";

function WorkspacesSwitch({ noItemshref, items, cb, activeItem }) {
	return items?.length > 0 ? (
		<ValuesSwitcher
			activeItem={activeItem}
			items={items}
			cb={cb}
		></ValuesSwitcher>
	) : (
		<div></div>
	);
}

export { WorkspacesSwitch };
