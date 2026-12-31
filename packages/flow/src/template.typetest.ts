import { Schema } from "effect";
import { template } from "./template.js";

const welcome = template({
	name: "welcome",
	slots: Schema.Struct({ name: Schema.String }),
	text: "Hello {{name}}.\n",
});

export const text = welcome.render({ name: "Ada" });
// @ts-expect-error a slot takes text, not an object
export const object = welcome.render({ name: { first: "Ada" } });
// @ts-expect-error a slot takes text, not an array
export const array = welcome.render({ name: ["Ada"] });
// @ts-expect-error a slot takes text, not undefined
export const missing = welcome.render({ name: undefined });
// @ts-expect-error a slot takes text, not null
export const none = welcome.render({ name: null });

const slotted = <F extends Schema.Struct.Fields>(fields: F) => ({
	name: "slotted",
	slots: Schema.Struct(fields),
	text: "",
});

// @ts-expect-error a slot is typed as text, not an object
export const obj = template(slotted({ s: Schema.Struct({}) }));
// @ts-expect-error a slot is typed as text, not an array
export const arr = template(slotted({ s: Schema.Array(Schema.String) }));
// @ts-expect-error a slot is typed as text, not unknown
export const unk = template(slotted({ s: Schema.Unknown }));
// @ts-expect-error a slot is typed as text, not a number
export const num = template(slotted({ s: Schema.Number }));
// @ts-expect-error a slot is typed as text, never null
export const nul = template(slotted({ s: Schema.NullOr(Schema.String) }));
// @ts-expect-error a slot is typed as text, never undefined
export const und = template(slotted({ s: Schema.UndefinedOr(Schema.String) }));

const optional = template(slotted({ s: Schema.optionalKey(Schema.String) }));
// @ts-expect-error every slot is given, one typed optional too
export const omitted = optional.render({});
