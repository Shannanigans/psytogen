import { Schema } from "effect";
import { expect, test } from "vitest";
import { HoleUnfilled, template } from "./template.js";

const welcome = template({
	name: "welcome",
	slots: Schema.Struct({ name: Schema.String, order: Schema.String }),
	text: "Hello {{name}}, order {{order}}; {{name}} again. {{ name }}\n",
});

test("render fills every hole from its slot and evaluates nothing in the text", () => {
	expect(welcome.render({ name: "Ada", order: "7" })).toBe(
		"Hello Ada, order 7; Ada again. {{ name }}\n",
	);
	expect(welcome.render({ name: "{{order}}", order: "7" })).toBe(
		"Hello {{order}}, order 7; {{order}} again. {{ name }}\n",
	);
});

test("a hole with no value, values none at all, or one naming a member every object has, throws one line naming it", () => {
	expect(() => welcome.render({ name: "Ada" } as never)).toThrow(
		/^the template welcome has no value for \{\{order\}\}; next: give its slot order a value$/,
	);
	expect(() => welcome.render(null as never)).toThrow(
		/^the template welcome has no value for \{\{name\}\}; /,
	);
	const odd = template({
		name: "odd",
		slots: Schema.Struct({}),
		text: "{{constructor}}",
	});
	expect(() => odd.render({})).toThrow(
		"the template odd has no value for {{constructor}}",
	);
});

test("a value that is not a string, given through a cast, throws one line naming the slot and echoing nothing", () => {
	for (const order of [{ code: "Q9" }, ["Q9"], 9, true]) {
		let refused: unknown;
		try {
			welcome.render({ name: "Ada", order } as never);
		} catch (error) {
			refused = error;
		}
		expect(refused).toBeInstanceOf(HoleUnfilled);
		expect(refused).toMatchObject({
			template: "welcome",
			slot: "order",
			reason: "not text",
			message:
				"the template welcome has a value for {{order}} that is not text; next: give its slot order a string",
		});
	}
});
