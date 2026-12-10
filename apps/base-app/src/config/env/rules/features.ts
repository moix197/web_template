/**
 * Feature-conditional startup checks (poc-workspaces C01). Server-only.
 *
 * The derived payment encryption pair (`PAYMENT_ENCRYPTION_KEY/_SALT` from
 * `APP_SECRET`) encrypts billing and payments credentials and email
 * integration tokens, so the warning names only the features enabled for an
 * enabled industry. Never logs values (`warnIfDerivedEncryptionKeyInUse`).
 */
import { warnIfDerivedEncryptionKeyInUse } from "@moix197/helpers/src/server/appSecrets";
import { deploymentHasFeature, type IndustryFeature } from "@/lib/industryFeatures";

const DERIVED_KEY_FEATURES: readonly IndustryFeature[] = ["billing", "payments", "gmail"];

/** The deployment's features whose stored credentials use the payment encryption pair. */
export function featuresUsingEncryptionKey(): IndustryFeature[] {
    return DERIVED_KEY_FEATURES.filter(deploymentHasFeature);
}

/** Warns once when the pair is derived and an enabled feature stores credentials with it. */
export function warnIfDerivedKeyUsedByEnabledFeatures(
    env: Readonly<Record<string, string | undefined>> = process.env,
    log: (message: string) => void = console.warn,
): boolean {
    return warnIfDerivedEncryptionKeyInUse(featuresUsingEncryptionKey(), env, log);
}
