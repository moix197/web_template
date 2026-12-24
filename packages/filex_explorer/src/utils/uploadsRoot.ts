/** `UPLOADS_ROOT_PATH` for local-disk storage; throws when it is not configured. */
export function requireUploadsRoot(): string {
	const root = process.env.UPLOADS_ROOT_PATH;
	if (root === undefined) {
		throw new Error("UPLOADS_ROOT_PATH is not set");
	}
	return root;
}
