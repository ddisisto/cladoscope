# Working on Cladoscope

@README.md

## Where things are

- **What's next:** [`docs/ROADMAP.md`](docs/ROADMAP.md). Read it first. Work the **Now** items in order; when the user raises something new, place it on the roadmap and say where it falls against what's in Now, rather than starting it unasked.
- **How things work and why:** [`docs/design/`](docs/design/): `model.md` (tree, ordering, hiding), `navigation.md` (focus, spine, moves, memory, ghost), `geometry.md` (layout, projection, camera, warps, lanes, drawing), `interest.md` (the dB cut), `ui.md` (the self-hosting interface, templates, the demo's settings). Update the relevant doc in the same commit as a behaviour change; write it as current state, not history.
- **The idea behind the interface:** [`docs/vision.md`](docs/vision.md).
- **Code:** `src/model/` (tree, builders, order, simplify, interest), `src/formats/` (Newick), `src/layout/` (slot layout, projection, warps), `src/nav/` (navigator, memory), `src/view/` (the `Cladoscope` class, its options and event types, the label at the root (`label.ts`), input, transitions, the interest cut's state, rendering, camera, lenses, lanes, hit-testing, theme), `src/ui/` (the options tree and control templates, the `cladoscope/ui` entry point). `src/index.ts` is the public API. `demo/` is the bare demo (Vite); `test/` mirrors `src/`, with seeded tree generators in `test/fixtures/`; view tests run on a fake DOM (`test/view/dom.ts`) with fake timers. `poc/` is the original proof of concept, kept for reference.

## How we work

- **The remote is `origin`** (private, github.com/ddisisto/cladoscope). Breaking passes go on a branch; on `main`, push after every commit.
- **Small, verified commits**, each with tests where the code is testable: `npm run typecheck` and `npm test` pass before every commit.
- **Tests are for behaviour that matters and could break:** invariants (no crossings, exact inverses), navigation rules, regressions we've actually hit, and pinning behaviour before a refactor. Coverage is not a goal; don't test what's trivially true or a dependency's own behaviour.
- **A new test must fail without the change it covers:** run it once with the fix taken out. A test that passes either way (a click that lands on the root anyway) pins nothing.
- **Commit messages:** a subject line, then a short bulleted body of what changed and why, naming the main functions or files touched, so `git log -5 --stat` and the bodies are enough to pick the code back up after a compact.
- **Look at the thing itself:** test as directly as possible, in the browser and through the public API. If that's harder than it should be, say so: it probably points to an earlier call worth revisiting.
- **Check view changes in the browser**, not only in tests: the demo (`npm run dev`, localhost:5173) through the Chrome tools. The user tests in the browser too and reports what they see.
- **Go ahead when the next step is clear**; stop and ask when a spec is unclear or a decision belongs to the user.
- **Keep memory and these notes current as you go:** when something is learned (a tool quirk, a preference, how the demo behaves), update the memory or this file then and there, and tell the user after.
- **Check idle views as well as the active one:** an idle view draws its scene in the past's theme (dimmed, no spine colour), on a working copy that `drawScene` measures into and returns from, so anything drawn can differ between the two.
- If the page behaves like old code after a `git checkout`, the Vite server may be serving a stale module: check `curl localhost:5173/@fs/<absolute path>` (grep it for code, not a comment: the served module has none) and restart it. Restoring a file after checking a test fails without its fix can do the same (as can `git stash` and pop): touch it, and restart the server if the page still runs the old code. `cp` is aliased to ask before overwriting, so back up and restore with `\cp -f` (a plain `cp` over an old backup silently keeps the old one), and never `git checkout` a file holding uncommitted work.

## The demo, for testing

- **Window size decides what folds:** the column folds by height. At the first browser use in a turn, make the viewport 1000×845 with `resize_window` (a 1032×1030 window; check `innerWidth`/`innerHeight`), and note the viewport with findings. The window can come up short of it (797×537 on 2026-11-04, resizing again didn't help; on 2026-11-05 a resize only landed a reload later): say so, and on the sample page use its frame sliders, or `built()` from the console, rather than relying on the window. The user can't set exact pixels: tell them bigger or smaller, and by how much, rather than a size.
- **Test on the defaults:** use the default server (localhost:5173) and the demo's defaults as they are, since they have to work; change anything there freely, and Reset all (the Page buttons, tree nodes in a canvas) before and after checking something specific, as settings persist in `localStorage`. The user tries looks in their own browser and server, so their settings drift; when one settles they hand it over and it goes into the element's spec (`demo/specs.ts`, or `demo/defaults.ts` for the Data view, Menu and Dial). They check their bug reports against their own settings, and report what they can reproduce.
- **The sample page** (`http://localhost:5173/panes.html`; give the scheme, or the tools try https) lays out every kind of element at every length, with a volume slider per column and a readout; nothing is saved, so no reset. Views settle for a second or two after load (they measure and fit after the first layout): wait before reading geometry.
- **The fake DOM has no resize observer:** a view measures itself only when made or when `resize()` is called, so a test of something the browser does after a resize calls `view.resize()` where the observer would fire. It doesn't refit fitted volumes as the browser does either; some size-dependent bugs can only be checked in the browser (say so in the commit).
- **Main has `trace` off by default,** so it has no memory: down retraces only the run just come up, and a sideways move or a jump forgets it. The controls (panel, toolbox, menus) keep trace on and share the settings memory: a value changed in one takes another's focus up to the setting's fork, the new value proposed. The status bar's *Run* is the run's end.
- **A view's first press on its title brings its focus there, the label; the second folds it** (a view not yet engaged, focus already at the root, folds on the first). The stem counts as the title, wherever the label is drawn.
- **A folded element pops up while pointed at,** and stays up until focus leaves it: click a blank part of the page to close it.
- **The dataset is under main's title:** pointed at, the title becomes the dataset's menu, folded (`datasetMenu`, its view `dataset`, from the console); a click pulls it down, a click on its title puts it away, and leaving it folded closes it. **Other tabs of the demo share the settings:** a change saved in one loads into the rest, so a change in one tab shows in the others on the same server (another port is another origin, sharing nothing).
- **The toolbox's View** (`viewTools`) holds Fit focus, Fit all, Orientation, Camera (follow can be `fit`) and Detail (a leaf count), on main's own setting keys; Lab (`labTools`) the feature groups *Straight spine* (Ghost, Trace, Spine width) and *Lens*, each on or off with its own key (`tools/lab/spine`, `tools/lab/lens`), then Bend. F and 0 always fit main.
- **The options panel is the options editor:** the grip (⋮) at the data view's top-right, or a right-click on any control (no handle), opens its context menu; *Edit* opens the editor, a frame with the panel for that element (`contextMenu`, `editor`, `opts` and `editorPane` from the console); Esc or a click outside closes them. A right-click on the menu opens it for itself. `window.prompt` (Paste config) blocks the Chrome tools: stub it from the console first.
- **The dial is off the page for now** (its look kept as the Dial spec; the sample page still has dials). **It's a revealing pop-out:** its canvas is five windows tall, shifted up two, and clipped to its slot, so anything measuring the dial's canvas must add that offset.

## Conventions

- TypeScript strict, with `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`; ESM; no runtime dependencies; canvas 2D.
- British spelling in code, comments and docs (colour, centre, licence).
- Comments explain why, in plain sentences, at the density of the surrounding code. Public API gets doc comments.
- Pure logic (model, layout, navigation) has no DOM and is tested directly; the view composes it.
- Every option is described in the options tree (`src/ui/options.ts`) or explicitly excluded; the typecheck enforces it. A new option also gets a README row.
