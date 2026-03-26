import type { AiConfig } from "./types";

let _config: AiConfig | null = null;

export function setAiConfig(config: AiConfig): void {
    _config = config;
}

export function getAiConfig(): AiConfig {
    if (!_config) {
        throw new Error(
            "AI config not initialized. Ensure setAiConfig() has been called at startup.",
        );
    }
    return _config;
}
