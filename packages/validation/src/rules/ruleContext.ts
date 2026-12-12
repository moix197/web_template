/** Env values rules may read (used by the file URL allowlist from Phase 4). */
export interface RuleEnv {
    supabaseUrl?: string;
    imageBaseUrl?: string;
}

/** Ambient inputs of non-1:1 rules. Tests inject a fixed clock and env (D5). */
export interface RuleContext {
    now: () => Date;
    env: () => RuleEnv;
}

/** Today's behaviour: the clock and `NEXT_PUBLIC_*` are read at call time, never at module load. */
export const defaultRuleContext: RuleContext = {
    now: () => new Date(),
    env: () => ({
        supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
        imageBaseUrl: process.env.NEXT_PUBLIC_IMAGE_BASE_URL,
    }),
};
