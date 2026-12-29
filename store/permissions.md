# PointSave: permissions and privacy answers

Paste the boxed text into the Chrome Web Store "Privacy practices" tab and the Partner Center "Privacy" page.

Links were checked on 23 December 2026. Line numbers are for the version with the first-run page, after 0.5.0. Check them again if `extension/` changes.

Both stores ask for a reason for each permission and reject ones that are not needed ([Chrome: privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy), [Chrome policy: use of permissions](https://developer.chrome.com/docs/webstore/program-policies/permissions), [Edge policy 1.6](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), checked 23 December 2026). The dashboard pictures on both privacy pages show a limit of 1,000 characters for each box. Everything below fits.

## Single purpose

Use the statement in [listing.md](listing.md#single-purpose-statement-both-stores).

## Justification for each permission

### downloads

```text
PointSave uses downloads to save the chosen picture into a "Saved Images" folder, or another folder the user named inside Downloads, without a Save As box, to check that the whole file arrived, to check whether a previously saved file is known to be gone before noting a repeat, to show up to three recent normal-window saves by name and time in the popup, to reveal one in its folder, to open the Downloads folder, and to delete a picture it has just saved when the user presses Undo. It only looks up downloads it started itself.
```

### offscreen

```text
A hidden extension page does image work that a service worker cannot do: it opens pictures, including SVG, compares them with a snapshot of the tab, makes PNG, JPG and WebP files in a worker, previews and crops the visible picture area on request, paints over the parts of a screenshot or picture the user covers, computes a small visual fingerprint locally to spot repeat saves, and makes the blob address that is then downloaded. It shows nothing and loads no web page.
```

### scripting

```text
Runs the extension's own packaged script in the tab. When the user saves or copies, it reads where the mouse is, finds the picture under it in each frame, shows the result message and, if a site only gives a picture to its own page, reads it from there. Nothing runs until the user agrees on the page shown at install. Agreeing registers the script for all pages and adds it to tabs that are already open. Turning the extension off in the popup unregisters it. No remote code is run.
```

### storage

```text
Stores locally (never synced) whether the user has agreed to turn the extension on, that the page asking for it has been shown, the file type (PNG, original, JPG or WebP), the user's own folder names and the chosen one, whether to use website folders, the file name pattern, whether it is on and its counter, whether repeat alerts are on, and (while on) a capped list of up to 500 visual fingerprints with file name (left out for covered saves, default names from the page title, edited dialog names, or patterns using the website, page title or original name), date and download number for pictures saved in normal windows. The list contains no page addresses or private saves, and the user can clear the list with "Forget these" in the popup.
```

### contextMenus

```text
Adds right-click items under "PointSave" to save the image (whose title follows the chosen file type), copy it as PNG, cover private details before saving or copying, and save to any folders the user added inside Downloads. They appear on page areas, links and frames as well as images, because many pictures are backgrounds or sit under other layers.
```

### declarativeNetRequestWithHostAccess

```text
Many sites refuse to serve a picture unless the request says which site it came from. While fetching a picture the user asked to save or copy, PointSave adds a temporary session rule that sets the Referer header to the origin of the page the picture was on. The rule only matches requests made by this extension to the hosts of that picture, and is removed when the fetch ends. Nothing is blocked or redirected, and the user's own browsing is not changed.
```

### Host access: `<all_urls>`

```text
The user can point at a picture on any website, including inside frames from other sites, and the file is often hosted on another domain again. None of these are known in advance. Access to all URLs is needed (1) for the content script that, once the user has agreed, notes the mouse position before the shortcut is pressed and finds the picture, including in cross-origin frames; (2) to download the picture and larger copies from whichever host has them; (3) to take a snapshot of the visible tab, used to check that the file is the picture on screen; (4) to set the Referer on those downloads. Files are fetched only when the user asks to save or copy. Nothing is sent to the developer.
```

## Where each one is used

| Permission | Lines |
|---|---|
| `downloads` | `background.js` (`downloads.download`, `downloads.search`, and for Undo `downloads.removeFile` and `downloads.erase`); `popup.js` (`search`, `onChanged`, `onErased`, `show`, `showDefaultFolder`) |
| `offscreen` | `background.js` 25–26 (`hasDocument`, `createDocument`). The page needs `document`, `Image`, `URL.createObjectURL` and a worker: `offscreen.js` 9, 48–49, 204, 212 |
| `scripting` | `background.js` 16–19, 75–76, 110–112 and `consent.js` 17 (`executeScript`); `consent.js` 9–11 (registers and unregisters the content script) |
| `storage` | `background.js` (format, own folders and the chosen one, website folders, name pattern and counter, repeat alerts, saved-picture fingerprints); `consent.js` (agreement); `popup.js` (format, chosen folder, website folders, repeat alerts, Forget these, agreement); `options.js` (name pattern and counter, own folders and the chosen one); `welcome.js` (agreement); `content.js` (agreement) |
| `contextMenus` | `background.js` 6–7 and 11 |
| `declarativeNetRequestWithHostAccess` | `background.js` 41–42 (clears leftover rules), 48–53 (adds and removes the Referer rule) |
| `host_permissions: <all_urls>` | `manifest.json` 9. Used by `consent.js` 2 and 10 (the content script's pages), 16–17 (finding and injecting open tabs), `background.js` 33 (`captureVisibleTab`), 148–149 (tab title and address), and `offscreen.js` 39 (fetching the files) |
| Content script on `<all_urls>` | Not in the manifest. Registered by `consent.js` 2 and 10 after the user agrees. `content.js` 9–14 (mouse position), 415–421 (reading from inside the page) |

No permission is needed for the keyboard shortcuts, the toolbar button, opening settings tabs (`popup.js` 10–11, `welcome.js` 22) or `chrome.dom` (`content.js` 17).

## Remote code

Answer: **No, I am not using remote code.**

```text
All code is inside the package. There is no eval, new Function, dynamic import or script loaded from the web. Files fetched from websites are treated as data. Anything that does not decode as a picture is thrown away.
```

Manifest V3 requires all logic to be in the package. Fetching things such as images is allowed ([Chrome policy: Manifest V3](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements), [Edge: publish an extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension), checked 23 December 2026).

## Data use

### What the code does with data

| Data | What happens | Where |
|---|---|---|
| Mouse position in the page and on the screen, with the time | Once the user has agreed, the latest one is noted in every frame as the mouse moves, and at the last right-click. Kept in memory. Read when the user saves or copies. Cleared when the user turns it off | `content.js` 9–14, 464–469 |
| Picture addresses, links, styles, descriptions, and the title and address of the page or frame | Read from the page when the user saves or copies | `content.js`, `describe`, `imgUrls` and `find` |
| Drawings, canvases and the current video frame | Copied when the user points at one and asks to save or copy | `content.js` 194–214 and 275–288 |
| Position under the mouse, between frames | Passed between a page and its frames with `postMessage`, marked with a one-time code. A page that listens could see the position, which it can already read for itself | `content.js` 342–363 |
| Snapshot of the visible tab | Taken when the user saves or copies, to check the file. Not stored or sent. Part of it can be saved as a file, but only if the user chooses "Save screenshot". Crop offers a temporary preview of just the visible picture area and lets the user save or copy a smaller part, with solid boxes painted over any details the user covers. "Copy screenshot" copies that part to the clipboard | `background.js` 29–36; `offscreen.js` 363–374 |
| Requests for pictures | Sent to the sites that host them. **They may include the user's cookies for those sites.** The address comes from the page, so it can be plain `http` | `offscreen.js` 39 |
| Guessed addresses of bigger copies | Also requested, so a site may see requests for files the page did not load | `larger.js`; `offscreen.js` 293 |
| Origin of the page | Sent as the Referer to those hosts | `background.js` 45–51 |
| Retry from inside the page | If the file cannot be fetched or confirmed, the page itself fetches it once more. The page's own referrer rules apply, so this can include the full page address | `background.js` 195–201; `content.js` 415–420 |
| Recent saves | The popup queries completed local PointSave downloads marked as normal saves, filters by extension ID, existence and private status, and shows up to three names and times. No new list is kept | `popup.js`, `background.js` |
| Clipboard | The copy shortcut, right-click Copy item and copy buttons write a PNG. Copying alone makes no download or saved-picture entry. Animations copy as a still. There is no clipboard read or extra permission | `content.js`, `background.js`, `offscreen.js` |
| The finished download | Its name, size and state are read back, to report the result | `background.js` 219–229 |
| File name | From the picture's description or the page title. With the optional name pattern on, from the parts the user chose: the top page's hostname and title, the file name in the picture's address, the description, date, time and a counter. Private windows ignore the pattern | `offscreen.js`, `names.js`, `background.js` |
| Own folders | None at first. Names the user types become folders inside Downloads and appear in the file path and download record. A folder picked in a private window isn't remembered | `options.js`, `popup.js`, `background.js` |
| Website folders | Off by default. When on, the top page’s hostname becomes part of the file path and download record. Incognito saves and pages without a hostname never get one | `background.js` |
| Unconfirmed pictures | Up to three previews from the current search. Only a user choice saves or copies one | `offscreen.js`, `background.js`, `content.js` |
| File type, own folders and the chosen one, website folder, name pattern and repeat-alert settings, and the name counter | Stored locally with `chrome.storage.local`. Private saves add nothing | `popup.js`, `options.js`, `background.js` |
| Saved-picture memory | When repeat alerts are on, stores a visual fingerprint, file name, date and download number locally in `chrome.storage.local` for up to 500 saves from normal windows (oldest dropped). The file name is left out for covered saves, when the default name came from the page title, if the user edited the name in the cover or crop dialog, or if the name pattern used the website, page title or original name. No page addresses, never synced, nothing from incognito windows. Cleared by "Forget these" in the popup or removed on Undo | `fingerprint.js`, `offscreen.js`, `background.js`, `popup.js` |
| Whether the user agreed, and was asked | Stored with `chrome.storage.local` | `consent.js` 39, 44 and 46 |

Nothing goes to the developer. There is no analytics code.

### Data types to tick

Both stores ask what the extension "collects". Chrome says data handled only on the device must still be disclosed ([User data FAQ, questions 3 and 4](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), checked 23 December 2026).

| Dashboard box | Tick? | Why |
|---|---|---|
| Website content | **Yes** | Pictures, the page title and the tab snapshot |
| Web history | **Yes** | The FAQ counts addresses the browser deals with as browsing activity. The page's origin is sent to the picture's host |
| User activity | **Yes** | The mouse position |
| Personally identifiable information | No | Not sought or read |
| Authentication information | No | The extension never reads cookies or passwords. The browser attaches cookies to picture requests |
| Personal communications, location, health, financial and payment | No | Not sought or read |

"Web history" is a judgement call. No list of visited pages is kept. Ticking it is the cautious choice, because a form that says less than the code does can get an item removed (FAQ, last question).

The boxes are pictured on [Chrome: privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) and [Edge: publish an extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension), checked 23 December 2026. Match what you see on screen.

### Certifications

In substance they say: user data is not sold or passed to third parties outside the allowed cases, not used for anything unrelated to the single purpose, and not used to judge creditworthiness. **Read them yourself before ticking: you are the one certifying.** What the code does: nothing is sold, and the data is used only to save the picture and help the user find or copy it. The point to think about is "passed to third parties". The site hosting a picture receives the request for it, which may carry the user's cookies for that site and names the site the picture was on. That is how any browser fetches a picture, and it happens only when the user asks to save or copy. We read it as part of the single purpose, but neither store says so in as many words. The rules behind them are in [Chrome policy: Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use) (checked 23 December 2026).

Two related rules. Chrome asks for user data to be sent with modern encryption ([Handling requirements](https://developer.chrome.com/docs/webstore/program-policies/policies), checked 23 December 2026), and a picture on a plain `http` page is still fetched over `http`. Edge wants opt-in agreement inside the extension before data is shared with third parties, and a way to opt out ([Edge policy 1.5.3](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), checked 23 December 2026). The first-run page described below is meant to cover that, and the popup's Turn off button is the way to opt out.

Edge asks for the same kind of answers ([Edge: publish an extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension), checked 23 December 2026).

### Privacy policy

A privacy policy is needed, even for data that is only handled on the device ([User data FAQ, question 14](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq); [Chrome policy: privacy policies](https://developer.chrome.com/docs/webstore/program-policies/privacy); [Edge policy 1.5.2](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), checked 23 December 2026).

URL: `https://pointsave.vercel.app/privacy.html`. It is live.

Before you submit, check that it:

- says everything in the table above, including the cookies, the Referer and the guessed addresses;
- says how the user controls it (remove the extension, or limit its site access) ([Edge policy 1.5.2](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), checked 23 December 2026);
- carries a Limited Use statement on a page that belongs to the extension. Google's example is: "The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements." ([Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use), checked 23 December 2026)

Edge also says the policy should mainly refer to Microsoft Edge and not other browsers ([Edge policy 1.5.2](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), checked 23 December 2026). The Limited Use statement names Chrome. Keep the policy browser-neutral apart from that one sentence, or ask the reviewer if it is queried. Not confirmed that Edge accepts this.

### Agreement before first use

Chrome's policy says an extension that handles user data must disclose it and get consent "prior to installation" ([Disclosure requirements](https://developer.chrome.com/docs/webstore/program-policies/policies), checked 23 December 2026). The FAQ is stricter: "The prominent disclosure and consent must occur within the Product's user interface", and a store description does not count ([User data FAQ, question 10](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), checked 23 December 2026).

Version 0.5.0 does not do this: it starts noting the mouse position as soon as it is installed. **Do not submit 0.5.0.** The code after it has a first-run page (`welcome.html`), which explains what is handled. Nothing runs on any page until the user agrees there, and the popup can turn it off again. Submit a version that has it.

## Could it work with less?

**Verdict: no. As the code stands, no permission and no part of `<all_urls>` can be removed without losing something.** Making `<all_urls>` optional would keep every feature, at the cost of new code.

This comes from reading the code and the docs. No browser was run, so none of the narrower options has been tried.

### Narrower ways to get host access

**1. `activeTab` only, with the script added after the key press.** It gives no install warning, and both the shortcut and the right-click menu grant it ([activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab), checked 23 December 2026). It breaks:

- **Mouse position.** The script records it from mouse events before the key press (`content.js` 9–14). A script added afterwards has none until the mouse moves, so `background.js` 118–120 would say "Move the mouse over the image first". CSS `:hover` could show which element is under the mouse, but not where. The finding and checking code works from coordinates.
- **Right-click.** The `contextmenu` event has already happened. The menu's own `srcUrl` is only given for elements with a `src` ([contextMenus](https://developer.chrome.com/docs/extensions/reference/api/contextMenus), checked 23 December 2026), so backgrounds and covered pictures are lost.
- **Frames.** The grant is for the tab's main origin ([activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)). Pictures in frames from other sites, such as ads and embeds, cannot be reached. A reply on the Chromium extensions list says this is on purpose ([thread](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/bdSVIthv5-Q), checked 23 December 2026).
- **Files on other hosts.** Without host access, the fetch in `offscreen.js` 39 is an ordinary cross-origin request ([network requests](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests)). It sends cookies, so a server that only answers `Access-Control-Allow-Origin: *` is refused ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS/Errors/CORSNotSupportingCredentials), checked 23 December 2026). Many pictures would fail.
- **Referer.** Changing headers needs host access to the address ([declarativeNetRequest](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest), checked 23 December 2026). It would not apply to other hosts.

The snapshot would still work: `captureVisibleTab` accepts `<all_urls>` or `activeTab` ([tabs](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-captureVisibleTab), checked 23 December 2026).

**2. Keep the content script on all sites, but swap `host_permissions` for `activeTab`.** No gain. The script's `matches` cause the same kind of install warning ([declare permissions](https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions), checked 23 December 2026), and files on other hosts, the Referer and calls into other sites' frames are still lost.

**3. Optional `<all_urls>`, switched on by a button.** After the user agrees, everything works as now. It breaks:

- Nothing works straight after install. That is already so, because of the first-run page.
- It needs new code: `permissions.request` from a click on the welcome page ([permissions](https://developer.chrome.com/docs/extensions/reference/api/permissions), checked 23 December 2026).

It must be `<all_urls>`, or `activeTab` has to be added for the snapshot. Stores apply the minimum permission rule to optional permissions too ([User data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)). Not confirmed that it shortens review.

**4. Optional access site by site.** The picture's host and any frame's origin would each need a grant, and they are only known after the script has looked. A request must come from a user action, and it may be too late by then (not tested). It would not suit a one-key save.

**5. `*://*/*` or `https://*/*` instead of `<all_urls>`.** Still broad, so review treats it the same ([review process](https://developer.chrome.com/docs/webstore/review-process), checked 23 December 2026). `captureVisibleTab` would then need `activeTab` as well. Local files would be lost, and with `https://*/*` plain `http` pages too.

### Removing single permissions

| Permission | Install warning | What breaks without it |
|---|---|---|
| `downloads` | Yes: "Manage your downloads" | A download link cannot promise no Save As box, the "Saved Images" folder or a check that the file arrived |
| `offscreen` | None listed | The service worker has no `URL.createObjectURL` ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/URL/createObjectURL_static), checked 23 December 2026) and cannot decode SVG through `Image` |
| `scripting` | None listed | Cannot call into frames as written, register the content script after the user agrees, or add it to tabs already open |
| `storage` | None listed | The record of the agreement, the file type, own folder, website folder and repeat-alert settings, and the local saved-picture fingerprints. The service worker and the content script both read the agreement, and neither can use the extension's `localStorage` |
| `contextMenus` | None listed | The right-click menu items |
| `declarativeNetRequestWithHostAccess` | None listed | Sites that check the Referer refuse the file. The retry from inside the page (`background.js` 195–201) is bound by the site's cross-origin rules, so it does not cover them all. How many sites this affects has not been measured |

Warnings are from the [permissions list](https://developer.chrome.com/docs/extensions/reference/permissions-list) (checked 23 December 2026).

### What to expect from review

Broad host access and sensitive permissions such as `downloads` can make review slower ([review process](https://developer.chrome.com/docs/webstore/review-process), checked 23 December 2026). The justification above is the answer to it.
