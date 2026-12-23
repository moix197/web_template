import React from "react";
import { default as NextLink } from "next/link";

function Link({
	href,
	children,
	className,
	tabIndex,
}: {
	href: string;
	children: React.ReactNode;
	className?: string;
	tabIndex?: number;
}) {
	return (
		<NextLink href={href} className={className} tabIndex={tabIndex}>
			{children}
		</NextLink>
	);
}

export { Link };
