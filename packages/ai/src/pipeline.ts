import type { LlmClient } from "./client";
import { classify } from "./classify";
import { generateResponse } from "./generate";
import { validateResponse } from "./validate";
import type {
    ClassifyInput,
    GenerateInput,
    ClassificationResult,
    GenerationResult,
    PolicyViolation,
    ValidationConfig,
} from "./types";

export interface PipelineInput {
    classify: ClassifyInput;
    generate: Omit<GenerateInput, "content">;
    validate: ValidationConfig;
    classificationModel: string;
    generationModel: string;
}

export interface PipelineResult {
    classification: ClassificationResult;
    generation: GenerationResult | null;
    violations: PolicyViolation[];
}

export async function runPipeline(
    input: PipelineInput,
    client: LlmClient,
    options?: { skipIntents?: string[] },
): Promise<PipelineResult> {
    const classification = await classify(input.classify, client, input.classificationModel);

    if (options?.skipIntents?.includes(classification.intent)) {
        return { classification, generation: null, violations: [] };
    }

    const generateInput: GenerateInput = {
        ...input.generate,
        content: input.classify.text,
    };

    const generation = await generateResponse(generateInput, client, input.generationModel);

    const violations = validateResponse(generation, input.validate);

    return { classification, generation, violations };
}
