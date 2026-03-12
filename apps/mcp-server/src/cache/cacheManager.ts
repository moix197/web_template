type SingletonKey = "configs" | "rbac" | "symbol-index";

const singletons = new Map<SingletonKey, unknown>();
const modelFileCache = new Map<string, unknown>();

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

    bust(): void {
        singletons.clear();
        modelFileCache.clear();
    },
};
