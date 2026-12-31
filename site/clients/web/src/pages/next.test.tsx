import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test } from "vitest";

const LISTS_THE_OTHERS = ["Docs", "Gives", "Reading", "Start", "Yours"];
const ENDS_OTHERWISE = ["Home", "Privacy", "Future", ...LISTS_THE_OTHERS];
const pages = import.meta.glob<{ default: ComponentType }>("./*Page.tsx", {
	eager: true,
});

for (const [file, { default: Component }] of Object.entries(pages)) {
	if (ENDS_OTHERWISE.some((name) => file === `./${name}Page.tsx`)) continue;
	test(`${file} ends with a link to another page`, () => {
		const Stub = createRoutesStub([{ path: "*", Component }]);
		const html = renderToString(<Stub />);
		const last = html.slice(html.lastIndexOf('aria-label="Next page"'));
		expect(html).toContain('aria-label="Next page"');
		expect(last).toMatch(/<a [^>]*href="\/[^"]*"/);
	});
}
