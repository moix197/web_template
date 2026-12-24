import type { Config } from "tailwindcss";
import baseConfig from "../../tailwind.config";

const config: Config = {
	content: [
		"./src/**/*.{js,ts,jsx,tsx}",
		"../../packages/*/src/**/*.{js,ts,jsx,tsx,mdx}",
		"../../packages/product/**/*.{ts,tsx}",
	],
	presets: [baseConfig],
};

export default config;
