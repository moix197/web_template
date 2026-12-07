import { ObjectId } from "mongodb";

/** In place: every 24-hex string value (nested objects too, arrays skipped) becomes an ObjectId. */
function transformObjectIds(obj: Record<string, unknown>): void {
	const objectIdRegex = /^[0-9a-fA-F]{24}$/;

	for (const key in obj) {
		const value = obj[key];
		if (typeof value === "string" && objectIdRegex.test(value)) {
			obj[key] = new ObjectId(value);
		} else if (isNestedObject(value)) {
			transformObjectIds(value);
		}
	}
}

function isNestedObject(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** `value?.[key]` for a value of unknown type (objects and functions; mongoose models are functions). */
function readProperty(value: unknown, key: string): unknown {
	if ((typeof value !== "object" && typeof value !== "function") || value === null) return undefined;
	return key in value ? Reflect.get(value, key) : undefined;
}

export { transformObjectIds, readProperty };
