/**
 * `style-src-attr` admits a `style` attribute (React's `style={…}`): it can
 * restyle an element but never run code.
 */
export function contentSecurityPolicy(
	allowed: { nonce?: string; hashes?: readonly string[] } = {},
): string {
	const inline = [
		...(allowed.nonce === undefined ? [] : [`'nonce-${allowed.nonce}'`]),
		...(allowed.hashes ?? []).map((hash) => `'${hash}'`),
	];
	return [
		"default-src 'self'",
		["script-src 'self'", ...inline].join(" "),
		["style-src 'self'", ...inline].join(" "),
		"style-src-attr 'unsafe-inline'",
		"object-src 'none'",
		"base-uri 'none'",
		"form-action 'self'",
		"frame-ancestors 'none'",
	].join("; ");
}
