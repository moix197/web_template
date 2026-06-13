export function shouldRenderFormHeaderActions(
    config: any,
    record: any
): boolean {
    return (
        Array.isArray(config?.forms?.update?.headerActions) &&
        config.forms.update.headerActions.length > 0 &&
        Boolean(record?._id)
    );
}
