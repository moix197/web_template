import type { MetadataRoute } from "next";
import { serverSettings } from "@moix197/product/server";
import { getSiteUrl } from "@/lib/siteUrl";

// The site URL is a runtime setting: one Docker image serves several environments.
export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
	const baseUrl = getSiteUrl();
	if (!baseUrl) return [];

	return [
		{
			url: baseUrl,
			lastModified: new Date(),
			changeFrequency: "weekly",
			priority: 1,
		},
		{
			url: `${baseUrl}/login`,
			lastModified: new Date(),
			changeFrequency: "monthly",
			priority: 0.8,
		},
		...(serverSettings.sitemap ?? []).map(({ path, ...entry }) => ({
			...entry,
			url: `${baseUrl}${path}`,
			lastModified: new Date(),
		})),
	];
}
