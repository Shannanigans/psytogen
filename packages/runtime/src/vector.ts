export function encode(values: readonly number[]): string {
	const view = new DataView(new ArrayBuffer(values.length * 2));
	values.forEach((value, at) => {
		view.setFloat16(at * 2, value, true);
	});
	return Buffer.from(view.buffer).toString("base64");
}

export function decode(text: string): number[] {
	const bytes = Buffer.from(text, "base64");
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
	const values: number[] = [];
	for (let at = 0; at < bytes.length; at += 2) {
		values.push(view.getFloat16(at, true));
	}
	return values;
}

export function cosine(a: readonly number[], b: readonly number[]): number {
	let dot = 0;
	let left = 0;
	let right = 0;
	a.forEach((value, at) => {
		const other = b[at] ?? 0;
		dot += value * other;
		left += value * value;
		right += other * other;
	});
	return left === 0 || right === 0 ? 0 : dot / Math.sqrt(left * right);
}
