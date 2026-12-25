---
name: verify
description: Check a PointSave change in a real browser and try to break it. Use before opening a pull request that changes the extension, not for docs or the website alone.
---

Keep it short: check what changed, once. GitHub runs every test page in Chrome and Edge on each pull request, which takes about 15 minutes.

1. Check that the code parses: `for f in extension/*.js test/*.mjs; do node --check "$f" || exit 1; done`
2. Run the quick tests that match the change: `node test/names.test.mjs`, `node test/larger.test.mjs`, `node test/fingerprint.test.mjs`.
3. Run only the matching browser cases (after `npm ci` in `test`): `node test/run.mjs chrome cover`. Separate several with commas. The names are in `test/cases.mjs` and `test/run.mjs`: `cover`, `coverPicture`, `cropShot`, `copy`, `names`, `folders`, `recent`, `formats`, `choices`, `twotabs`. It uses a throwaway profile. Set `HEADED=1` to watch.
4. Try to break it. Pick what fits the change:
   - page zoom at 150%, a scrolled page, a picture inside a frame
   - a very large picture, a transparent one, an animated one
   - saving twice quickly, pressing Escape halfway, two tabs at once
   - the option turned off: nothing may differ from before
5. Never use the real browser profile, and never add a permission without saying so in the pull request.

Say what you ran, what you saw, and what you did not try. Real key presses, pasting into other programs and private windows need a person.
