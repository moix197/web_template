// Internal (not re-exported by the package barrel): shared by the legacy chain and the Zod `status` rule.
function validateUserStatus(value: unknown) {
    let statusValues = ["active", "inactive", "hold", "revision"];
    if (statusValues.some((status) => status === value)) {
        return {
            err: false,
        };
    }

    return {
        err: true,
        message: "Invalid status value, please check and try again",
    };
}

export { validateUserStatus };
