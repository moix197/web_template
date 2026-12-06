import { useMemo } from "react";
import { RelatedItem } from "../RelatedItem";
import { SectionBorder } from "@moix197/base-ui";
import { TitleXl } from "@moix197/base-ui";

interface RelatedItemDef {
	name: string;
	relatedValue: string;
	[key: string]: unknown;
}

interface RelatedItemListProps {
	parentId?: string;
	relatedItemsAry?: RelatedItemDef[];
	btnText?: string;
	className?: string;
}

function RelatedItemList({
	parentId,
	relatedItemsAry = [],
	btnText = "",
	className,
}: RelatedItemListProps) {
	const getRelatedItemValues = (relatedItem: RelatedItemDef) => {
		const newTempObj: Record<string, string | undefined> = {};
		newTempObj[relatedItem.relatedValue] = parentId;
		return newTempObj;
	};

	const relatedItems = useMemo(() => {
		if (relatedItemsAry.length <= 0) return [];

		return relatedItemsAry.map((item) => ({
			...item,
			values: getRelatedItemValues(item),
		}));
	}, [relatedItemsAry, parentId]);

	return (
		<>
			{relatedItems.map((item, index) => (
				<SectionBorder key={`related_item_${index}`} className={className}>
					<div className="w-full flex justify-between items-center">
						<TitleXl>{item.name}</TitleXl>
						<RelatedItem item={item.values} category={item.name} />
					</div>
				</SectionBorder>
			))}
		</>
	);
}

export { RelatedItemList };
