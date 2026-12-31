/** Heavy strokes, every diagonal at 60 degrees. */
const LETTERS = [
	{
		at: 0,
		path: "M0 0H80L96 28V36L80 64H26V100H0ZM26 22V42H66L70 35V29L66 22Z",
	},
	{
		at: 123,
		path: "M14 0H96L83.3 22H30L26 29L31.8 39H82L96 63V76L82 100H0L12.7 78H66L70 71L64.2 61H14L0 37V24Z",
	},
	{ at: 246, path: "M0 0H28L48 34.7L68 0H96L61 60.6V100H35V60.6Z" },
	{ at: 369, path: "M0 0H96L83.3 22H61V100H35V22H12.7Z" },
	{
		at: 492,
		path: "M14 0H82L96 24V76L82 100H14L0 76V24ZM30 22L26 29V71L30 78H66L70 71V29L66 22Z",
	},
	{
		at: 615,
		path: "M14 0H96L83.3 22H30L26 29V71L30 78H70V60H46L57 41H96V86L88 100H14L0 76V24Z",
	},
	{ at: 738, path: "M0 0H96L83.3 22H26V39H78L65.3 61H26V78H83.3L96 100H0Z" },
	{ at: 861, path: "M0 0H28L70 73V0H96V100H68L26 27V100H0Z" },
] as const;

export function Wordmark() {
	return (
		<svg className="wm" viewBox="0 0 957 100" aria-hidden="true">
			{LETTERS.map(({ at, path }, i) => (
				<g key={at} transform={`translate(${at} 0)`}>
					<path
						fillRule="evenodd"
						d={path}
						style={{ animationDelay: `${0.15 + i * 0.06}s` }}
					/>
				</g>
			))}
		</svg>
	);
}
