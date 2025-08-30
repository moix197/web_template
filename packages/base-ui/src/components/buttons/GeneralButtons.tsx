"use client";

import { Button } from "flowbite-react";
import { Spinner } from "flowbite-react";
import React, { useState } from "react";
import { Link } from "@moix197/next-ui";
import { ConfirmationModal } from "../modals/ConfirmationModal";

interface Props {
	children: React.ReactNode;
	href?: string;
	className?: string;
	color?: string;
	spinnerColor?: string;
	spinnerSize?: string;
	disabled?: boolean;
	isLoading?: boolean;
	checkConfirmation?: boolean;
	onClick?: (() => void) | (() => Promise<void>) | undefined;
}

const SolidButton = ({
	children,
	href,
	className,
	color = "primary",
	spinnerColor = "info",
	spinnerSize = "sm",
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
				{!isLoading ? (
					children
				) : (
					<Spinner
						size={spinnerSize}
						color={spinnerColor}
						aria-label="Loading Button"
					></Spinner>
				)}
			</Button>
		</>
	);
};

export { SolidButton };
