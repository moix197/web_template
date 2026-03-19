import type { AiEmailConfig } from "./types";

let _config: AiEmailConfig | null = null;

export function setAiEmailConfig(config: AiEmailConfig): void {
    _config = config;
}

export function getAiEmailConfig(): AiEmailConfig {
    if (!_config) {
        throw new Error(
            "AI Email config not initialized. Ensure setupAiEmail() has been called in instrumentation.ts.",
        );
    }
    return _config;
}
