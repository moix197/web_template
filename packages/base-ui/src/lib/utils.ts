import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}

export function isEventInsideToaster(
	event: { target: EventTarget | null } | null | undefined,
): boolean {
	// Unchecked: DOM event targets here are elements; `closest` is read optionally.
	const target = (event?.target as HTMLElement | null) ?? null;
	return !!target?.closest("[data-sonner-toaster]");
}
