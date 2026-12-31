import { describe, expect, test } from "vitest";
import { cosine, decode, encode } from "./vector.js";

const values = Array.from({ length: 768 }, (_, i) => Math.sin(i) / 28);

describe("the vector's encoding", () => {
	test("768 values: 2,048 characters of base64, 1,536 bytes", () => {
		const text = encode(values);
		expect(text).toHaveLength(2048);
		expect(Buffer.from(text, "base64")).toHaveLength(1536);
	});

	test("read back within 2.5e-4 of each value", () => {
		const back = decode(encode(values));
		expect(back).toHaveLength(768);
		for (const [at, value] of values.entries()) {
			expect(Math.abs((back[at] ?? Number.NaN) - value)).toBeLessThan(2.5e-4);
		}
	});

	test("a small Buffer is a view into Node's pool: its own bytes are read, not the pool's", () => {
		const text = encode(values);
		const pooled = Buffer.from(text, "base64");
		expect(new Float16Array(pooled.buffer).length).not.toBe(768);
		expect(decode(text)).toHaveLength(768);
	});

	test("the cosine of a vector with itself is 1, of opposed vectors -1", () => {
		expect(cosine([1, 2], [1, 2])).toBeCloseTo(1);
		expect(cosine([1, 0], [-1, 0])).toBeCloseTo(-1);
	});
});
