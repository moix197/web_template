type SingletonKey = "configs" | "rbac" | "symbol-index" | "package-registry";

const singletons = new Map<SingletonKey, unknown>();
const modelFileCache = new Map<string, unknown>();

/** Separate cache for package exports keyed by `shortName::compositeHash`.
 *  Composite hash covers all visited source file mtimes, so it invalidates
 *  when any sub-module changes (not just the barrel). */
const packageFileCache = new Map<string, unknown>();

export const cacheManager = {
    get<T>(key: SingletonKey): T | undefined {
        return singletons.get(key) as T | undefined;
    },

    set<T>(key: SingletonKey, value: T): void {
        singletons.set(key, value);
    },

    getModelFile<T>(filePath: string, mtime: number): T | undefined {
        const cacheKey = `${filePath}::${mtime}`;
        return modelFileCache.get(cacheKey) as T | undefined;
    },

    setModelFile<T>(filePath: string, mtime: number, value: T): void {
        const cacheKey = `${filePath}::${mtime}`;
        modelFileCache.set(cacheKey, value);
    },

    getPackageFile<T>(compositeKey: string): T | undefined {
        return packageFileCache.get(compositeKey) as T | undefined;
    },

    setPackageFile<T>(compositeKey: string, value: T): void {
        packageFileCache.set(compositeKey, value);
    },

    bust(): void {
        singletons.clear();
        modelFileCache.clear();
        packageFileCache.clear();
    },
};
