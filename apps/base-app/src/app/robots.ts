import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
	const isProduction = process.env.NODE_ENV === "production";

	if (!isProduction) {
		return {
			rules: { userAgent: "*", disallow: "/" },
		};
	}

	return {
		rules: {
			userAgent: "*",
			allow: "/",
			disallow: ["/dashboard/", "/api/"],
		},
		sitemap: "https://timioo.com/sitemap.xml",
	};
}
