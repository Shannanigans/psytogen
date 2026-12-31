const at = Date.parse(process.env.FIXED_CLOCK ?? "");

if (!Number.isNaN(at))
	globalThis.Date = class extends Date {
		constructor(...given) {
			if (given.length === 0) super(at);
			else super(...given);
		}
		static now() {
			return at;
		}
	};
