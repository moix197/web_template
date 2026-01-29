import type { Config } from "tailwindcss";
import baseConfig from "../../tailwind.config";

const config: Config = {
	content: ["./src/**/*.{js,ts,jsx,tsx}"],
	presets: [baseConfig],
	plugins: [require("tailwindcss-animate")],
};

export default config;
