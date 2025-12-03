import React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "../../lib/utils";

// Map size variants to Tailwind classes
const sizeMap = {
	xs: "h-3 w-3",
	sm: "h-4 w-4",
	md: "h-6 w-6",
	lg: "h-8 w-8",
	xl: "h-10 w-10",
};

// Map color variants to Tailwind classes (matching existing theme)
const colorMap = {
	default: "text-primary-600",
	failure: "text-red-600",
	gray: "text-gray-600 dark:text-gray-300",
	third: "text-third",
	info: "text-cyan-600",
	pink: "text-pink-600",
	purple: "text-purple-600",
	success: "text-green-500",
	warning: "text-yellow-400",
};

interface LoadingContProps {
	className?: string;
	children?: React.ReactNode;
	isLoading: boolean;
	size?: "xs" | "sm" | "md" | "lg" | "xl";
	color?: "info" | "success" | "failure" | "warning" | "pink" | "purple" | "default" | "gray" | "third";
}

function LoadingCont({
	className,
	children,
	isLoading = false,
	size = "md",
	color = "default",
}: LoadingContProps) {
	return (
		<>
			{isLoading ? (
				<div className={cn("flex items-center justify-center", className)}>
					<Loader2
						className={cn(
							"animate-spin",
							sizeMap[size],
							colorMap[color]
						)}
						aria-label="Loading"
					/>
				</div>
			) : (
				children && children
			)}
		</>
	);
}

export { LoadingCont };
