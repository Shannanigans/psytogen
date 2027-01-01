import { urls } from "@site/backend/paths/web";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { DOC_PAGES, FLOW_PAGES, LIVE_PAGES } from "../docs/pages.ts";
import { anchorOf, GROUPS } from "../explorer/groups.ts";
import { LIST } from "../list/answer.ts";
import { OTHER_PAGES, SECTIONS } from "../sections.ts";
import { CHOICES, choose, chooseNext } from "../Theme.tsx";
import { WALK } from "../walk/steps.ts";
import { type Find, pressOf, type Row, useHeldKeys } from "./bound.ts";
import { Palette } from "./Palette.tsx";

const JUMPS = [...SECTIONS, ...OTHER_PAGES];

const JUMP_WAITS = 2500;

type Open = "palette" | "find" | "keys";

function typing(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable ||
			/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
	);
}

export function goToRows(go: (to: string) => void): readonly Row[] {
	const row =
		(group: string, kind: string) =>
		({ name, to, press }: { name: string; to: string; press?: string }) => ({
			group,
			kind,
			label: name,
			hint: press === undefined ? "" : `g ${press}`,
			run: () => go(to),
		});
	return [
		...SECTIONS.map(row("Documentation", "section")),
		...OTHER_PAGES.map(row("Pages", "page")),
		...[
			{ name: "Walk through one request", to: `${urls.home()}#${WALK}` },
			{ name: "Join the mailing list", to: `${urls.home()}#${LIST}` },
		].map(row("Pages", "section")),
		...[...DOC_PAGES, ...FLOW_PAGES, ...LIVE_PAGES]
			.map(({ title, path }) => ({ name: title, to: path }))
			.map(row("Features", "page")),
		...CHOICES.map(({ name, value }) => ({
			group: "Theme",
			kind: "theme",
			label: name,
			hint: "",
			run: () => choose(value),
		})),
		...GROUPS.flatMap(({ commands }) => commands)
			.map((name) => ({ name, to: `${urls.docroot()}#${anchorOf(name)}` }))
			.map(row("Commands", "command")),
	];
}

function KeyList({ close }: { close: () => void }) {
	const dialog = useRef<HTMLDialogElement>(null);
	const { keys, find } = useHeldKeys();
	useEffect(() => dialog.current?.showModal(), []);
	const line = (press: readonly string[], help: string) => (
		<div key={press.join(" ")}>
			<dt>
				{press.map((each) => (
					<kbd key={each}>{each}</kbd>
				))}
			</dt>
			<dd>{help}</dd>
		</div>
	);
	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: a click outside closes it, as esc does
		<dialog
			className="palette key-list"
			aria-label="Keys"
			ref={dialog}
			onClose={close}
			onClick={(event) => {
				if (event.target === dialog.current) dialog.current.close();
			}}
		>
			<div className="columns">
				<dl>
					{keys.map(({ press, help }) => line([press], help))}
					{find !== undefined && line(["/"], find.placeholder.toLowerCase())}
					{line(["n"], "theme: day, night, system")}
					{line(["⌘", "K"], "go to anything")}
					{line(["?"], "this list")}
					{line(["esc"], "close")}
				</dl>
				<dl>{JUMPS.map(({ press, name }) => line(["g", press], name))}</dl>
			</div>
		</dialog>
	);
}

export function Keys() {
	const navigate = useNavigate();
	const { keys, find } = useHeldKeys();
	const [open, setOpen] = useState<Open>();
	const [jumping, setJumping] = useState(false);
	const all = useMemo(
		(): Find => ({
			placeholder: "Go to a page, a section or a command",
			rows: goToRows((to) => navigate(to)),
		}),
		[navigate],
	);

	useEffect(() => {
		if (!jumping) return;
		const timer = setTimeout(() => setJumping(false), JUMP_WAITS);
		return () => clearTimeout(timer);
	}, [jumping]);

	useEffect(() => {
		const pressed = (event: KeyboardEvent) => {
			const press = pressOf(event);
			if (press === undefined || event.defaultPrevented || event.repeat) return;
			if (press === "mod+k") {
				event.preventDefault();
				setOpen(open === "palette" ? undefined : "palette");
				return;
			}
			if (open !== undefined || typing(event.target)) return;
			if (jumping) {
				setJumping(false);
				const jump = JUMPS.find((each) => each.press === press);
				if (jump === undefined) return;
				event.preventDefault();
				navigate(jump.to);
				return;
			}
			const run =
				keys.find((each) => each.press === press)?.run ??
				{
					g: () => setJumping(true),
					n: chooseNext,
					"?": () => setOpen("keys"),
					":": () => setOpen("palette"),
					...(find === undefined ? {} : { "/": () => setOpen("find") }),
				}[press];
			if (run === undefined) return;
			event.preventDefault();
			run();
		};
		addEventListener("keydown", pressed);
		return () => removeEventListener("keydown", pressed);
	}, [keys, find, open, jumping, navigate]);

	const close = () => setOpen(undefined);
	return (
		<>
			<div className="key-bar">
				<div className="keys">
					{jumping ? (
						JUMPS.map(({ press, name }) => (
							<span key={press}>
								<kbd>{press}</kbd> {name}
							</span>
						))
					) : (
						<>
							{keys.map(({ press, help }) => (
								<span key={press}>
									<kbd>{press}</kbd> {help}
								</span>
							))}
							{find !== undefined && (
								<span>
									<kbd>/</kbd> find
								</span>
							)}
							<span>
								<kbd>g</kbd> go to
							</span>
							<span>
								<kbd>n</kbd> theme
							</span>
						</>
					)}
				</div>
				<button type="button" onClick={() => setOpen("keys")}>
					<kbd>?</kbd> keys
				</button>
				<button type="button" onClick={() => setOpen("palette")}>
					<kbd>⌘K</kbd> palette
				</button>
			</div>
			{open === "keys" && <KeyList close={close} />}
			{open === "palette" && <Palette key="all" find={all} close={close} />}
			{open === "find" && find !== undefined && (
				<Palette key="find" find={find} close={close} />
			)}
		</>
	);
}
