/**
 * Detect if the app is running in PWA standalone mode (added to home screen).
 *
 * Returns `false` on the server (SSR/SSG) — safe to call in any context.
 *
 * @returns `true` when the browser reports `display-mode: standalone`,
 *          `false` in every other context (normal browser tab, SSR).
 *
 * @example
 * if (isPwaStandaloneMode()) {
 *   // Use polling-based OAuth instead of direct redirect
 * }
 */
export function isPwaStandaloneMode(): boolean {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(display-mode: standalone)").matches;
}
