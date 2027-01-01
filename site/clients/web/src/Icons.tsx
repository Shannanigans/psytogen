import { THEME_COLOURS } from "./tokens.ts";

export function Icons() {
	return (
		<>
			<link rel="icon" href="/favicon.ico" sizes="32x32" />
			<link rel="icon" href="/icon.svg" type="image/svg+xml" />
			<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
			{(["night", "day"] as const).map((theme) => (
				<meta
					key={theme}
					name="theme-color"
					content={THEME_COLOURS[theme]}
					media={`(prefers-color-scheme: ${theme === "day" ? "light" : "dark"})`}
				/>
			))}
		</>
	);
}
