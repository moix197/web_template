import type { DataRecord } from "@moix197/helpers";

export type UpdateCbOptions = {
    /** Form values (or the whole updated record) to write. */
    data: DataRecord;
    category: string;
    /** Item id (server JSON: usually a string, read from the edited record). */
    itemId: unknown;
    arrayContext?: {
        arrayName: string;
        index: number;
    };
    /** The parent record when `data` is one entry of its embedded array. */
    parentValues?: unknown;
    activeIndex?: number;
};

/** Writes an update; resolves with the API response (or the caller's result). */
export type UpdateCbFn = (options: UpdateCbOptions) => Promise<unknown>;
