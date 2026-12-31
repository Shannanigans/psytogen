# The design language

Low Observable is the name of the one look Psytogen's pages and painted
commands share: matte surfaces, thin lines, and colour kept for what needs
looking at. This design language lives once in `@psytogen/mapper`'s `tokens.ts`
(the colour table in both themes, the ten signals' marks, the type, the one
angle `ANGLE = 60` and every length derived from it, the motion value), held
there by `tokens.test.ts`: `tokensCss()` writes the night tokens in `:root` and
the daylight ones under `prefers-color-scheme: light`, and the command line's
`ansi.ts`, `painterFor` given the terminal, turns `@psytogen/mapper`'s `Tone`
(`paint.ts`) into escape codes, the identity `PLAIN` off a TTY (red
`38;2;230;77;77` under `COLORTERM` `truecolor` or `24bit`, else `31`; blue by
`COLORFGBG`'s background with truecolour, else `34`; bold and dim; `NO_COLOR`,
set to anything, leaving bold and dim alone; never a background code; each run
closed by `0m`).

On a TTY, `check`, `map --format text` and `diff --format text` paint their
lines through it (`Io.stdout.isTTY`;
`run.ts`'s `terminalFor` names the terminal and `mapping.ts`'s `paintingOf`
chooses the painter once a run, and `renderCheck`, the mapper's `renderText`,
`renderDiffText` and `siteMapText` name each line's tone where they build it;
the check's and the map's marks ● ▲ ○ (`TTY_MARKS`) for ✓ ✗ · (`PLAIN_MARKS`), a
deviation bold red and first, a count not 0 bold, + blue, - red, ~ bold, labels
dim;
`check` and `map` read `NO_COLOR`, `COLORTERM` and `COLORFGBG` by name);
off a TTY, under `--out` and for `json` and `html`, nothing is painted, and
every `psytogen:` line on stderr is never painted.

What reaches a terminal is cleaned; what reaches a pipe or a file is the data:
`ansi.ts`'s `clean`, beside the painter, draws
each control character (U+0000–U+0008, U+000A–U+001F, U+007F, U+0080–U+009F),
each bidirectional control (Unicode's `Bidi_Control`: U+061C, U+200E, U+200F,
U+202A–U+202E, U+2066–U+2069) and each zero-width character (U+200B, U+200C,
U+200D, U+2060, U+FEFF) U+FFFD, a tab two spaces in a file's line and U+FFFD
elsewhere, so a text is never drawn in an order other than the one it holds
and no character of it is hidden;
an emoji sequence joined by U+200D, the zero-width joiner, is drawn as its parts
with U+FFFD between them, each measured as it is drawn (a terminal's own joining
of a sequence into one glyph is not measured);
on a TTY `check` and `map --format text` hand their renderers the manifest and
the check output with every string (an object's keys too) cleaned,
an unread text cut to its first line first, and `diff --format text` cleans each
line's text after `diffLines` built it (a sighting difference's key is joined by
U+0000, which `diffLines` splits on), before the painter, so no character of the
project reaches the terminal as a control, a line feed inside a value among
them, and the painter's own codes are untouched;
`Io.stderr` carries `isTTY`, and `run` wraps it once: on a terminal every line
written to stderr (each `psytogen:` line) is cleaned,
never painted;
on a terminal with no `--out`, the text `new` and every `add` print (a path, the
next steps' `cd`), `versions`' text, and `eval`'s, its Vitest child's output and
its verdict lines, is cleaned line by line (`terminalText`), and the JSON of
`check`, `map`, `diff`, `versions`, `trace` and `history` has each character
`clean` replaces that `JSON.stringify` leaves as it is (U+007F, the C1 controls,
the bidirectional controls and the zero-width characters, each inside a string)
written as its `\u` escape (`terminalJson`), so it parses to the same value;
off a TTY, under `--out` and for `html`, every byte is the data's.

## The observatory's page

The page `psytogen view` serves (`@psytogen/observatory`) draws with its own
CSS, `src/app/frame.css`, in which every colour, length, font and duration is a
theme's custom property, a length `calc(<n> * var(--unit))`, as are the
strengths a connector keeps where it passes under a card, `--line-under` and,
for a selected card's, `--line-under-selected`, each a fraction of its own (0.4
and 0.6 in each shipped theme), and over any text, `--line-over-text` and
`--line-over-text-selected` (0.2 and 0.3 in A and B dark, 0.28 and 0.35
light), the selected strength of each pair also the most that lines meeting
there reach; the properties a
theme may set are one list, `THEME_PROPERTIES`, in the package's model entry
beside the key table, `KEYS`. A theme is one CSS file setting those properties
and nothing else. Psytogen ships two, each a dark file and a light file under
`packages/observatory/themes/`: A, Low Observable raised (matte plates, thin
grey lines, monospace titles), the default, and B, glass. Themes are found in
three places (`THEME_PLACES`, beside the list, which the server and the page
both read), the nearest first: the project's `.psytogen/themes/`, committed
(the ignore holds `.psytogen/evals/` alone), the user's
`~/.config/psytogen/themes/`, and Psytogen's; a name in two is the nearer's.
`<name>-dark.css` and `<name>-light.css` make the theme `<name>`; one of the two
alone uses A's file for the other, `<name>.css` alone is drawn dark and light,
and a property a file leaves unset is A's, whose file for the scheme is
always drawn under it. Each text colour of a shipped theme reaches 4.5:1 on
each surface it is drawn on; the values theme A shares with `tokens.ts` (the
ground, panes, raised, seams, hatch, text, bright, on-bright, red, both font
stacks, the settle and the chamfer) are equal, and it differs in blue, the dim
and low-vis text, the canopy's glass and the light file's red wash.

