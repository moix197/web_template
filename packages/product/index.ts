/**
 * What core reads from this app: core imports `@moix197/product` and
 * `@moix197/product/theme.css`, nothing deeper. Everything here can end up in
 * the browser, so never export a server-only value. Scripts load it too:
 * nothing it imports may contain JSX.
 */
export { brand } from "./brand";
export { settings } from "./settings";
export { signInPanel } from "./signInPanel";
