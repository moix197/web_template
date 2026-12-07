"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

type BeforeInstallPromptEvent = Event & {
	prompt: () => Promise<void>;
	userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type UsePwaInstallPromptResult = {
	canInstall: boolean;
	isIos: boolean;
	isStandalone: boolean;
	dismissed: boolean;
	triggerInstall: () => Promise<"accepted" | "dismissed" | "unavailable">;
	dismiss: () => void;
};

const STORAGE_PREFIX = "pwa_install_dismissed";

function detectIos(): boolean {
	if (typeof navigator === "undefined") return false;
	const ua = navigator.userAgent;
	// iPadOS 13+ reports as Mac by default; disambiguate via touch points.
	const isIpadAsMac =
		/Mac/.test(ua) && typeof navigator.maxTouchPoints === "number" && navigator.maxTouchPoints > 1;
	return /iphone|ipad|ipod/i.test(ua) || isIpadAsMac;
}

function detectStandalone(): boolean {
	if (typeof window === "undefined") return false;
	return window.matchMedia?.(STANDALONE_QUERY).matches ?? false;
}

const STANDALONE_QUERY = "(display-mode: standalone)";

const subscribeNoop = () => () => {};

function subscribeStandalone(onChange: () => void): () => void {
	const mql = window.matchMedia?.(STANDALONE_QUERY);
	mql?.addEventListener?.("change", onChange);
	return () => mql?.removeEventListener?.("change", onChange);
}

function readDismissed(storageKey: string | null): boolean {
	if (!storageKey) return false;
	try {
		return localStorage.getItem(storageKey) === "1";
	} catch {
		return false;
	}
}

function writeDismissed(storageKey: string | null): void {
	if (!storageKey) return;
	try {
		localStorage.setItem(storageKey, "1");
	} catch {
		// Private mode or sandboxed iframes can throw — banner still hides for this session.
	}
}

export function usePwaInstallPrompt(
	tenantSlug?: string,
	userId?: string,
): UsePwaInstallPromptResult {
	// User-scoped key when userId is available so dismissing in one account
	// doesn't silence the banner for a different user on the same device.
	// Falls back to tenant-only scoping (or no scoping) when userId isn't available yet.
	const storageKey =
		userId && tenantSlug
			? `${STORAGE_PREFIX}:${userId}:${tenantSlug}`
			: tenantSlug
				? `${STORAGE_PREFIX}:${tenantSlug}`
				: null;

	const [deferredPrompt, setDeferredPrompt] =
		useState<BeforeInstallPromptEvent | null>(null);
	const [installed, setInstalled] = useState(false);
	// Storage key the banner was dismissed for in this session (covers storage
	// that throws, e.g. private mode, where the stored flag cannot be read back).
	const [dismissedFor, setDismissedFor] = useState<{ key: string | null } | null>(
		null,
	);

	// Client-only reads: server/hydration snapshot is false, then the real value.
	const isIos = useSyncExternalStore(subscribeNoop, detectIos, () => false);
	const isStandalone =
		useSyncExternalStore(subscribeStandalone, detectStandalone, () => false) ||
		installed;
	const storedDismissed = useSyncExternalStore(
		subscribeNoop,
		() => readDismissed(storageKey),
		() => false,
	);
	const dismissed =
		storedDismissed ||
		(dismissedFor !== null && dismissedFor.key === storageKey);

	useEffect(() => {
		function onBeforeInstallPrompt(event: Event) {
			event.preventDefault();
			setDeferredPrompt(event as BeforeInstallPromptEvent);
		}
		function onAppInstalled() {
			setDeferredPrompt(null);
			setInstalled(true);
		}

		window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
		window.addEventListener("appinstalled", onAppInstalled);

		return () => {
			window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
			window.removeEventListener("appinstalled", onAppInstalled);
		};
	}, []);

	const triggerInstall = useCallback(async () => {
		if (!deferredPrompt) return "unavailable" as const;
		try {
			await deferredPrompt.prompt();
			const { outcome } = await deferredPrompt.userChoice;
			return outcome;
		} finally {
			setDeferredPrompt(null);
		}
	}, [deferredPrompt]);

	const dismiss = useCallback(() => {
		writeDismissed(storageKey);
		setDismissedFor({ key: storageKey });
	}, [storageKey]);

	return {
		canInstall: deferredPrompt !== null,
		isIos,
		isStandalone,
		dismissed,
		triggerInstall,
		dismiss,
	};
}
