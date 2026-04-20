"use client";

import { useContext } from "react";
import { useParams } from "next/navigation";
import { AlertBanner, SolidButton } from "@moix197/base-ui";
import { UserSessionDataContext } from "@moix197/auth";
import { useNotificationActions } from "@moix197/notifications";
import { usePwaInstallPrompt } from "@/hooks/usePwaInstallPrompt";

const IOS_SHARE_ICON = (
	<svg
		aria-hidden="true"
		width="18"
		height="18"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		strokeWidth="2"
		strokeLinecap="round"
		strokeLinejoin="round"
	>
		<path d="M12 3v12" />
		<path d="m7 8 5-5 5 5" />
		<path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
	</svg>
);

export function PwaInstallBanner() {
	const params = useParams();
	const tenantSlug = typeof params?.tenantSlug === "string" ? params.tenantSlug : undefined;
	const { session } = useContext(UserSessionDataContext) ?? {};
	const userId = typeof session?.user?.id === "string" ? session.user.id : undefined;

	const { showNotification } = useNotificationActions();
	const { canInstall, isIos, isStandalone, dismissed, triggerInstall, dismiss } =
		usePwaInstallPrompt(tenantSlug, userId);

	if (isStandalone || dismissed) return null;
	if (!canInstall && !isIos) return null;

	async function handleInstall() {
		const outcome = await triggerInstall();
		if (outcome === "accepted") {
			showNotification({ title: "Timioo installed!", type: "success" });
		} else if (outcome === "dismissed") {
			showNotification({ title: "Installation cancelled.", type: "info" });
		}
	}

	const description = isIos
		? "To install Timioo, tap the Share icon and choose 'Add to Home Screen'."
		: "Add Timioo to your home screen for quick access — no browser bar, launches like a native app.";

	return (
		<div className="px-4 md:px-6 pt-4">
			<AlertBanner
				type="info"
				icon={isIos ? IOS_SHARE_ICON : undefined}
				title="Install Timioo"
				description={description}
				onDismiss={dismiss}
				action={
					!isIos && canInstall ? (
						<SolidButton
							onClick={handleInstall}
							className="whitespace-nowrap"
						>
							Install
						</SolidButton>
					) : undefined
				}
			/>
		</div>
	);
}
