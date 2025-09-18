import crypto from "crypto";

function slugify(input: string): string {
    return input
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s-]/g, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-");
}

function getByPath(source: any, path: string) {
    if (!source || typeof path !== "string") return undefined;
    return path
        .split(".")
        .reduce(
            (acc: any, key: string) => (acc == null ? acc : acc[key]),
            source
        );
}

function checkIfMongooseObjAndReturnIt(values: any) {
    // heuristic: Mongoose docs have .toObject()
    return values && typeof values.toObject === "function"
        ? values // keep the document as-is
        : { ...values }; // safe to clone plain objects
}

function generateInviteToken(): { token: string; tokenHash: string } {
    const token = crypto.randomBytes(32).toString("hex"); // 64 chars
    const tokenHash = hashToken(token);
    return { token, tokenHash };
}
function hashToken(token: string) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

function timingSafeEqual(a: string, b: string) {
    const A = Buffer.from(a);
    const B = Buffer.from(b);
    return A.length === B.length && crypto.timingSafeEqual(A, B);
}

function isObject(objValue: any) {
    return (
        objValue &&
        typeof objValue === "object" &&
        objValue.constructor === Object
    );
}

export {
    slugify,
    getByPath,
    checkIfMongooseObjAndReturnIt,
    generateInviteToken,
    hashToken,
    timingSafeEqual,
    isObject,
};
