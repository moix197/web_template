import {
  isActiveStatus,
  isPendingStatus,
  isTerminalStatus,
  isInactiveStatus,
} from "@moix197/helpers";

type BadgeColor = "success" | "warning" | "failure" | "info" | "gray";

const inProgressStatuses = new Set([
  "draft",
  "in_progress",
  "sent",
  "processing",
  "unread",
  "read",
  "needsResync",
  "revision",
]);

export function getStatusBadgeColor(status: string): BadgeColor {
  if (!status) return "gray";
  if (isActiveStatus(status)) return "success";
  if (isPendingStatus(status)) return "warning";
  if (isTerminalStatus(status)) return "failure";
  if (isInactiveStatus(status)) return "gray";
  if (inProgressStatuses.has(status)) return "info";
  return "gray";
}

const borderColorMap: Record<BadgeColor, string> = {
  success: "border-l-green-500",
  warning: "border-l-yellow-500",
  failure: "border-l-red-500",
  info: "border-l-blue-500",
  gray: "border-l-gray-500",
};

export function getStatusBorderColor(status: string): string {
  return borderColorMap[getStatusBadgeColor(status)];
}
