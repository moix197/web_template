"use client";

import { FlipSection, findBookInUserTenants } from "@moix197/book";
import { getCall, SectionLayout } from "@moix197/base-ui";
import { useEffect, useState, type ComponentProps } from "react";
import { useParams } from "next/navigation";
import { readProperty } from "@moix197/helpers";

type BookPages = ComponentProps<typeof FlipSection>["pages"];

export default function Home() {
	const [pagesContent, setPagesContent] = useState<BookPages>([]);
	const { itemId } = useParams() as {
		itemId: string;
	};
	useEffect(() => {
		let cancelled = false;

		async function loadPages() {
			const tenantsResponse = await getCall("/api/getData", {
				category: "tenants",
			});
			const tenants = readProperty(
				readProperty(tenantsResponse, "result"),
				"value",
			);
			const book = await findBookInUserTenants({
				tenants: Array.isArray(tenants) ? tenants : [],
				fetchBook: async (activeTenantId) => {
					const response = await getCall("/api/getData", {
						category: "books",
						activeTenantId,
						data: JSON.stringify({ _id: itemId }),
					});
					return readProperty(
						readProperty(readProperty(response, "result"), "value"),
						"0",
					);
				},
			});

			const pages = readProperty(book, "pages");
			if (!cancelled && Array.isArray(pages)) {
				setPagesContent(pages);
			}
		}

		loadPages();
		return () => {
			cancelled = true;
		};
	}, [itemId]);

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
