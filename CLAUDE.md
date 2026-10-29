# Working on Cladoscope

@README.md

## Where things are

- **What's next:** [`docs/ROADMAP.md`](docs/ROADMAP.md). Read it first. Work the **Now** items in order; when the user raises something new, place it on the roadmap and say where it falls against what's in Now, rather than starting it unasked.
- **How things work and why:** [`docs/design/`](docs/design/): `model.md` (tree, ordering, hiding), `navigation.md` (focus, spine, moves, memory, ghost), `geometry.md` (layout, projection, camera, warps, lanes, drawing), `interest.md` (the dB cut), `ui.md` (the self-hosting interface, templates, the demo's settings). Update the relevant doc in the same commit as a behaviour change; write it as current state, not history.
- **The idea behind the interface:** [`docs/vision.md`](docs/vision.md).
- **Code:** `src/model/` (tree, builders, order, simplify, interest), `src/formats/` (Newick), `src/layout/` (slot layout, projection, warps), `src/nav/` (navigator, memory), `src/view/` (the `Cladoscope` class, input, transitions, the interest cut's state, rendering, camera, lenses, lanes, hit-testing, theme), `src/ui/` (the options tree and control templates, the `cladoscope/ui` entry point). `src/index.ts` is the public API. `demo/` is the bare demo (Vite); `test/` mirrors `src/`, with seeded tree generators in `test/fixtures/`; view tests run on a fake DOM (`test/view/dom.ts`) with fake timers. `poc/` is the original proof of concept, kept for reference.

## How we work

- **Small, verified commits**, each with tests where the code is testable: `npm run typecheck` and `npm test` pass before every commit.
- **Tests are for behaviour that matters and could break:** invariants (no crossings, exact inverses), navigation rules, regressions we've actually hit, and pinning behaviour before a refactor. Coverage is not a goal; don't test what's trivially true or a dependency's own behaviour. Commit messages: a subject line, then a short bulleted body of what changed and why.
- **Check view changes in the browser**, not only in tests: the demo (`npm run dev`, localhost:5173) through the Chrome tools. The user tests in the browser too and reports what they see.
- **Go ahead when the next step is clear**; stop and ask when a spec is unclear or a decision belongs to the user.
- **The user's settings are theirs.** The demo's saved settings (`localStorage` key `cladoscope-demo-settings`) live in the user's own Chrome, which the Chrome tools drive. Test with `view.setOptions(...)`, which isn't saved; if a test must change settings, stub `Storage.prototype.setItem` and stop `storage` events in that tab first. `demo/defaults.ts` is the user's to edit; settings they change in the demo are experiments unless they say to adopt them.
- If the page behaves like old code after a `git checkout`, the Vite server may be serving a stale module: check `curl localhost:5173/@fs/<absolute path>` and restart it.

## Conventions

- TypeScript strict, with `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`; ESM; no runtime dependencies; canvas 2D.
- British spelling in code, comments and docs (colour, centre, licence).
- Comments explain why, in plain sentences, at the density of the surrounding code. Public API gets doc comments.
- Pure logic (model, layout, navigation) has no DOM and is tested directly; the view composes it.
- Every option is described in the options tree (`src/ui/options.ts`) or explicitly excluded; the typecheck enforces it. A new option also gets a README row.
