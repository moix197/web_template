const LONGEST_WAIT_MS = 10_000;
let latestSave: Promise<unknown> = Promise.resolve();
let waiting = 0;

/** Asks the browser to warn before the page is left: a save that still waits would be lost. */
const warnBeforeLeaving = (event: BeforeUnloadEvent) => event.preventDefault();

function countWaiting(change: 1 | -1) {
    waiting += change;
    if (waiting > 0) window.addEventListener("beforeunload", warnBeforeLeaving);
    else window.removeEventListener("beforeunload", warnBeforeLeaving);
}

/**
 * The saves of a page run one after the other, so that two quick changes of one
 * person (also of a sum both fields belong to) do not count as two people changing
 * the record at the same moment. A save that hangs does not hold up the rest.
 * Do not call it inside a save that already runs in order: it would wait for itself.
 */
export function saveInOrder<T>(save: () => Promise<T>): Promise<T> {
    const tooLong = new Promise((resolve) => setTimeout(resolve, LONGEST_WAIT_MS));
    countWaiting(1);
    const current = Promise.race([latestSave, tooLong]).then(() => {
        countWaiting(-1);
        return save();
    });
    latestSave = current.catch(() => undefined);
    return current;
}
