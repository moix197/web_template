import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const eslintConfig = [
	{
		ignores: [
			"**/.next/**",
			"**/out/**",
			"**/build/**",
			"**/dist/**",
			"**/.turbo/**",
			"**/coverage/**",
		],
	},
	...nextCoreWebVitals,
	...nextTypescript,
	// Enforce no-console in migrated directories. Excludes test files.
	// Scope: queue workers, mailer, and all webhook handlers — migrated to
	// @moix197/observability logger in observability-completion Phase 1.
	{
		files: [
			"packages/queue/src/**/*.ts",
			"packages/mailer/src/**/*.ts",
			"apps/base-app/src/app/api/webhooks/**/*.ts",
		],
		ignores: ["**/__tests__/**"],
		rules: {
			"no-console": "error",
		},
	},
];

export default eslintConfig;
