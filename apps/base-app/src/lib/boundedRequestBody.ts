// Capped request-body readers live in @moix197/next-server (bodyParse uses them too).
export * from "@moix197/next-server/src/api/boundedRequestBody";

/**
 * Body cap for the generic item write routes (create / update / bulkCreate /
 * bulkUpdate).
 * A book item is saved whole (`pages[].content` HTML), which can pass the
 * 1 MiB default; 8 MiB stays well under Mongo's 16 MB document limit.
 */
export const ITEM_WRITE_JSON_MAX_BYTES = 8 * 1024 * 1024;
