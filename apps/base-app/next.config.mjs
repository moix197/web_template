/** @type {import('next').NextConfig} */
const nextConfig = {
	transpilePackages: [
		"@moix197/dashboard",
		"@moix197/base-ui",
		"@moix197/book",
		"@moix197/db",
		"@moix197/file_explorer",
		"@moix197/auth",
		"@moix197/forms",
		"@moix197/next-ui",
		"@moix197/notifications",
		"@moix197/validation",
		"@moix197/text-editor",
		"@moix197/helpers",
		"@moix197/workspaces",
	],
	images: {
		domains: ["rojdgmekxxsgaheyuzhz.supabase.co"],
	},
	reactStrictMode: false,
};

export default nextConfig;
