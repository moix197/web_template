import { runWithLocale } from "@moix197/i18n/server";

type GetDataFromDb = (params: {
    category: string;
    data: Record<string, unknown>;
    models: Record<string, unknown>;
    skipNotFound?: boolean;
}) => Promise<unknown>;

/**
 * Reads the user's stored locale preference from `userPreferences` and updates
 * the current ALS context with it.
 *
 * This helper is **opt-in** and should be called by route handlers that:
 * 1. Have already called `requireUserWithRole` (so auth is confirmed), and
 * 2. Want errors thrown after this point to be translated in the user's stored
 *    locale rather than the `Accept-Language` header locale.
 *
 * If no preference record is found (new user, preference not set, or DB miss),
 * this is a no-op — the ALS locale set by `apiHandler` from `Accept-Language`
 * is preserved.
 *
 * `apiHandler` itself never calls this helper. No auth logic is performed here;
 * this purely reads preferences and updates the ALS store.
 *
 * `getDataFromDb` and `models` are injected so this package does not couple
 * to the app-level `basicModels` or `@moix197/db` server internals.
 *
 * @param userTenantId - The `userTenants` record ID (not the system `userId`)
 * @param tenantId     - The tenant scope for the preferences lookup
 * @param getDataFromDb - Injected DB function (pass `getDataFromDb` from `@moix197/db/server`)
 * @param models       - Injected models map (pass `basicModels` from the app layer)
 */
export async function refreshLocaleFromUserPreferences(
    userTenantId: string,
    tenantId: string,
    getDataFromDbFn: GetDataFromDb,
    models: Record<string, unknown>,
): Promise<void> {
    const prefs = await getDataFromDbFn({
        category: "userPreferences",
        data: { userTenantId, tenantId },
        models,
        skipNotFound: true,
    });

    const locale: string | undefined =
        (prefs as any)?.preferences?.locale;

    if (!locale) return;

    // runWithLocale with a no-op updates the ALS store for the remainder of the
    // current request. The outer runWithLocale context set by apiHandler remains
    // the parent; the inner locale wins from this point forward.
    runWithLocale(locale, () => {});
}
