import { ValuesSwitcher } from "@moix197/base-ui";

function WorkspacesSwitch({ noItemshref, items, configItems, cb, activeItem }) {
    return items?.length > 0 ? (
        <ValuesSwitcher
            activeItem={activeItem}
            items={items}
            configItems={configItems}
            cb={cb}
            noItemsLabel={""}
            noItemshref={noItemshref}
        ></ValuesSwitcher>
    ) : (
        <div></div>
    );
}

export { WorkspacesSwitch };
