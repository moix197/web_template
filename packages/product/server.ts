/**
 * What only core's server reads from this app. A test proves no browser file can
 * reach this one, so import it from server code only. Scripts load it too:
 * nothing it imports may contain JSX.
 */
import type { ProductServerSettings } from "@moix197/helpers";

export const serverSettings: ProductServerSettings = {};
