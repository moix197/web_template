const DUPLICATE_KEY_ERROR = 11000;

/** True for MongoDB's E11000 duplicate-key error (a unique index rejected the write). */
export function isDuplicateKeyError(error: unknown): boolean {
    return (error as { code?: number } | null)?.code === DUPLICATE_KEY_ERROR;
}
