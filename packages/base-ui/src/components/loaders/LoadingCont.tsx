import React from "react";
import { Spinner } from "flowbite-react";

interface LoadingContProps {
	children?: React.ReactNode;
	isLoading: boolean;
	size?: "xs" | "sm" | "md" | "lg";
	color?: "info" | "success" | "failure" | "warning" | "pink" | "purple";
}

function LoadingCont({
	children,
	isLoading = false,
	size = "md",
	color,
}: LoadingContProps) {
	return (
		<>
			{isLoading ? (
				<Spinner
					aria-label="Loading Button"
					size={size}
					color={color || undefined}
				></Spinner>
			) : (
				children && children
			)}
		</>
	);
}

export { LoadingCont };