The sidebar on the left holds Psytogen's mark and the screens (`SCREENS`, in
`packages/observatory/src/frame.ts`: Map, Flows, Instances, Agents, Users,
Evals), Settings at its foot; a screen opened from another (an instance's, from
Instances) marks that one. Expanded, each is its name and key; collapsed, its
key's letter, its name on hover; `\` or the button at its foot turns it, its
width moving by `--t-panel` but under reduced motion. The top bar runs from the
project's key, a button with its caret `▾` opening the projects (`p`), through
the screen's readouts to Watching and the theme's button, one icon: a sun for
light, a moon for dark, a half-filled circle and an `A` for the system's, named
`Theme: light`, `Theme: dark` or `Theme: system (currently dark)`; a press or
`n` turns light, dark, system in turn, and system follows the computer's
setting as it changes; a readout is never cut, the rightmost hidden whole while
the bar has not room, one in red after every other. A theme the server cannot
read is said beside the readouts.
Settings › Appearance picks
the theme and the connectors' style (square, rounded, curved, flowing), one
style for every map; Settings › Editor picks
the editor a file opens in (VS Code, Cursor or none); the theme, the choice
of light, dark or system, the connectors' style, the map's arrangement (bands
or rings, `b`), the sidebar (expanded, collapsed, or with none chosen by the
window's width) and the editor are each kept in the browser's storage
for the page's origin, never in the project;
a theme file edited is read again when the page takes focus. The key bar names
the screen's keys on one line, an entry it has not room for hidden whole, the
rightmost first, as the top bar's readouts are, an act's last, never cut, `?`
and `⌘K` always there; `⌘K` opens the palette, a canopy over the screen led by
`›`, each row its kind, its name with the characters typed marked in the accent
and its key; `?` opens every key with a badge on what each acts on, and
each key has one meaning on a screen, in lower case but an act's: a capital
key changes something and asks first (`ASKING_FIRST`), and a lower-case key
never acts; the gestures (`GESTURES`,
a click, a double click, scroll, shift-scroll, ctrl-scroll and a drag) are
listed beside the keys, and every button of the map names the key that does
the same. Choosing a theme or turning
light, dark or system wipes the page from the control that chose it; a change of
arrangement glides the cards to their places; under the system's
reduced-motion setting nothing moves. Project text is drawn as text, each label
cut to its card in the theme's fonts, the small text hidden below 34%
([view](../commands/view.md)).
On Instances and the Instance screen an instance's state is drawn by one mark,
mapped once on the page: `○` open, `▷` running or retrying, `◇` waiting, in
blue `●` completed, low `○` closed and, in red, `▲` failing, held or failed.
