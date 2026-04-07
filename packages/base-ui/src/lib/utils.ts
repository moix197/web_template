import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}

export function isEventInsideToaster(
	event: { target: EventTarget | null } | null | undefined,
): boolean {
	const target = (event?.target as HTMLElement | null) ?? null;
	return !!target?.closest("[data-sonner-toaster]");
}
