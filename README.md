# PointSave

Point at any image on a website, press **Alt+S**, and get a PNG in `Downloads\Saved Images`. Works in Edge and Chrome.

It checks that the file is really an image and matches what is on screen before saving it, uses the largest matching version it can find, and never clicks the page. If the only copy is blurry or it can't be sure, it asks before saving.

## Install

1. Open `edge://extensions` (or `chrome://extensions`) and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `extension` folder in this project.

After changing the code, press the reload button on the PointSave card, then refresh any open tabs.

If you are asked where to save every time, turn that off in the browser's Downloads settings (there is a button in the PointSave popup).

## Test

```
cd test
npm install
node larger.test.mjs              # address guesses
node run.mjs                      # test pages, both browsers (about 6 minutes each)
node live.mjs edge results 8      # real websites, writes side-by-side pictures to results
```

Set `SHARD=0/3`, `1/3`, `2/3` to split the live test across several browsers.

## Files

| File | Job |
|---|---|
| `extension/content.js` | Finds the image under the mouse, shows messages |
| `extension/background.js` | Shortcut, right-click menu, screen snapshot, saving |
| `extension/offscreen.js` | Downloads versions, compares them, picks the best |
| `extension/larger.js` | Guesses where bigger copies live |
| `extension/encoder.js` | Converts to PNG |

See `PLAN.md` for the problems it solves and what is next.
