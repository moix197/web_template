import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

/** Next's rule sets apply to the Next app only (`basePath` is relative to this file). */
const forBaseApp = (configs) => configs.map((config) => ({ ...config, basePath: "apps/base-app" }));

/** typescript-eslint's parser + plugin, as eslint-config-next ships them. */
const typescriptEslintBase = nextTypescript.find((config) => config.name === "typescript-eslint/base");
if (!typescriptEslintBase) throw new Error("eslint-config-next/typescript no longer exports typescript-eslint/base");

/** react-hooks plugin (no rules enabled): package files carry `react-hooks/*` disable comments. */
const reactHooksPlugin = nextCoreWebVitals.find((config) => config.name === "next")?.plugins?.["react-hooks"];
if (!reactHooksPlugin) throw new Error("eslint-config-next/core-web-vitals no longer ships the react-hooks plugin");

/** `@ts-ignore` and `@ts-nocheck` are banned; `@ts-expect-error` needs a written reason. */
const banTsComment = [
	"error",
	{
		"ts-ignore": true,
		"ts-nocheck": true,
		"ts-expect-error": "allow-with-description",
		minimumDescriptionLength: 10,
	},
];

const TEST_FILES = ["**/__tests__/**", "**/*.test.{ts,tsx}", "**/test-setup.ts", "packages/test-utils/**", "apps/e2e/**"];

const eslintConfig = [
	{
		ignores: [
			"**/.next/**",
			"**/out/**",
			"**/build/**",
			"**/dist/**",
			"**/.turbo/**",
			"**/coverage/**",
			"apps/e2e/.output/**",
		],
	},
	...forBaseApp(nextCoreWebVitals),
	...forBaseApp(nextTypescript),
	// Shared packages and the MCP server: only the type-safety bans (no
	// Next / React rule sets).
	{
		...typescriptEslintBase,
		plugins: { ...typescriptEslintBase.plugins, "react-hooks": reactHooksPlugin },
		name: "workspaces/type-safety",
		files: ["packages/**/*.{ts,tsx,mts,cts}", "apps/mcp-server/**/*.{ts,tsx,mts,cts}", "apps/e2e/**/*.{ts,tsx,mts,cts}"],
		// Disable comments there target the app-only rule sets this block does not run.
		linterOptions: { reportUnusedDisableDirectives: "off" },
		rules: {
			"@typescript-eslint/no-explicit-any": "error",
			"@typescript-eslint/ban-ts-comment": banTsComment,
		},
	},
	{
		name: "base-app/ban-ts-comment",
		files: ["apps/base-app/**/*.{ts,tsx,mts,cts}"],
		rules: { "@typescript-eslint/ban-ts-comment": banTsComment },
	},
	// Production code narrows instead of asserting. Tests may use `x!`: a wrong
	// one fails the test.
	{
		name: "production/no-unchecked-assertions",
		files: ["packages/**/*.{ts,tsx,mts,cts}", "apps/**/*.{ts,tsx,mts,cts}"],
		ignores: TEST_FILES,
		rules: {
			"@typescript-eslint/no-non-null-assertion": "error",
			"no-restricted-syntax": [
				"error",
				{
					selector: "TSAsExpression > TSAsExpression[typeAnnotation.type='TSUnknownKeyword']",
					message: "`as unknown as X` turns type checking off. Narrow the value or fix its type; if it is really needed, disable this line with the reason.",
				},
			],
		},
	},
	// Enforce no-console in migrated directories. Excludes test files.
	// Scope: queue workers, mailer, and all webhook handlers — migrated to
	// @moix197/observability logger in observability-completion Phase 1.
	{
		files: [
			"packages/queue/src/**/*.ts",
			"packages/mailer/src/**/*.ts",
			"apps/base-app/src/app/api/webhooks/**/*.ts",
		],
		// inlineDriver.ts (Vercel queue driver) predates package linting and still
		// logs to the console (its tests spy on it).
		ignores: ["**/__tests__/**", "packages/queue/src/inlineDriver.ts"],
		rules: {
			"no-console": "error",
		},
	},
];

export default eslintConfig;
