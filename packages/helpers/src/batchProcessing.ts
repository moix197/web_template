// Batch Processing Utilities
// Efficiently process large arrays in parallel batches

/**
 * Process array items in parallel batches
 *
 * Instead of processing items one-by-one (slow) or all at once (overwhelming),
 * this processes items in controlled batches with configurable concurrency.
 *
 * Example: 1000 emails
 * - Sequential: 1000 operations one-by-one (~10 minutes)
 * - All at once: 1000 concurrent operations (may crash/rate limit)
 * - Batched (50): 20 batches of 50 operations (~1 minute) ✅
 *
 * @param items - Array of items to process
 * @param processor - Async function to process each item
 * @param batchSize - Number of items to process concurrently (default: 50)
 * @returns Results array (same order as input)
 *
 * @example
 * ```typescript
 * const users = [user1, user2, ...user1000];
 *
 * const results = await processInBatches(
 *     users,
 *     async (user) => sendEmail(user.email, "Daily Digest"),
 *     50 // Process 50 emails concurrently
 * );
 * ```
 */
export async function processInBatches<T, R>(
    items: T[],
    processor: (item: T, index: number) => Promise<R>,
    batchSize: number = 50
): Promise<R[]> {
    const results: R[] = [];

    // Process in batches
    for (let i = 0; i < items.length; i += batchSize) {
        const batch = items.slice(i, i + batchSize);
        const batchNumber = Math.floor(i / batchSize) + 1;
        const totalBatches = Math.ceil(items.length / batchSize);

        console.log(
            `[BatchProcessing] Processing batch ${batchNumber}/${totalBatches} (${batch.length} items)`
        );

        // Process batch in parallel
        const batchResults = await Promise.allSettled(
            batch.map((item, batchIndex) => {
                const globalIndex = i + batchIndex;
                return processor(item, globalIndex);
            })
        );

        // Collect results and log errors
        for (const [j, result] of batchResults.entries()) {
            const globalIndex = i + j;

            if (result.status === "fulfilled") {
                results.push(result.value);
            } else {
                console.error(
                    `[BatchProcessing] Item ${globalIndex} failed:`,
                    result.reason
                );
                // Push error as result (or could push null/undefined).
                // Unchecked: the rejection reason is untyped; callers get it in R[] by design.
                results.push(result.reason as R);
            }
        }

        console.log(
            `[BatchProcessing] Batch ${batchNumber}/${totalBatches} completed`
        );
    }

    return results;
}

/**
 * Process array items in parallel batches with progress callback
 *
 * Same as processInBatches but with progress tracking
 *
 * @param items - Array of items to process
 * @param processor - Async function to process each item
 * @param options - Configuration options
 * @returns Results array and summary stats
 *
 * @example
 * ```typescript
 * const { results, summary } = await processInBatchesWithProgress(
 *     users,
 *     async (user) => sendEmail(user.email),
 *     {
 *         batchSize: 50,
 *         onProgress: (current, total) => {
 *             console.log(`Progress: ${current}/${total} (${Math.round(current/total*100)}%)`);
 *         }
 *     }
 * );
 *
 * console.log(summary);
 * // { total: 1000, successful: 987, failed: 13, duration: 45000 }
 * ```
 */
export async function processInBatchesWithProgress<T, R>(
    items: T[],
    processor: (item: T, index: number) => Promise<R>,
    options: {
        batchSize?: number;
        onProgress?: (current: number, total: number) => void;
        onBatchComplete?: (batchNumber: number, totalBatches: number) => void;
    } = {}
): Promise<{
    results: R[];
    summary: {
        total: number;
        successful: number;
        failed: number;
        duration: number;
    };
}> {
    const { batchSize = 50, onProgress, onBatchComplete } = options;
    const startTime = Date.now();

    const results: R[] = [];
    let successful = 0;
    let failed = 0;

    // Process in batches
    for (let i = 0; i < items.length; i += batchSize) {
        const batch = items.slice(i, i + batchSize);
        const batchNumber = Math.floor(i / batchSize) + 1;
        const totalBatches = Math.ceil(items.length / batchSize);

        // Process batch in parallel
        const batchResults = await Promise.allSettled(
            batch.map((item, batchIndex) => {
                const globalIndex = i + batchIndex;
                return processor(item, globalIndex);
            })
        );

        // Collect results and count success/failures
        for (const [j, result] of batchResults.entries()) {
            const globalIndex = i + j;

            if (result.status === "fulfilled") {
                results.push(result.value);
                successful++;
            } else {
                console.error(
                    `[BatchProcessing] Item ${globalIndex} failed:`,
                    result.reason
                );
                // Unchecked: the rejection reason is untyped; callers get it in R[] by design.
                results.push(result.reason as R);
                failed++;
            }

            // Progress callback
            if (onProgress) {
                onProgress(globalIndex + 1, items.length);
            }
        }

        // Batch complete callback
        if (onBatchComplete) {
            onBatchComplete(batchNumber, totalBatches);
        }
    }

    const duration = Date.now() - startTime;

    return {
        results,
        summary: {
            total: items.length,
            successful,
            failed,
            duration,
        },
    };
}

/**
 * Chunk array into smaller arrays
 *
 * Utility function to split large arrays into smaller chunks
 *
 * @param array - Array to chunk
 * @param chunkSize - Size of each chunk
 * @returns Array of chunks
 *
 * @example
 * ```typescript
 * const users = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
 * const chunks = chunkArray(users, 3);
 * // [[1, 2, 3], [4, 5, 6], [7, 8, 9], [10]]
 * ```
 */
export function chunkArray<T>(array: T[], chunkSize: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < array.length; i += chunkSize) {
        chunks.push(array.slice(i, i + chunkSize));
    }
    return chunks;
}

/** Max ids accepted by one /api/bulkUpdate request; clients send larger sets in chunks. */
export const MAX_BULK_UPDATE_IDS = 100;
