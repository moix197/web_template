"use client";

import { Button, Modal, ModalBody, Spinner } from "flowbite-react";
import { HiOutlineExclamationCircle } from "@react-icons/all-files/hi/HiOutlineExclamationCircle";
import { SolidButton } from "../buttons/GeneralButtons";
import { MouseEvent } from "react";

type ConfirmationModalProps = {
	isOpen: boolean;
	onConfirm?: (
		e: MouseEvent<HTMLButtonElement | HTMLAnchorElement>
	) => void | Promise<void>;
	onClose?: (e?: any) => void;
	closeText?: string;
	confirmText?: string;
	titleText?: string;
	href?: string; // if your SolidButton supports links
	isLoading?: boolean;
};

function ConfirmationModal({
	onConfirm,
	onClose,
	closeText = "No, cancel",
	confirmText = "Yes, I'm sure",
	titleText = "Are you sure you want to delete this item?",
	isOpen,
	href,
	isLoading = false,
}: ConfirmationModalProps) {
	return (
		<Modal show={isOpen} onClose={onClose} size="md" popup>
			<ModalBody className="pt-4">
				{isLoading ? (
					<div className="w-full flex justify-center items-center py-6">
						<Spinner size="xl" aria-label="Loading" />
					</div>
				) : (
					<div className="text-center">
						<HiOutlineExclamationCircle className="mx-auto mb-4 h-20 w-20 text-gray-400 dark:text-gray-200" />
						<h3 className="mb-5 text-lg font-normal text-gray-500 dark:text-gray-400">
							{titleText}
						</h3>

						<div className="flex justify-center gap-4">
							{(onConfirm || href) && (
								<SolidButton
									href={href}
									isLoading={isLoading}
									onClick={
										onConfirm
											? async (e) => {
													// If it's a link AND you also want to run confirm logic first,
													// prevent navigation, run the action, then close (and optionally navigate).
													if (href) e.preventDefault();

													await onConfirm(e);
													onClose?.(e);

													// Optional: if you prevented default above and SolidButton won't auto-navigate,
													// manually navigate here (pick one that matches your app):
													if (href) {
														// window.location.href = href;
														// or use next/navigation's router.push if this is a client component
														// router.push(href);
													}
											  }
											: undefined
									}
								>
									{confirmText}
								</SolidButton>
							)}
							{onClose && (
								<Button
									className="!cursor-pointer"
									color="alternative"
									onClick={onClose}
									isLoading={isLoading}
								>
									{closeText}
								</Button>
							)}
						</div>
					</div>
				)}
			</ModalBody>
		</Modal>
	);
}

export { ConfirmationModal };
