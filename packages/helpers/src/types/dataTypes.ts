/**
 * Universal data shapes shared by frontend and backend code.
 * Never import mongoose (or any server-only module) here.
 */

/**
 * An id as it travels through the app: a hex string or a Mongo ObjectId (any
 * value whose `toString()` yields the id). For values that may be populated
 * docs, normalize with `idToString` instead of calling `toString()`.
 */
export type IdLike = string | { toString(): string };

/**
 * A config-driven document or payload: field names and value types depend on
 * the category config, so values stay `unknown` until a caller narrows them.
 */
export type DataRecord = Record<string, unknown>;

/**
 * Structural Mongo filter (field path -> value or operator object). Kept
 * mongoose-free so `@moix197/helpers` stays safe for the browser bundle.
 */
export type MongoFilter = Record<string, unknown>;
