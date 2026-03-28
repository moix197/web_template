import {
  isActiveStatus,
  isPendingStatus,
  isTerminalStatus,
  isInactiveStatus,
} from "@moix197/helpers";

type BadgeColor = "success" | "completed" | "warning" | "failure" | "info" | "gray";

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

const completedStatuses = new Set(["done", "completed"]);

export function getStatusBadgeColor(status: string): BadgeColor {
  if (!status) return "gray";
  if (completedStatuses.has(status)) return "completed";
  if (isActiveStatus(status)) return "success";
  if (isPendingStatus(status)) return "warning";
  if (isTerminalStatus(status)) return "failure";
  if (isInactiveStatus(status)) return "gray";
  if (inProgressStatuses.has(status)) return "info";
  return "gray";
}

const borderColorMap: Record<BadgeColor, string> = {
  success: "border-l-green-500",
  completed: "border-l-emerald-600",
  warning: "border-l-yellow-500",
  failure: "border-l-red-500",
  info: "border-l-blue-500",
  gray: "border-l-gray-500",
};

export function getStatusBorderColor(status: string): string {
  return borderColorMap[getStatusBadgeColor(status)];
}
