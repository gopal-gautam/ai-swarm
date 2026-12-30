<!--
Thanks for the pull request. Keep it focused: one change per PR is much easier
to review than several bundled together.
-->

## What this changes

<!-- One or two sentences. Link the issue it closes: "Closes #12". -->

## Why

<!-- What was wrong, or what this makes possible. -->

## How it was tested

<!--
`npm run check` is not enough on its own - this project has no unit tests
because the interesting bugs only reproduce against a real terminal. Say what
you actually did by hand.
-->

- [ ] `npm run check` passes
- [ ] Ran the app (`npm run dev`) and exercised the change
- [ ] Tested with a real AI CLI running in a tile (say which one below)

Manual testing notes:

<!-- e.g. "Opened three tiles, ran claude in two, restarted one mid-stream,
     resized the window, pasted a multi-line block into each." -->

## Anything reviewers should look at closely

<!-- Trade-offs you made, things you were unsure about, follow-ups you left out. -->

---

- [ ] No machine-specific paths, tokens, `.env` files or local AI-tool config in the diff
- [ ] `CHANGELOG.md` updated under `## [Unreleased]` if this is user-visible
