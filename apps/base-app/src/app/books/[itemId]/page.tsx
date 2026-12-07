"use client";

import { FlipSection, findBookInUserTenants } from "@moix197/book";
import { getCall, SectionLayout } from "@moix197/base-ui";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";

export default function Home() {
	const [pagesContent, setPagesContent] = useState([]);
	const { itemId } = useParams() as {
		itemId: string;
	};
	const getPagesData = useCallback(async () => {
		const tenantsResponse = await getCall("/api/getData", {
			category: "tenants",
		});
		const book = await findBookInUserTenants({
			tenants: tenantsResponse?.result?.value || [],
			fetchBook: async (activeTenantId) => {
				const response = await getCall("/api/getData", {
					category: "books",
					activeTenantId,
					data: JSON.stringify({ _id: itemId }),
				});
				return response?.result?.value?.[0];
			},
		});

		if (book?.pages) {
			setPagesContent(book.pages);
		}
	}, [itemId]);

	useEffect(() => {
		getPagesData();
	}, [getPagesData]);

	return (
		<>
			<SectionLayout className="w-full !p-0 min-h-screen">
				{/*<div className="text-center mb-8">
						<TitleXl>Esto es un titulo</TitleXl>
					</div>*/}
				<FlipSection
					pages={pagesContent}
					className=""
					pageClassName={"bg-transparent text-black shadow-2xl drop-shadow-2xl"}
					bookCoverClassName=""
				></FlipSection>
			</SectionLayout>
		</>
	);
}
