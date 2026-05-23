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
	// Scope: queue workers, mailer, and migrated webhook handlers — all migrated
	// to @moix197/observability logger in observability-completion Phase 1.
	// Note: apps/base-app/src/app/api/webhooks/gmail/** is not yet migrated
	// and is intentionally excluded from this override until a follow-up PR.
	{
		files: [
			"packages/queue/src/**/*.ts",
			"packages/mailer/src/**/*.ts",
			"apps/base-app/src/app/api/webhooks/paypal/**/*.ts",
			"apps/base-app/src/app/api/webhooks/mercadopago/**/*.ts",
		],
		ignores: ["**/__tests__/**"],
		rules: {
			"no-console": "error",
		},
	},
];

export default eslintConfig;
