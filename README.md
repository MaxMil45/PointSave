<p align="center"><img src="docs/banner.png" alt="PointSave: point at any picture, press Alt+S, get a real PNG"></p>

<p align="center">
  <a href="https://github.com/MaxMil45/PointSave/releases/latest"><img src="https://img.shields.io/github/v/release/MaxMil45/PointSave?label=download&color=1f5eff" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Chrome-119%2B-1f5eff" alt="Chrome 119 or newer">
  <img src="https://img.shields.io/badge/Edge-119%2B-1f5eff" alt="Edge 119 or newer">
  <img src="https://img.shields.io/badge/Manifest-V3-1f5eff" alt="Manifest V3">
</p>

Saving a picture from a website often gets you a WebP, a tiny thumbnail, a web page, or an ad opening in a new tab. PointSave gets you the picture.

Put the mouse on it and press **Alt+S**, or right-click and choose **Save image as PNG**. It goes straight to `Downloads\Saved Images`. Press **Copy** on the message to paste a PNG into a chat or document, or **Undo** to delete the save. **Copy still** takes one frame of an animation.

Press **Alt+C** to copy a PNG without saving a file. If the browser needs a click, press **Copy** on the message. Choose **Save** afterwards to keep a file too. The same checks, warnings and picture chooser apply.

Press **Alt+Shift+S** to cover names, faces or account numbers before a picture is saved. Alt+S stays as quick as ever.

![A picture saved at its full 2400 × 1600 size with one key press](docs/saved.png)

## What it does

- **Saves a PNG by default.** Choose PNG, Original file, JPG or WebP in the popup. The right-click item follows your choice. Matching files and animations keep their original bytes. JPG turns transparent areas white. If a JPG or WebP conversion fails, PointSave tells you and uses PNG. Copy always gives you a PNG.
- **Looks for the biggest version.** It tries the larger copies a page lists, and likely addresses for others.
- **Checks before it saves.** The file is compared with what is on your screen. If it can't confirm a match, it asks. When there are several possibilities, pick from up to three previews with a click or use the arrow keys and Enter. Escape dismisses the chooser.
- **Reaches awkward pictures.** Backgrounds, pictures under invisible layers, ads inside frames, tilted pictures, and single icons from a sheet.
- **Never clicks the page.** No ads opened, and no Save As box from PointSave.
- **Covers private details.** Alt+Shift+S opens the picture. Drag over each detail, or press **B** for a box you can move with the arrows. **Undo box** and **Clear boxes** take them back. Check or edit the file name right in the dialog, or press **Use neutral name** to save as `Covered image.png`. Then save or copy. PointSave replaces the covered pixels with solid black and makes a new PNG from the result, at full size and without the original's hidden data. There is no blur option, because blur can sometimes be reversed. An animation becomes a still of its first frame, and the editor says so.
- **Tells you when it can't.** Blurry copies get a warning. When the file is unavailable, choose **Save screenshot** to save the visible picture area in one click, or **Crop** to select a smaller part. Drag the handles or move the box. Arrows move it, Shift+arrows resize it and Escape cancels. **Cover details** (or **B**) paints solid black boxes over private parts, with **Undo box**; the covered pixels are replaced, not hidden under a layer. You can edit the file name or press **Use neutral name** there too. Then save or copy. Enter saves, or copies if you started with Alt+C. The editor expires after two minutes.
- **Tells you when you already have it.** Spots pictures you saved before, even in another size or file format, without stopping the save.

![A warning that the only copy is small and stretched, with a Save anyway button](docs/blurry.png)

## Install

1. Download **PointSave.zip** from the [latest release](https://github.com/MaxMil45/PointSave/releases/latest) and unzip it somewhere you'll keep it.
2. Open `chrome://extensions` or `edge://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped `PointSave` folder.
4. PointSave opens a page saying what it reads and stores. Choose **Agree and turn on**. It does nothing on any page until you do.

Click the PointSave icon for **Recent saves**. Choose **Show in folder** to find a file. You can also change either shortcut, change the file type, manage repeat alerts or turn PointSave off.

Pictures go to `Downloads\Saved Images`. To use other folders, press **Folders…** in the popup and add up to eight names. Browsers only let extensions save inside Downloads, so each one is a folder in there. Then choose one under **Save to** in the popup, or right-click a picture and choose **PointSave > Save to** that folder. The folder you use last stays chosen, for the shortcuts too. If a folder can't be used, the picture goes to Saved Images and the message says so. A folder picked in a private window isn't remembered.

Turn on **A folder per website** to save in a folder named after the top page’s hostname, such as `Saved Images\example.com\`, inside whichever folder you chose. This leaves the site name in the file path and the browser’s download record. It’s off by default. Pages without a hostname and incognito saves never get a website folder.

To choose your own file names, open **File names…** in the popup and turn on the pattern. It can use the website, page title, original name, description, date, time and a counter, and shows an example as you type. It's off by default. Private windows always use the usual names.

> [!TIP]
> Still asked where to save every time? That is a browser setting. The PointSave popup has a button that takes you to it.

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
node run.mjs                      # test pages, both browsers (about 8 minutes each)
node cover-paste.mjs              # real clipboard Copy and Ctrl+V paste in Chrome and Edge
node live.mjs edge results 5      # real websites, lists what counts first, then writes side-by-side pictures to results
```

The tests expect Windows with Chrome and Edge in their usual folders. Set `SHARD=0/3`, `1/3`, `2/3` to split the live test across several browsers.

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
