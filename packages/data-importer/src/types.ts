/**
 * How to find data in the input JSON for this step.
 * - string path  → record.project, record.wedding, etc.
 * - null         → no input data (step uses only injected values)
 * - "$"          → use the whole record as data
 * - "array:path" → record.tasks (creates one item per array element)
 */
export type DataSource = string | null | "$" | `array:${string}`;

/** Maps a source field name (e.g. a CSV column) to a model field name. */
export interface FieldMapping {
    from: string;  // key in the input data
    to: string;    // target field path (dot notation supported)
}

/** Injects a default value for a field, with an optional overwrite flag. */
export interface DefaultValue {
    field: string;       // target field path (dot notation supported)
    value: any;          // the default value
    overwrite?: boolean; // if true, set even when the field already exists in the input (default: false)
}

/**
 * What to inject into the step's data from previously stored results.
 * Use `fromStored` to reference a stored _id, or `value` for a static literal.
 */
export interface InjectedValue {
    field: string;       // Target field path in the data (supports dot notation)
    fromStored?: string; // Key in storedRefs (e.g. "projectId")
    value?: any;         // Static literal value (e.g. "projects" for a scope field)
}

/**
 * Action types:
 * - create        → always POST /api/create
 * - findOrCreate  → GET to check existence by matchField, POST if not found
 * - findAndUpdate → find existing record by filter, then POST /api/update
 * - createMany    → POST /api/create for each item in an array (dataPath must be "array:path")
 */
export type StepAction = "create" | "findOrCreate" | "findAndUpdate" | "createMany";

export interface ImportStep {
    name: string;                        // Human-readable label (e.g. "contact", "project")
    category: string;                    // API category (e.g. "contacts", "projects", "tasks")
    action: StepAction;
    dataPath: DataSource;                // Where in the ImportRecord to find input data

    // For findOrCreate: field to match against existing DB records (e.g. "email", "title")
    matchField?: string;

    // For findAndUpdate: filter to find the existing record.
    // Supports $$storedKey to reference previously stored values (e.g. { scopeId: "$$projectId" })
    findFilter?: Record<string, any>;

    // Values to inject into the data before calling the API route
    injectValues?: InjectedValue[];

    // Store the created/found item's _id under this key for later steps
    storeAs?: string;

    // Skip this step if condition not met
    condition?: {
        storedKey: string; // Key in storedRefs
        exists: boolean;   // true = run only if key was stored; false = run only if missing
    };

    fieldMapping?: FieldMapping[];   // rename input fields before processing
    defaultValues?: DefaultValue[];  // set defaults after field mapping
}

export interface ImportConfig {
    industry?: string; // used for industry-based auto-selection
    key?: string;      // used for explicit configKey selection
    steps: ImportStep[];
}

// The JSON structure the user provides per record
export type ImportRecord = Record<string, any>;

// Result per step
export interface StepResult {
    step: string;
    category: string;
    action: StepAction;
    success: boolean;
    createdId?: string;
    found?: boolean;    // true if findOrCreate found an existing record
    itemCount?: number; // for createMany
    error?: string;
}

// Result per import record
export interface RecordResult {
    recordIndex: number;
    success: boolean;
    steps: StepResult[];
    error?: string;          // early exit error if success = false
    stepsCompleted: number;  // how many steps ran before failure (0 on success = all ran)
    orphanedIds: string[];   // IDs of entities created before the failing step
}

// Full import response
export interface ImportResult {
    totalRecords: number;
    successCount: number;
    errorCount: number;
    results: RecordResult[];
}

// Auth context passed to executeImport (from the API route)
export interface ImportContext {
    baseUrl: string;                      // e.g. process.env.NEXTAUTH_URL
    authHeaders: Record<string, string>;  // forwarded Authorization + cookie headers
    tenantId: string;
    continueOnError: boolean;
    dryRun?: boolean;
}
