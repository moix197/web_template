/** `TModels`: the caller's model registry, handed back to its own `getDataFromDb` unchanged. */
type GetDataFromDb<TModels> = (params: {
    category: string;
    data: Record<string, unknown>;
    models: TModels;
    skipNotFound?: boolean;
}) => Promise<readonly unknown[]>;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function readStoredLocale(prefs: unknown): string | undefined {
    if (!isRecord(prefs) || !isRecord(prefs.preferences)) return undefined;
    const { locale } = prefs.preferences;
    return typeof locale === "string" ? locale : undefined;
}

/**
 * Resolves the user's stored locale preference from `userPreferences` and
 * returns it. Returns `null` if no preference record is found (new user,
 * preference not set, or DB miss). `getDataFromDb` answers with a list, of
 * which the user's one record is read.
 *
 * **The caller is responsible for applying the locale.** If a non-null locale
 * is returned, wrap the subsequent code in `runWithLocale(locale, async () => { ... })`.
 * Without that wrap, the returned locale has no effect on the ALS store and
 * any `UserFacingError` thrown after this call will still use the
 * `Accept-Language` locale set by `apiHandler`.
 *
 * This helper is **opt-in** and should be called by route handlers that:
 * 1. Have already called `requireUserWithRole` (so auth is confirmed), and
 * 2. Want errors thrown after this point to be translated in the user's stored
 *    locale rather than the `Accept-Language` header locale.
 *
 * `apiHandler` itself never calls this helper. No auth logic is performed here;
 * this purely reads preferences and returns the resolved locale string.
 *
 * `getDataFromDb` and `models` are injected so this package does not couple
 * to the app-level `basicModels` or `@moix197/db` server internals.
 *
 * @param userTenantId  - The `userTenants` record ID (not the system `userId`)
 * @param tenantId      - The tenant scope for the preferences lookup
 * @param getDataFromDbFn - Injected DB function (pass `getDataFromDb` from `@moix197/db/server`)
 * @param models        - Injected models map (pass `basicModels` from the app layer)
 * @returns The user's stored locale string (e.g. `"es"`), or `null` if no preference is set.
 */
export async function refreshLocaleFromUserPreferences<TModels>(
    userTenantId: string,
    tenantId: string,
    getDataFromDbFn: GetDataFromDb<TModels>,
    models: TModels,
): Promise<string | null> {
    const [prefs] = await getDataFromDbFn({
        category: "userPreferences",
        data: { userTenantId, tenantId },
        models,
        skipNotFound: true,
    });

    return readStoredLocale(prefs) ?? null;
}
