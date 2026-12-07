import { ValuesSwitcher } from "@moix197/base-ui";

type ValuesSwitcherProps = React.ComponentProps<typeof ValuesSwitcher>;

interface WorkspacesSwitchProps {
    noItemshref?: ValuesSwitcherProps["noItemshref"];
    items?: ValuesSwitcherProps["items"];
    configItems?: ValuesSwitcherProps["configItems"];
    cb?: ValuesSwitcherProps["cb"];
    activeItem?: ValuesSwitcherProps["activeItem"];
}

function WorkspacesSwitch({
    noItemshref,
    items,
    configItems,
    cb,
    activeItem,
}: WorkspacesSwitchProps) {
    return items && items.length > 0 ? (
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
