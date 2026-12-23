/**
 * Request header with the path and query of the page being rendered. Next.js
 * layouts can't read their URL, so the proxy sets it on every request it lets
 * through, replacing any value the client sent. It only says which page was
 * asked for: never an authorization input.
 */
export const REQUEST_PATH_HEADER = "x-request-path";
