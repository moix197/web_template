// Fails when a main page downloads more first-load JavaScript than its budget.
// Run after `npm run build`: npm run check:bundle
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";

const NEXT_DIR = path.join(import.meta.dirname, "../apps/base-app/.next");

// Gzipped KB, about 8% above the size when last set. Raise one only on purpose.
const BUDGETS_KB = {
    "/(product)/page": 230,
    "/login/page": 270,
    "/dashboard/page": 350,
    "/dashboard/[tenantSlug]/page": 385,
    "/dashboard/[tenantSlug]/[category]/page": 430,
    "/dashboard/[tenantSlug]/[category]/[itemId]/[[...tab]]/page": 590,
    "/dashboard/[tenantSlug]/[category]/new/page": 545,
    "/books/[itemId]/page": 350,
};

const gzippedSizes = new Map();

function gzippedSize(file) {
    if (!gzippedSizes.has(file)) {
        gzippedSizes.set(file, zlib.gzipSync(fs.readFileSync(path.join(NEXT_DIR, file))).length);
    }
    return gzippedSizes.get(file);
}

function readRootFiles() {
    const manifest = fs.readFileSync(path.join(NEXT_DIR, "build-manifest.json"), "utf8");
    return JSON.parse(manifest).rootMainFiles;
}

/** Client files Next loads with the page, from the manifest it writes per route. */
function readPageFiles(route) {
    const file = path.join(NEXT_DIR, "server/app", `${route}_client-reference-manifest.js`);
    const sandbox = { globalThis: {} };
    vm.runInNewContext(fs.readFileSync(file, "utf8"), sandbox);
    const [manifest] = Object.values(sandbox.globalThis.__RSC_MANIFEST);
    const files = Object.values(manifest.entryJSFiles).flat();
    if (files.length === 0) throw new Error(`No client files listed for ${route}`);
    return files;
}

const rootFiles = readRootFiles();
const rows = Object.entries(BUDGETS_KB).map(([route, budget]) => {
    const files = new Set([...rootFiles, ...readPageFiles(route)]);
    const bytes = [...files].reduce((total, file) => total + gzippedSize(file), 0);
    const size = Math.round(bytes / 1024);
    return { route, size, budget, ok: size <= budget };
});

console.table(rows);

const over = rows.filter((row) => !row.ok);
if (over.length > 0) {
    console.error(`Over the first-load JavaScript budget: ${over.map((row) => row.route).join(", ")}`);
    process.exit(1);
}
