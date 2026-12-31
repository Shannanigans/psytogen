import { useEffect, useRef } from "react";

/** The highlight that slides, inside its parent, to the item hovered or focused. */
export function Glide({ over }: { over: string }) {
	const mark = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		const glide = mark.current;
		const host = glide?.parentElement;
		if (!glide || !host) return;
		const to = (event: Event) => {
			const item =
				event.target instanceof Element ? event.target.closest(over) : null;
			if (item === null || item === host || !host.contains(item)) return;
			const from = host.getBoundingClientRect();
			const at = item.getBoundingClientRect();
			glide.classList.toggle("new", !glide.classList.contains("on"));
			glide.style.width = `${at.width}px`;
			glide.style.height = `${at.height}px`;
			glide.style.transform = `translate(${at.left - from.left + host.scrollLeft}px,${at.top - from.top + host.scrollTop}px)`;
			glide.getBoundingClientRect();
			glide.classList.add("on");
		};
		const off = () => glide.classList.remove("on");
		const heard = [
			["pointerover", to],
			["focusin", to],
			["pointerleave", off],
			["focusout", off],
		] as const;
		for (const [name, hear] of heard) host.addEventListener(name, hear);
		return () => {
			for (const [name, hear] of heard) host.removeEventListener(name, hear);
		};
	}, [over]);
	return <span className="glide" aria-hidden="true" ref={mark} />;
}
