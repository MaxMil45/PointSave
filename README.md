<p align="center"><img src="docs/banner.png" alt="PointSave: point at any picture, press Alt+S, get a real PNG"></p>

<p align="center">
  <a href="https://github.com/MaxMil45/PointSave/releases/latest"><img src="https://img.shields.io/github/v/release/MaxMil45/PointSave?label=download&color=1f5eff" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Chrome-119%2B-1f5eff" alt="Chrome 119 or newer">
  <img src="https://img.shields.io/badge/Edge-119%2B-1f5eff" alt="Edge 119 or newer">
  <img src="https://img.shields.io/badge/Manifest-V3-1f5eff" alt="Manifest V3">
</p>

Point at a picture on a website, press **Alt+S**, and get a PNG. A free extension for Chrome and Edge.
Saving a picture yourself often gets you a WebP, a tiny thumbnail or an ad opening in a new tab. PointSave gets you the picture. [See it on its website](https://pointsave.vercel.app).

![A picture saved at its full 2400 × 1600 size with one key press](docs/saved.png)

| Press | To |
|---|---|
| **Alt+S** | Save the picture to `Downloads\Saved Images` |
| **Alt+C** | Copy it as a PNG without saving a file |
| **Alt+Shift+S** | Cover names, faces or account numbers first, then save or copy |

You can also right-click and open **PointSave** to **Save image as PNG**, **Copy image as PNG**, or **Cover details**. The message after saving has **Copy**, and **Undo** to delete the save. If a shortcut is already used by your browser (such as **Alt+C** in Edge) or another extension, set one under **Change shortcuts** in the PointSave popup.

## Install

1. Download **PointSave.zip** from the [latest release](https://github.com/MaxMil45/PointSave/releases/latest) and unzip it somewhere you'll keep it.
2. Open `chrome://extensions` or `edge://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped `PointSave` folder.
4. PointSave opens a page saying what it reads and stores. Choose **Agree and turn on**. It does nothing on any page until you do.

## What it does

- **Saves a PNG by default.** Choose PNG, Original file, JPG or WebP in the popup. The right-click save item follows your choice. Matching files and animations keep their original bytes. JPG turns transparent areas white. If a JPG or WebP conversion fails, PointSave tells you and uses PNG. Copy always gives you a PNG.
- **Looks for the biggest version.** It tries the larger copies a page lists, and likely addresses for others.
- **Checks before it saves.** The file is compared with what is on your screen. If it can't confirm a match, it asks. When there are several possibilities, pick from up to three previews with a click or use the arrow keys and Enter. Escape dismisses the chooser.
- **Reaches awkward pictures.** Backgrounds, pictures under invisible layers, ads inside frames, tilted pictures, and single icons from a sheet.
- **Never clicks the page.** No ads opened, and no Save As box from PointSave.
- **Covers private details.** Draw solid black boxes over parts of a picture. PointSave replaces those pixels in a new PNG, at full size and without the original's hidden data. An animation becomes a still of its first frame.
- **Tells you when it can't.** Blurry copies get a warning. If it can't get the file, it offers a screenshot of the picture area, which you can crop.
- **Tells you when you already have it.** Spots pictures you saved before, even in another size or file format, without stopping the save.

![A warning that the only copy is small and stretched, with a Save anyway button](docs/blurry.png)

Folders, file names, copying, cropping and every key: [Using PointSave](docs/using.md).

## Privacy

PointSave does nothing on any page until you agree, and you can turn it off again from its icon. It has no server, account or tracking. It only saves when you ask it to. The snapshot it uses for checking stays on your computer, and it only contacts the websites that host the pictures.

To tell you when you save the same picture twice, PointSave keeps a small visual fingerprint, file name, date and download number in local browser storage (`chrome.storage.local`, never synced) for up to 500 saves from normal windows. This list contains no page addresses or incognito saves. The list keeps no file name for covered saves, when the default name came from the page title, or if your name pattern uses the website, page title or original name. You can turn this off or press **Forget these** in the PointSave popup.

Recent saves shows up to three files from the browser’s download records. Only new PointSave saves from normal windows are eligible. There’s no separate list to clear. **Forget these** clears repeat alerts, leaving download records alone.

PointSave writes to the clipboard only when you ask it to copy. Copy alone creates no download record or repeat alert. It never reads the clipboard. Copy needs a focused, secure page that allows clipboard access. For very large pictures, use the saved file instead.

It needs access to all sites because a picture can be on any of them.

## How well it works

| Test | Result |
|---|---|
| Built-in test pages, in both Chrome and Edge | Run automatically in GitHub Actions on every push and pull request (covering saving, Copy, Recent saves, folders, file names, repeat alerts, and Cover details) |
| 159 tries on 20 real websites, version 0.6.0, 26 December 2026 | 148 saved (Chrome 70 of 76, Edge 78 of 83), none of them the wrong picture |

Most of the other 11 were on Steam, which covers a picture with a panel or a video when you point at it, so PointSave asked or said it couldn't. Pictures behind a cookie notice or a login, and sites that refuse automated browsers, were left out before the test and are not counted. [PLAN.md](PLAN.md) has the full results and known limits.

Covering part of a picture leaves nothing behind in the tests: two pictures that differ only under the box, and in their hidden details, save as the exact same file. Automated checks in both Chrome and Edge cover static PNG, JPG, WebP and AVIF pictures, animated GIF, WebP and APNG pictures (checking that later frames are dropped and only the first frame is kept as a still PNG), and screenshots (`test/cover-leak.mjs`). Copying to the real Windows clipboard and pasting with Ctrl+V into a local page is also verified in both Chrome and Edge for static, animated and AVIF inputs (`test/cover-paste.mjs`). Pasting into third-party desktop apps, animated AVIF, and non-Windows systems have not been tested for this.

## For developers

```
cd test
npm install
node larger.test.mjs              # address guesses
node names.test.mjs               # file name patterns
node fingerprint.test.mjs         # visual fingerprints and repeat alerts
node firstrun.test.mjs chrome     # nothing runs before the user agrees
node run.mjs                      # test pages, both browsers (about 6 minutes each)
node cover-paste.mjs              # real clipboard Copy and Ctrl+V paste in Chrome and Edge
node live.mjs edge results 5      # real websites, lists what counts first, then writes side-by-side pictures to results
```

The tests expect Windows with Chrome and Edge in their usual folders. Set `SHARD=0/3`, `1/3`, `2/3` to split the live test across several browsers. The test pages split themselves into four parts that run side by side. Set `SHARDS=1` to run them one after another.

| File | Job |
|---|---|
| `extension/content.js` | Finds the image under the mouse, shows messages |
| `extension/background.js` | Shortcut, right-click menu, screen snapshot, saving |
| `extension/consent.js` | Keeps everything off until the user agrees |
| `extension/welcome.html` | Says what is handled, and asks |
| `extension/offscreen.js` | Downloads versions, compares them, picks the best |
| `extension/larger.js` | Guesses where bigger copies live |
| `extension/fingerprint.js` | Computes visual fingerprints and checks for earlier saves |
| `extension/encoder.js` | Encodes PNG, JPG and WebP |
| `extension/names.js` | Builds file names from your pattern |

After changing the code, press reload on the PointSave card, then refresh any open tabs.

Found a picture it gets wrong? [Open an issue](https://github.com/MaxMil45/PointSave/issues) with the page link.

## Licence

[MIT](LICENSE). Use it, change it and share it, as long as you keep the licence notice.
