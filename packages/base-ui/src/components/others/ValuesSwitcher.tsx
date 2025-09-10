"use client";
import { SolidButton } from "../buttons/GeneralButtons";
import { useMemo, useState } from "react";
import { HiOutlineSwitchHorizontal } from "@react-icons/all-files/hi/HiOutlineSwitchHorizontal";
import { IoIosSettings } from "@react-icons/all-files/io/IoIosSettings";
import { LoadingCont } from "../loaders/LoadingCont";

function ValuesSwitcher({
	itemsLabel,
	noItemsLabel,
	noItemshref,
	items = [],
	activeItem,
	cb,
}) {
	const [isLoading, setIsLoading] = useState(false);
	const [showSwitchItems, setShowSwitchItems] = useState(false);

	const label = useMemo(() => {
		const found = items.find((i) => i._id === activeItem);
		return found?.name ?? itemsLabel;
	}, [items, activeItem, itemsLabel]);

	if (!items.length && noItemshref) {
		return <SolidButton href={noItemshref}>{noItemsLabel}</SolidButton>;
	}

	return (
		<div className="w-auto">
			<div className="w-full relative group">
				{activeItem && itemsLabel && (
					<div className="absolute bottom-[calc(100%+2px)] left-0 w-full text-center uppercase py-2 px-3 text-xs bg-primary pointer-events-none">
						{itemsLabel}
					</div>
				)}
				<div
					className={`flex flex-row items-center cursor-pointer bg-primary px-3 py-3 ${
						isLoading ? "justify-center" : "justify-between"
					}`}
				>
					<LoadingCont isLoading={isLoading} size="md">
						<div>{label}</div>
						<div className="flex gap-1">
							<div className="p-2 hover:bg-third rounded-md">
								<IoIosSettings />
							</div>
							{items?.length > 1 && (
								<div
									className={`p-2 hover:bg-third rounded-md ${
										showSwitchItems && "bg-gray-700"
									}`}
									onClick={() => {
										setShowSwitchItems(!showSwitchItems);
									}}
								>
									<HiOutlineSwitchHorizontal />
								</div>
							)}
						</div>
					</LoadingCont>
				</div>
				{!isLoading && (
					<div
						className={`absolute w-auto min-w-[200px] bottom-full md:bottom-0 md:left-full left-0 bg-gray-700 rounded-md  ${
							showSwitchItems ? "block" : "hidden"
						}`}
					>
						{items
							.filter((item) => item._id !== activeItem)
							.map((item) => (
								<div
									className="px-3 py-2 hover:bg-third cursor-pointer border-b border-gray-600 last:border-0 last:rounded-b-md first:rounded-t-md"
									key={item._id}
									onClick={async () => {
										if (isLoading) return;
										setIsLoading(true);
										await cb?.(item);
										setIsLoading(false);
									}}
								>
									{item.name}
								</div>
							))}
					</div>
				)}
			</div>
		</div>
	);
}

export { ValuesSwitcher };
