/**
 * Extra response headers of this app, sent with every page. They can add to
 * core's security headers, never replace one; `apps/base-app/productHeaders.mjs`
 * lists the names. Read when the app is built. Plain JavaScript: `next.config.mjs`
 * loads it. Example: `{ key: "X-Robots-Tag", value: "noindex" }`.
 *
 * @type {{ key: string, value: string }[]}
 */
export const headers = [];
