import type { AutoSaveResult, DataRecord } from "@moix197/helpers";

export type UpdateCbOptions = {
    /** Form values (or the whole updated record) to write. */
    data: DataRecord;
    category: string;
    /** Item id (server JSON: usually a string, read from the edited record). */
    itemId: unknown;
    arrayContext?: {
        arrayName: string;
        index: number;
        /** The entry as the form was opened with it: it may have moved since. */
        row?: unknown;
        /** How many entries there were then. */
        count?: number;
    };
    /**
     * Adds, removes or moves rows of an embedded array: gets the rows saved last and
     * returns the new ones, or `null` when the change no longer fits them. `data` is
     * the same change made to the rows on the screen.
     */
    changeRows?: {
        arrayName: string;
        change: (rows: unknown[]) => unknown[] | null;
    };
    /** The parent record, with `arrayContext` and `changeRows`. */
    parentValues?: unknown;
    activeIndex?: number;
    /** The row the open form shows, with `activeIndex`. */
    activeRow?: unknown;
    activeCount?: number;
};

/**
 * Writes an update; resolves with the API response (server JSON, read as
 * `AutoSaveResponse` by the forms' auto-save), or nothing.
 */
export type UpdateCbFn = (options: UpdateCbOptions) => Promise<AutoSaveResult>;
