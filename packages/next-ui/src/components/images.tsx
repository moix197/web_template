import React from "react";
import { default as NextImage } from "next/image";

function Image({
	src,
	alt,
	width = 100,
	height = 100,
	fill = false,
	className = "",
}: {
	src: string;
	alt: string;
	width?: number | null;
	height?: number | null;
	fill?: boolean;
	className?: string;
}) {
	return (
		<NextImage
			width={width ?? undefined}
			height={height ?? undefined}
			src={src}
			alt={alt}
			fill={fill}
			className={className}
		/>
	);
}

export { Image };
