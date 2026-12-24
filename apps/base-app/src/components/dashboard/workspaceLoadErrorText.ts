import type { ConfigState } from "@moix197/helpers";

/**
 * The reason to show when a workspace does not open. The config error goes
 * first: it names the cause (an industry this app does not have), where the
 * membership error only says "no permission".
 */
export function workspaceLoadErrorText<T>(
  configState: ConfigState | null | undefined,
  membershipError: T,
): string | T {
  return configState?.status === "error" ? configState.message : membershipError;
}
