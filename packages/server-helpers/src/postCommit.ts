/**
 * Runs a post-commit side effect (hooks, broadcasts, emails, socket
 * disconnects). The write is already committed, so a failure here is logged
 * and swallowed: the response must reflect the committed write, not turn it
 * into a 500 the client would retry.
 */
export async function runPostCommit<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    try {
        return await fn();
    } catch (error) {
        console.error(`[postCommit] ${label} failed after commit:`, error);
        return undefined;
    }
}
