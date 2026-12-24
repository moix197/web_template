import { MongoBinary } from "mongodb-memory-server";
import { TEST_MONGOD_VERSION } from "./mongodVersion";

/**
 * Vitest `globalSetup`: downloads the mongod binary once, before any worker
 * starts. Without a cached binary, parallel test files each download it: the
 * library's lock file is not atomic across processes, so two of them can write
 * the same archive and the slower one fails renaming it (ENOENT).
 * Every vitest config whose tests call `setupTestDb` lists this file.
 */
export default async function ensureTestMongod(): Promise<void> {
    await MongoBinary.getPath({ version: TEST_MONGOD_VERSION });
}
