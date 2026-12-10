/**
 * Pure logic behind `npm run secrets:print` (scripts/print-secrets.ts).
 * No I/O and no logger: the script decides where text goes. Never imported by
 * an HTTP route; derived secrets are printed only with explicit consent.
 */
import { isUsableAppSecret, type SecretSource } from "@moix197/helpers/src/server/appSecrets";

export const PRINT_SECRETS_CONSENT_FLAG = "--i-understand-this-prints-secrets";
const FORCE_FLAG = "--force";

export type PrintSecretsGuardResult =
    | { ok: true }
    | { ok: false; exitCode: 1 | 2; message: string };

type PrintSecretsGuardInput = {
    argv: readonly string[];
    isTTY: boolean;
    /** Raw APP_SECRET; only checked for usability, never echoed. */
    appSecret?: string;
};

/** Consent flag required; piped stdout needs `--force`; a set but unusable APP_SECRET is refused. */
export function checkPrintSecretsGuards({ argv, isTTY, appSecret }: PrintSecretsGuardInput): PrintSecretsGuardResult {
    if (!argv.includes(PRINT_SECRETS_CONSENT_FLAG)) {
        return { ok: false, exitCode: 2, message: `Refusing to print secrets without ${PRINT_SECRETS_CONSENT_FLAG}.` };
    }
    if (!isTTY && !argv.includes(FORCE_FLAG)) {
        return { ok: false, exitCode: 2, message: `stdout is not a terminal; add ${FORCE_FLAG} to print secrets into a pipe or file.` };
    }
    if (appSecret?.trim() && !isUsableAppSecret(appSecret)) {
        return {
            ok: false,
            exitCode: 1,
            message: "APP_SECRET is set but rejected (needs >=32 chars and >=8 distinct characters); nothing can be derived.",
        };
    }
    return { ok: true };
}

function formatSource({ name, source, value }: SecretSource): string {
    if (source === "derived" && value) return `${name}=${value}`;
    if (source === "explicit") return `${name}=(explicit, not printed)`;
    return `${name}=(missing)`;
}

/** One `NAME=...` line per secret; only derived values are printed. */
export function formatSecretsReport(sources: readonly SecretSource[]): string[] {
    return sources.map(formatSource);
}
