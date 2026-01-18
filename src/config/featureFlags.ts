function parseBooleanEnv(value: unknown): boolean | undefined {
	if (value === undefined || value === null) return undefined;
	const normalized = String(value).trim().toLowerCase();
	if (normalized === "true") return true;
	if (normalized === "false") return false;
	return undefined;
}

// Default behavior:
// - Dev: admin enabled unless explicitly set to false
// - Prod: admin disabled unless explicitly set to true
const explicit = parseBooleanEnv(import.meta.env.VITE_ENABLE_ADMIN);
export const ENABLE_ADMIN: boolean = explicit ?? Boolean(import.meta.env.DEV);
