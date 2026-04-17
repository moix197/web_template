"use client";

import { useCallback, useEffect, useState } from "react";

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
	return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function detectStandalone(): boolean {
	if (typeof window === "undefined") return false;
	return window.matchMedia?.("(display-mode: standalone)").matches ?? false;
}

export function usePwaInstallPrompt(tenantSlug?: string): UsePwaInstallPromptResult {
	const storageKey = tenantSlug ? `${STORAGE_PREFIX}:${tenantSlug}` : null;

	const [deferredPrompt, setDeferredPrompt] =
		useState<BeforeInstallPromptEvent | null>(null);
	const [isIos, setIsIos] = useState(false);
	const [isStandalone, setIsStandalone] = useState(false);
	const [dismissed, setDismissed] = useState(false);

	useEffect(() => {
		setIsIos(detectIos());
		setIsStandalone(detectStandalone());
		if (storageKey) {
			setDismissed(localStorage.getItem(storageKey) === "1");
		} else {
			setDismissed(false);
		}
	}, [storageKey]);

	useEffect(() => {
		function onBeforeInstallPrompt(event: Event) {
			event.preventDefault();
			setDeferredPrompt(event as BeforeInstallPromptEvent);
		}
		function onAppInstalled() {
			setDeferredPrompt(null);
			setIsStandalone(true);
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
		await deferredPrompt.prompt();
		const { outcome } = await deferredPrompt.userChoice;
		setDeferredPrompt(null);
		return outcome;
	}, [deferredPrompt]);

	const dismiss = useCallback(() => {
		if (storageKey) localStorage.setItem(storageKey, "1");
		setDismissed(true);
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
