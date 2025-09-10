"use client";

import { Button } from "flowbite-react";
import { Spinner } from "flowbite-react";
import React, { useState } from "react";
import { Link } from "@moix197/next-ui";
import { ConfirmationModal } from "../modals/ConfirmationModal";
import { LoadingCont } from "@moix197/base-ui";

interface Props {
	children?: React.ReactNode;
	href?: string;
	className?: string;
	color?: string;
	spinner?: { size?: string; color?: string; className?: string };
	spinnerColor?: string;
	spinnerSize?: string;
	disabled?: boolean;
	isLoading?: boolean;
	checkConfirmation?: boolean;
	onClick?: (() => void) | (() => Promise<void>) | undefined | null;
}

const SolidButton = ({
	children,
	href,
	className,
	color = "primary",
	spinner = {
		size: "sm",
		color: "info",
		className: "",
	},
	onClick = undefined,
	disabled = false,
	isLoading = false,
	checkConfirmation = false,
}: Props) => {
	const [isConfirmationModalOpen, setIsConfirmationModalOpen] = useState(false);

	const buttonProps = {
		className: `flex uppercase !cursor-pointer w-full bg-third hover:third-dark !ring-0 ${className}`,
		color: "blue" as const,
		...(href ? { as: Link, href } : {}),
		...(onClick && !href
			? {
					onClick: (e) => {
						if (!disabled && !isLoading && !checkConfirmation) {
							onClick(e);
						} else if (!disabled && !isLoading && checkConfirmation) {
							e.preventDefault();
							e.stopPropagation();
							setIsConfirmationModalOpen(true);
						}
					},
			  }
			: {}),
	};

	return (
		<>
			{checkConfirmation && (
				<ConfirmationModal
					isOpen={isConfirmationModalOpen}
					isLoading={isLoading}
					onClose={(e) => {
						e.preventDefault();
						e.stopPropagation();
						setIsConfirmationModalOpen(false);
					}}
					onConfirm={onClick}
				></ConfirmationModal>
			)}
			<Button {...buttonProps}>
				{children}
				{isLoading && (
					<LoadingCont
						isLoading={isLoading}
						size={spinner?.size || "sm"}
						color={spinner?.color || undefined}
						className={`absolute top-[2px] left-[2px] w-[calc(100%-4px)] h-[calc(100%-4px)] z-10 bg-third flex justify-center items-center ${spinner?.className}`}
					></LoadingCont>
				)}
			</Button>
		</>
	);
};

export { SolidButton };
