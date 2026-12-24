/**
 * What core reads from this app: core imports `@moix197/product` and
 * `@moix197/product/theme.css`, nothing deeper. Everything here can end up in
 * the browser, so never export a server-only value.
 */
export { brand } from "./brand";
export { signInPanel } from "./signInPanel";
