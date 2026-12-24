import type { Mock } from "vitest";

/**
 * Options controlling an {@link expectIdempotent} run.
 */
export interface ExpectIdempotentOptions {
    /**
     * Mocks that represent a side-effecting write. After the first
     * invocation of `fn`, none of these mocks should accumulate any
     * additional calls across subsequent invocations. Passing an empty
     * array (the default) turns this into a "doesn't throw across N
     * runs" smoke check.
     */
    writeMocks?: Mock[];
    /**
     * How many times to invoke `fn`. Must be at least 2 — idempotency
     * can't be verified with a single call. Default: 2.
     */
    times?: number;
}

/**
 * Runs `fn(input)` multiple times and asserts that the operation is
 * idempotent — that is, after the first invocation, subsequent
 * invocations produce zero additional calls on the provided
 * `writeMocks`.
 *
 * Generic by design — the helper doesn't know what domain `fn` belongs
 * to. It applies equally well to:
 *   - webhook replay tests (duplicate external-provider delivery)
 *   - queue retry tests (background job re-enqueues)
 *   - notification retry tests (delivery dedupe)
 *   - any at-least-once delivery path
 *
 * ### Why the first call establishes baseline
 * The first call IS allowed to have side effects — that's the whole
 * point of the function. Idempotency is about what happens on the
 * second, third, ... calls. So we snapshot the write-mock counts after
 * the first call and assert nothing new happens afterwards.
 *
 * @example
 *   const mocks = makeDbMocks();
 *   mocks.getDataFromDb
 *       .mockResolvedValueOnce(null)                    // first run: not found
 *       .mockResolvedValue({ _id: "x", status: "done" }); // replays: found
 *
 *   await expectIdempotent(
 *       (evt) => handleEvent(evt, { db: mocks }),
 *       eventPayload,
 *       { writeMocks: [mocks.addItemToDb] },
 *   );
 */
export async function expectIdempotent<I>(
    fn: (input: I) => unknown | Promise<unknown>,
    input: I,
    options: ExpectIdempotentOptions = {},
): Promise<void> {
    const { writeMocks = [], times = 2 } = options;

    if (times < 2) {
        throw new Error(
            `expectIdempotent: \`times\` must be at least 2 to verify idempotency (got ${times}).`,
        );
    }

    // First invocation is allowed to write — it's the baseline.
    await fn(input);
    const baseline = writeMocks.map((mock) => ({ mock, calls: mock.mock.calls.length }));

    // Subsequent invocations must NOT add any new calls to the watched mocks.
    for (let i = 1; i < times; i++) {
        await fn(input);
    }

    baseline.forEach(({ mock, calls }) => {
        const added = mock.mock.calls.length - calls;
        if (added > 0) {
            throw new Error(
                `expectIdempotent: across ${times} invocations, a watched mock ` +
                    `accumulated ${added} extra call(s) beyond the first invocation. ` +
                    `The operation is not idempotent — each replay produced a new write.`,
            );
        }
    });
}
