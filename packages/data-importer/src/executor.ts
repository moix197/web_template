import { getByPath, setNestedValue } from "@moix197/helpers";
import type {
    ImportConfig,
    ImportContext,
    ImportRecord,
    ImportResult,
    ImportStep,
    RecordResult,
    StepResult,
} from "./types.js";

export async function executeImport(
    records: ImportRecord[],
    config: ImportConfig,
    ctx: ImportContext,
): Promise<ImportResult> {
    const results: RecordResult[] = [];

    for (let i = 0; i < records.length; i++) {
        const result = await executeRecord(records[i], i, config, ctx);
        results.push(result);
        if (!result.success && !ctx.continueOnError) break;
    }

    return {
        totalRecords: records.length,
        successCount: results.filter((r) => r.success).length,
        errorCount: results.filter((r) => !r.success).length,
        results,
    };
}

async function executeRecord(
    record: ImportRecord,
    index: number,
    config: ImportConfig,
    ctx: ImportContext,
): Promise<RecordResult> {
    const storedRefs: Record<string, string> = {};
    const stepResults: StepResult[] = [];
    const orphanedIds: string[] = [];
    let stepsCompleted = 0;

    for (const step of config.steps) {
        // Check condition
        if (step.condition) {
            const hasKey = !!storedRefs[step.condition.storedKey];
            if (step.condition.exists !== hasKey) continue;
        }

        if (ctx.dryRun) {
            stepResults.push({
                step: step.name,
                category: step.category,
                action: step.action,
                success: true,
            });
            continue;
        }

        const stepResult = await executeStep(step, record, storedRefs, ctx);
        stepResults.push(stepResult);

        if (!stepResult.success) {
            return {
                recordIndex: index,
                success: false,
                steps: stepResults,
                error: stepResult.error,
                stepsCompleted,
                orphanedIds,
            };
        }

        stepsCompleted++;

        if (step.storeAs && stepResult.createdId) {
            storedRefs[step.storeAs] = stepResult.createdId;
        }

        // Track IDs of newly created entities for orphan reporting
        if (stepResult.createdId && !stepResult.found) {
            orphanedIds.push(stepResult.createdId);
        }
    }

    return { recordIndex: index, success: true, steps: stepResults, stepsCompleted, orphanedIds: [] };
}

