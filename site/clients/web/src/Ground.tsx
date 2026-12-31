/** Fixed behind every page: a lighter centre and its grain, both fading out towards the edges. The grain is drawn once and jumps ten times a second. */
export function Ground() {
	return (
		<div className="ground">
			<svg aria-hidden="true">
				<filter id="grain" x="0" y="0" width="100%" height="100%">
					<feTurbulence
						type="fractalNoise"
						baseFrequency="0.8"
						numOctaves="2"
						seed="7"
					/>
					<feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  4 0 0 0 -1.6" />
					<feComposite in="SourceGraphic" operator="in" />
				</filter>
				<rect width="100%" height="100%" filter="url(#grain)" />
			</svg>
		</div>
	);
}
