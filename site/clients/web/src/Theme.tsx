import { useEffect, useState } from "react";

export const CHOICES = [
	{ value: "system", name: "System" },
	{ value: "night", name: "Night" },
	{ value: "daylight", name: "Daylight" },
] as const;

export type Choice = (typeof CHOICES)[number]["value"];

export const KEY = "theme";

/** The same text on every page: the server's policy names its digest. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(KEY)});if(t==="night"||t==="daylight")document.documentElement.dataset.theme=t}catch(e){}`;

function named(): Choice {
	const theme = document.documentElement.dataset.theme;
	return theme === "night" || theme === "daylight" ? theme : "system";
}

function choose(choice: Choice): void {
	const root = document.documentElement;
	if (choice === "system") delete root.dataset.theme;
	else root.dataset.theme = choice;
	try {
		if (choice === "system") localStorage.removeItem(KEY);
		else localStorage.setItem(KEY, choice);
	} catch {
		// Storage refused: the choice holds until the page is left.
	}
}

/** Which theme is in force is unknown until the page runs, so the server renders no button pressed. */
export function ThemeChoice() {
	const [chosen, setChosen] = useState<Choice | null>(null);
	useEffect(() => setChosen(named()), []);
	return (
		<fieldset className="theme" aria-label="Theme">
			{CHOICES.map(({ value, name }) => (
				<button
					key={value}
					type="button"
					value={value}
					// Drawn in capitals, which a screen reader would spell out.
					aria-label={name}
					aria-pressed={chosen === null ? undefined : chosen === value}
					onClick={() => {
						choose(value);
						setChosen(value);
					}}
				>
					{name}
				</button>
			))}
		</fieldset>
	);
}