async function executeStep(
    step: ImportStep,
    record: ImportRecord,
    storedRefs: Record<string, string>,
    ctx: ImportContext,
): Promise<StepResult> {
    const base = {
        step: step.name,
        category: step.category,
        action: step.action,
    };

    // Resolve input data from record
    let data: any =
        step.dataPath === null
            ? {}
            : step.dataPath === "$"
              ? { ...record }
              : step.dataPath.startsWith("array:")
                ? (getByPath(record, step.dataPath.slice(6)) ?? [])
                : (getByPath(record, step.dataPath) ?? {});

    // Apply field mapping (non-array data only)
    if (step.fieldMapping?.length && !Array.isArray(data)) {
        const mapped: Record<string, any> = { ...data };
        for (const { from, to } of step.fieldMapping) {
            const val = getByPath(data, from);
            if (val !== undefined) {
                delete mapped[from];
                setNestedValue(mapped, to, val);
            }
        }
        data = mapped;
    }

    // Apply default values (non-array data only)
    if (step.defaultValues?.length && !Array.isArray(data)) {
        for (const { field, value, overwrite } of step.defaultValues) {
            const existing = getByPath(data, field);
            if (overwrite || existing === undefined || existing === null || existing === "") {
                setNestedValue(data, field, value);
            }
        }
    }

    // Apply injected values onto a copy of the data
    const applyInjects = (target: any): any => {
        for (const inject of step.injectValues ?? []) {
            const val =
                inject.fromStored !== undefined
                    ? storedRefs[inject.fromStored]
                    : inject.value;
            if (val !== undefined) setNestedValue(target, inject.field, val);
        }
        return target;
    };

    // Resolve $$storedKey references in findFilter
    const resolveFilter = (
        filter: Record<string, any>,
    ): Record<string, any> => {
        const resolved: Record<string, any> = {};
        for (const [k, v] of Object.entries(filter)) {
            if (typeof v === "string" && v.startsWith("$$")) {
                const key = v.slice(2);
                if (storedRefs[key] === undefined)
                    throw new Error(`Step "${step.name}": $$${key} not in storedRefs — check storeAs on earlier steps`);
                resolved[k] = storedRefs[key];
            } else {
                resolved[k] = v;
            }
        }
        return resolved;
    };

    try {
        if (step.action === "create") {
            const payload = applyInjects({ ...data });
            const res = await internalPost(ctx, "/api/create", {
                category: step.category,
                data: payload,
                activeTenant: { _id: ctx.tenantId },
            });
            return {
                ...base,
                success: !res.err,
                createdId: res.value?._id?.toString(),
                error: res.err ? res.message : undefined,
            };
        }

        if (step.action === "findOrCreate") {
            const matchValue = getByPath(data, step.matchField!);
            if (!matchValue)
                throw new Error(`Step "${step.name}": matchField "${step.matchField}" is missing from record data`);
            // Try to find existing record
            const filters = JSON.stringify({ [step.matchField!]: matchValue });
            const found = await internalGet(
                ctx,
                `/api/getData?category=${encodeURIComponent(step.category)}&activeTenantId=${encodeURIComponent(ctx.tenantId)}&filters=${encodeURIComponent(filters)}`,
            );
            const existing = found?.result?.value?.[0];
            if (existing) {
                return {
                    ...base,
                    success: true,
                    createdId: existing._id.toString(),
                    found: true,
                };
            }
            // Create new
            const payload = applyInjects({ ...data });
            const res = await internalPost(ctx, "/api/create", {
                category: step.category,
                data: payload,
                activeTenant: { _id: ctx.tenantId },
            });
            return {
                ...base,
                success: !res.err,
                createdId: res.value?._id?.toString(),
                found: false,
                error: res.err ? res.message : undefined,
            };
        }

        if (step.action === "findAndUpdate") {
            const filter = resolveFilter(step.findFilter!);
            const filters = JSON.stringify(filter);
            const found = await internalGet(
                ctx,
                `/api/getData?category=${encodeURIComponent(step.category)}&activeTenantId=${encodeURIComponent(ctx.tenantId)}&filters=${encodeURIComponent(filters)}`,
            );
            const existing = found?.result?.value?.[0];
            if (!existing) {
                return {
                    ...base,
                    success: false,
                    error: `No ${step.category} found with filter: ${JSON.stringify(filter)}`,
                };
            }
            const payload = applyInjects({ ...data });
            const res = await internalPost(ctx, "/api/update", {
                category: step.category,
                id: existing._id,
                data: payload,
                activeTenant: { _id: ctx.tenantId },
            });
            return {
                ...base,
                success: !res.err,
                createdId: existing._id.toString(),
                error: res.err ? res.message : undefined,
            };
        }

        if (step.action === "createMany") {
            const items: any[] = Array.isArray(data) ? data : [];
            let failedCount = 0;
            for (const item of items) {
                const payload = applyInjects({ ...item });
                const res = await internalPost(ctx, "/api/create", {
                    category: step.category,
                    data: payload,
                    activeTenant: { _id: ctx.tenantId },
                });
                if (res.err) failedCount++;
            }
            return {
                ...base,
                success: failedCount === 0,
                itemCount: items.length,
                error:
                    failedCount > 0
                        ? `${failedCount} of ${items.length} items failed to create`
                        : undefined,
            };
        }

        return { ...base, success: false, error: `Unknown action: ${step.action}` };
    } catch (e: any) {
        return { ...base, success: false, error: e.message };
    }
}

async function internalPost(
    ctx: ImportContext,
    path: string,
    body: any,
): Promise<any> {
    const res = await fetch(`${ctx.baseUrl}${path}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...ctx.authHeaders,
        },
        body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${path}`);
    return res.json();
}

async function internalGet(
    ctx: ImportContext,
    path: string,
): Promise<any> {
    const res = await fetch(`${ctx.baseUrl}${path}`, {
        headers: ctx.authHeaders,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${path}`);
    return res.json();
}
