/** Schema fields of `Recheck` (@moix197/payments): when the unfinished-payments job looks again. */
export const recheckFields = {
    count: { type: Number, required: true },
    nextAt: { type: Date, required: true },
};
