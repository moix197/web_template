"use client";

import { Button, Modal, ModalBody, ModalHeader } from "flowbite-react";
import { HiOutlineExclamationCircle } from "react-icons/hi";
import { Spinner } from "flowbite-react";

function ConfirmationModal({
	onConfirm,
	onClose,
	closeText = "No, cancel",
	confirmText = "Yes, I'm sure",
	titleText = "Are you sure you want to delete this item?",
	isOpen,
	isLoading,
}) {
	return (
		<>
			{
				<Modal show={isOpen} size="md" popup>
					<ModalBody className="pt-4">
						{isLoading ? (
							<div className="w-full flex justify-center items-center">
								{" "}
								<Spinner size="xl" aria-label="Loading"></Spinner>
							</div>
						) : (
							<div className="text-center">
								<HiOutlineExclamationCircle className="mx-auto mb-4 h-20 w-20 text-gray-400 dark:text-gray-200" />
								<h3 className="mb-5 text-lg font-normal text-gray-500 dark:text-gray-400">
									{titleText}
								</h3>
								<div className="flex justify-center gap-4">
									{onConfirm && (
										<Button
											color="red"
											className="!cursor-pointer"
											onClick={async (e) => {
												await onConfirm(e);
												if (onClose) onClose(e);
											}}
										>
											{confirmText}
										</Button>
									)}
									{onClose && (
										<Button
											className="!cursor-pointer"
											color="alternative"
											onClick={onClose}
										>
											{closeText}
										</Button>
									)}
								</div>
							</div>
						)}
					</ModalBody>
				</Modal>
			}
		</>
	);
}

export { ConfirmationModal };
