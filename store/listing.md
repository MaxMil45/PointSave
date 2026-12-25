# PointSave: store listing text

Ready to paste into the Chrome Web Store dashboard and Microsoft Partner Center. Nothing has been submitted.

Rules and links were checked on 23 December 2026. Character counts include spaces and line breaks.

## Name (both stores)

Comes from `manifest.json`. You cannot type a different one in the dashboard.

```text
PointSave
```

9 characters. Limit: 75 ([Chrome: name](https://developer.chrome.com/docs/extensions/reference/manifest/name), checked 23 December 2026).

Before submitting, search both stores for extensions with a similar name. Edge does not allow a name or icon similar to another extension's ([Edge policy 1.1.2](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), checked 23 December 2026). This has not been confirmed: one web search found no other "PointSave" extension, but the stores' own search was not used.

## Short description (both stores)

Comes from `manifest.json`. To change it, change the manifest and upload a new zip.

```text
Point at any image, press Alt+S, get a PNG.
```

43 characters. Limit: 132 ([Chrome: description](https://developer.chrome.com/docs/extensions/reference/manifest/description), checked 23 December 2026). Edge shows it as read-only in Partner Center ([Edge: publish an extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension), checked 23 December 2026).

Optional, for the owner to decide. It needs a manifest change. "Any image" promises a little more than the extension can do, and this also mentions right-click (97 characters):

```text
Point at a picture, press Alt+S or right-click, and save it as a PNG. No account and no tracking.
```

## Full description (both stores)

One text serves both. It names no other browser, because Edge does not allow that ([Edge policy 1.1.2](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), checked 23 December 2026). It says what happens to data, because Chrome asks for that before install ([Chrome policy: disclosure requirements](https://developer.chrome.com/docs/webstore/program-policies/policies), checked 23 December 2026).

```text
PointSave saves the picture you point at. Put the mouse on it and press Alt+S, or right-click and choose "Save image as PNG". The file goes straight to Downloads > Saved Images, with no Save As box from PointSave.

WHY USE IT
Saving from a website can get you a WebP file, a tiny thumbnail, a web page, or an ad opening in a new tab. PointSave aims to get you the real thing.

WHAT IT DOES
• Saves a PNG by default. Choose PNG, original, JPG or WebP in the popup. Files already in your format and recognised animations keep their original bytes. JPG turns transparent areas white. If a JPG or WebP conversion fails, you get a PNG and a message.
• Looks for bigger copies: ones the page lists, and likely addresses for others.
• Compares the file with what is on your screen. If it cannot confirm a match, it asks you to choose from up to three previews before saving or copying.
• Reaches awkward places: backgrounds, under invisible layers, ads inside frames, tilted images, and single icons, which it cuts out of a sheet.
• Warns you when it can tell that the only copy is low quality or stretched.
• Can build file names your way, from the website, page title, original name, description, date, time and a counter. Off unless you turn it on.
• Tells you if you already saved a picture before, even in another size or file format, without stopping the save.
• Press Alt+C to copy without saving, then Save if you want a file too. Press Copy if prompted or after saving. Copy needs a focused, secure page that allows it and may be unavailable for very large pictures.
• Lets you add folders of your own inside Downloads and pick one from the popup or the right-click menu. The last one you use stays chosen.
• Shows recent saves in the popup with a Show in folder button.
• Never clicks on the page.

The right-click item follows your file type. Copy always gives you a PNG.

GOOD TO KNOW
• You need a mouse or trackpad, and a keyboard for shortcuts. You can change the keys.
• Protected videos and graphics cannot be saved as files. When available, choose Save screenshot for the visible picture area or Crop to save a smaller part.
• It does not work on the browser's own pages or on extension stores.
• If your browser is set to ask where to save every file, it will still ask.
• If something is heavily covered or shaded, it may ask you to confirm.

YOUR DATA
PointSave has no account, ads, analytics or server of its own. The developer receives nothing.
• It does nothing on any page until you have read what it handles and agreed. You can turn it off again from its icon.
• While it is on, it notes on each page where your mouse is and when it last moved, so each shortcut knows what you mean. This is kept in memory only.
• When you ask to save or copy, it takes a snapshot of the visible tab to check the file. The snapshot stays on your computer.
• Only when you ask to copy, it puts a PNG on your clipboard (a still for animations). It never reads the clipboard.
• Recent saves shows up to three available files by name and time from the browser’s download records. Only new saves in normal windows are eligible. No extra list is kept.
• It names the file from its description or the page title. An optional name pattern, off by default, can also use the website, original file name, date, time and a counter. Private windows ignore it. Optional website folders put the top page’s hostname in the folder name and download record. This is off by default. Incognito saves and pages without a hostname never get a website folder.
• It downloads the file, and any bigger copies it tries, from the sites that host them. Those requests may include your cookies for those sites. They normally name only the website you were saving from. If a picture has to be fetched again from inside the page, that site's own rules apply, and the request can include the full page address.
• It stores your settings (whether you agreed, that it has asked you, your file type, your own folder names and the chosen one, website folder and name pattern settings, the pattern's counter, and whether to check for repeats) in local browser storage, never synced. When repeat checking is on, it also keeps a small visual fingerprint, file name, date and download number locally for up to 500 saves in normal windows, so it can tell if you already saved a picture. This list contains no page addresses or incognito saves, and keeps no file name for covered saves, when the default name came from the page title, if you edited the name in the cover or crop dialog, or if your name pattern uses the website, page title or original name. You can turn this off or clear it with "Forget these" in the popup.

WHY IT ASKS FOR ACCESS TO ALL SITES
A picture can be on any site, and is often stored on another one. This access lets PointSave find it, fetch it and check it. It only saves when you ask.

Open source under the MIT licence:
https://github.com/MaxMil45/PointSave
```

4,809 characters.

| Store | Limit for this field | Source |
|---|---|---|
| Edge | 250 to 10,000 characters | [Edge: publish an extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension), checked 23 December 2026 |
| Chrome | 16,000 characters | Shown in the dashboard picture on [Chrome: listing information](https://developer.chrome.com/docs/webstore/cws-dashboard-listing), checked 23 December 2026 |

Both stores ban keyword stuffing and unattributed testimonials ([Chrome policy: listing requirements](https://developer.chrome.com/docs/webstore/program-policies/listing-requirements); [Edge policy 1.1](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), checked 23 December 2026). The text above has no testimonials, user numbers or test figures. Keep it that way.

## Single-purpose statement (both stores)

```text
PointSave has one purpose: to get the picture the user points at, as a local image file (PNG by default) or a PNG on the clipboard, only when asked.
```

148 characters.

Rules: [Chrome: privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) and [Edge: publish an extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension), checked 23 December 2026. The dashboard pictures on both pages show a limit of 1,000 characters.

## Category

| Store | Choose | Notes |
|---|---|---|
| Chrome | **Art & Design** | Its description covers tools for viewing, editing, organising and sharing images and photos ([Chrome: best practices](https://developer.chrome.com/docs/webstore/best-practices), checked 23 December 2026). "Tools" is the fallback. |
| Edge | The closest one to photos or images, otherwise **Productivity** | Not confirmed. A category is required, but the docs do not list the names ([Edge: publish an extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension), checked 23 December 2026). Pick from the list in Partner Center. |

Mature content: no.

## Language

**English (United Kingdom)** if offered, otherwise **English**.

The manifest has no translations. Not confirmed: which languages each dashboard offers for a package without them.

## Search terms (Edge only)

Edge allows up to 7 terms, 30 characters each, 21 words in all ([Edge: publish an extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension), checked 23 December 2026). These are 7 terms and 19 words. Paste one per box.

| Term | Characters | Words |
|---|---|---|
| save image as png | 17 | 4 |
| webp to png | 11 | 3 |
| avif to png | 11 | 3 |
| save picture | 12 | 2 |
| download image | 14 | 2 |
| image downloader | 16 | 2 |
| save background image | 21 | 3 |

The Chrome listing page describes no search terms field ([Chrome: listing information](https://developer.chrome.com/docs/webstore/cws-dashboard-listing), checked 23 December 2026).

## URLs (both stores)

| Field | Value | State |
|---|---|---|
| Homepage (Chrome) / Website (Edge) | `https://github.com/MaxMil45/PointSave` | Live |
| Support | `https://github.com/MaxMil45/PointSave/issues` | Live. People need a GitHub account to post there |
| Privacy policy | `https://maxmil45.github.io/PointSave/privacy.html` | **Not live yet.** Needs GitHub Pages turned on and the page published |

## Notes for reviewers

For Chrome's "Test instructions" tab and Edge's "Notes for certification". Both are optional.

```text
No login is needed. On install a page opens that says what is handled. Choose "Agree and turn on": nothing runs on any page before that. Open a web page with pictures. Put the mouse on one and press Alt+S, or right-click it and choose "Save image as PNG". The file is saved to Downloads/Saved Images and a message appears at the bottom right. Try Alt+C to copy without saving. Press Copy if prompted. The toolbar popup sets the file type (PNG, original, JPG or WebP) and can turn the extension off. If the shortcut does nothing, another extension may own Alt+S: set it on the browser's extension shortcuts page. Browser pages and extension stores are off limits to extensions.
```

676 characters.
