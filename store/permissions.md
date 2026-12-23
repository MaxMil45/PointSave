# PointSave: permissions and privacy answers

Paste the boxed text into the Chrome Web Store "Privacy practices" tab and the Partner Center "Privacy" page.

Links were checked on 23 December 2026. Line numbers are for version 0.5.0 (commit `60f77f4`). Check them again if `extension/` changes.

Both stores ask for a reason for each permission and reject ones that are not needed ([Chrome: privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy), [Chrome policy: use of permissions](https://developer.chrome.com/docs/webstore/program-policies/permissions), [Edge policy 1.6](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), checked 23 December 2026). Neither privacy page gives a length limit for these boxes. That is not confirmed.

## Single purpose

Use the statement in [listing.md](listing.md#single-purpose-statement-both-stores).

## Justification for each permission

### downloads

```text
PointSave's job is to save a file. It uses downloads to save the chosen picture into a "Saved Images" folder without a Save As box, to check that the whole file arrived, and to open the Downloads folder from the toolbar popup. It only looks up the download it has just started.
```

### offscreen

```text
A hidden extension page does image work that a service worker cannot do: it opens pictures, including SVG, compares them with a snapshot of the tab, converts them to PNG in a worker, and makes the blob address that is then downloaded. It shows nothing and loads no web page.
```

### scripting

```text
Runs the extension's own packaged script in the tab. When the user saves, it reads where the mouse is, finds the picture under it in each frame, shows the result message and, if a site only gives a picture to its own page, reads it from there. After install or update it also adds the script to tabs that are already open. No remote code is run.
```

### storage

```text
Stores one setting: whether to save as PNG or keep the site's original file type.
```

### contextMenus

```text
Adds one right-click item, "Save image as PNG". It appears on page areas, links and frames as well as images, because many pictures are backgrounds or sit under other layers.
```

### declarativeNetRequestWithHostAccess

```text
Many sites refuse to serve a picture unless the request says which site it came from. While fetching a picture the user asked to save, PointSave adds a temporary session rule that sets the Referer header to the origin of the page the picture was on. The rule only matches requests made by this extension to the hosts of that picture, and is removed when the fetch ends. Nothing is blocked or redirected, and the user's own browsing is not changed.
```

### Host access: `<all_urls>`

```text
The user can point at a picture on any website, including inside frames from other sites, and the file is often hosted on another domain again. None of these are known in advance. Access to all URLs is needed (1) for the content script that notes the mouse position before the shortcut is pressed and finds the picture, including in cross-origin frames; (2) to download the picture and larger copies from whichever host has them; (3) to take a snapshot of the visible tab, used to check that the file is the picture on screen; (4) to set the Referer on those downloads. Files are fetched only when the user asks to save. Nothing is sent to the developer.
```

## Where each one is used

| Permission | Lines |
|---|---|
| `downloads` | `background.js` 220 and 223 (`downloads.download`, `downloads.search`); `popup.js` 9 (`showDefaultFolder`) |
| `offscreen` | `background.js` 27–28 (`hasDocument`, `createDocument`). The page needs `document`, `Image`, `URL.createObjectURL` and a worker: `offscreen.js` 9, 48–49, 204, 212 |
| `scripting` | `background.js` 10, 18–21, 76–77, 111–113 (`executeScript`) |
| `storage` | `background.js` 140; `popup.js` 2 and 5 |
| `contextMenus` | `background.js` 6–7 and 13 |
| `declarativeNetRequestWithHostAccess` | `background.js` 43–44 (clears leftover rules), 50–55 (adds and removes the Referer rule) |
| `host_permissions: <all_urls>` | `manifest.json` 9. Used by `background.js` 9–10 (finding and injecting open tabs), 35 (`captureVisibleTab`), 149–150 (tab title and address), and `offscreen.js` 39 (fetching the files) |
| `content_scripts` on `<all_urls>` | `manifest.json` 11–14. `content.js` 6–11 (mouse position), 412–418 (reading from inside the page) |

No permission is needed for the keyboard shortcut, the toolbar button, opening settings tabs (`popup.js` 10–11) or `chrome.dom` (`content.js` 14).

## Remote code

Answer: **No, I am not using remote code.**

```text
All code is inside the package. There is no eval, new Function, dynamic import or script loaded from the web. The extension downloads pictures only, and treats them as data.
```

Manifest V3 requires all logic to be in the package. Fetching things such as images is allowed ([Chrome policy: Manifest V3](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements), [Edge: publish an extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension), checked 23 December 2026).

## Data use

### What the code does with data

| Data | What happens | Where |
|---|---|---|
| Mouse position | Noted in every frame as the mouse moves. Kept in memory. Read when the user saves | `content.js` 6–11 |
| Picture addresses and page details | Read from the page when the user saves | `content.js`, `describe` and `imgUrls` |
| Snapshot of the visible tab | Taken when the user saves, to check the file. Not stored or sent. Part of it can be saved as a file, but only if the user chooses "Save screenshot" | `background.js` 31–38; `offscreen.js` 363–374 |
| Requests for pictures | Sent to the sites that host them, **with the user's cookies for those sites** | `offscreen.js` 39 |
| Guessed addresses of bigger copies | Also requested, so a site may see requests for files the page did not load | `larger.js`; `offscreen.js` 293 |
| Origin of the page | Sent as the Referer to those hosts | `background.js` 47–53 |
| File name | From the picture's description or the page title | `offscreen.js` 195–201 |
| File type setting | Stored with `chrome.storage.local` | `popup.js` 5 |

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

Not confirmed: the exact box names. The official pages do not list them. The names above are the ones the dashboard has been reported to use. Match what you see on screen.

### Certifications

Tick all of them. In substance they say: user data is not sold or passed to third parties outside the allowed cases, not used for anything unrelated to the single purpose, and not used to judge creditworthiness. All three are true of the code. The exact wording is not confirmed. The rules behind them are in [Chrome policy: Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use) (checked 23 December 2026).

Edge asks for the same kind of answers ([Edge: publish an extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension), checked 23 December 2026).

### Privacy policy

A privacy policy is needed, even though data stays on the device ([User data FAQ, question 14](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq); [Chrome policy: privacy policies](https://developer.chrome.com/docs/webstore/program-policies/privacy); [Edge policy 1.5.2](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), checked 23 December 2026).

URL: `https://maxmil45.github.io/PointSave/privacy.html`. **Not live yet.**

Before publishing it, check that it:

- says everything in the table above, including the cookies, the Referer and the guessed addresses;
- says how the user controls it (remove the extension, or limit its site access) ([Edge policy 1.5.2](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), checked 23 December 2026);
- carries a Limited Use statement on a page that belongs to the extension. Google's example is: "The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements." ([Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use), checked 23 December 2026)

Edge also says the policy should mainly refer to Microsoft Edge and not other browsers ([Edge policy 1.5.2](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), checked 23 December 2026). The Limited Use statement names Chrome. Keep the policy browser-neutral apart from that one sentence, or ask the reviewer if it is queried. Not confirmed that Edge accepts this.

### One open risk

Chrome's policy says an extension that handles user data must disclose it and get consent "prior to installation" ([Disclosure requirements](https://developer.chrome.com/docs/webstore/program-policies/policies), checked 23 December 2026). The listing text does the disclosing. An older FAQ answer (question 10) says the disclosure and consent must be inside the extension itself. PointSave has no first-run notice. Not confirmed which a reviewer will apply. If rejected on this point, add a short first-run notice.

## Could it work with less?

**Verdict: no. As the code stands, no permission and no part of `<all_urls>` can be removed without losing something.** The one narrower design that keeps every feature is to make `<all_urls>` optional. It costs an extra "turn on" step and new code.

This comes from reading the code and the docs. No browser was run, so none of the narrower options has been tried.

### Narrower ways to get host access

**1. `activeTab` only, with the script added after the key press.** It gives no install warning, and both the shortcut and the right-click menu grant it ([activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab), checked 23 December 2026). It breaks:

- **Mouse position.** The script records it from mouse events before the key press (`content.js` 6–11). A script added afterwards has none until the mouse moves, so `background.js` 119–121 would say "Move the mouse over the image first". CSS `:hover` could show which element is under the mouse, but not where. The finding and checking code works from coordinates.
- **Right-click.** The `contextmenu` event has already happened. The menu's own `srcUrl` is only given for elements with a `src` ([contextMenus](https://developer.chrome.com/docs/extensions/reference/api/contextMenus), checked 23 December 2026), so backgrounds and covered pictures are lost.
- **Frames.** The grant is for the tab's main origin ([activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)). Pictures in frames from other sites, such as ads and embeds, cannot be reached. A reply on the Chromium extensions list says this is on purpose ([thread](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/bdSVIthv5-Q), checked 23 December 2026).
- **Files on other hosts.** Without host access, the fetch in `offscreen.js` 39 is an ordinary cross-origin request ([network requests](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests)). It sends cookies, so a server that only answers `Access-Control-Allow-Origin: *` is refused ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS/Errors/CORSNotSupportingCredentials), checked 23 December 2026). Many pictures would fail.
- **Referer.** Changing headers needs host access to the address ([declarativeNetRequest](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest), checked 23 December 2026). It would not apply to other hosts.

The snapshot would still work: `captureVisibleTab` accepts `<all_urls>` or `activeTab` ([tabs](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-captureVisibleTab), checked 23 December 2026).

**2. Keep the content script on all sites, but swap `host_permissions` for `activeTab`.** No gain. The script's `matches` cause the same kind of install warning ([declare permissions](https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions), checked 23 December 2026), and files on other hosts, the Referer and calls into other sites' frames are still lost.

**3. Optional `<all_urls>`, switched on by a button.** After the user agrees, everything works as now. It breaks:

- Nothing works straight after install.
- It needs new code: a button or welcome page, `permissions.request` from a click ([permissions](https://developer.chrome.com/docs/extensions/reference/api/permissions), checked 23 December 2026), and registering the content script at run time.

It must be `<all_urls>`, or `activeTab` has to be added for the snapshot. Stores apply the minimum permission rule to optional permissions too ([User data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)). Not confirmed that it shortens review.

**4. Optional access site by site.** The picture's host and any frame's origin would each need a grant, and they are only known after the script has looked. A request must come from a user action, and it may be too late by then (not tested). It would not suit a one-key save.

**5. `*://*/*` or `https://*/*` instead of `<all_urls>`.** Still broad, so review treats it the same ([review process](https://developer.chrome.com/docs/webstore/review-process), checked 23 December 2026). `captureVisibleTab` would then need `activeTab` as well. Local files would be lost, and with `https://*/*` plain `http` pages too.

### Removing single permissions

| Permission | Install warning | What breaks without it |
|---|---|---|
| `downloads` | Yes: "Manage your downloads" | A download link cannot promise no Save As box, the "Saved Images" folder or a check that the file arrived |
| `offscreen` | None listed | The service worker has no `URL.createObjectURL` ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/URL/createObjectURL_static), checked 23 December 2026) and cannot decode SVG through `Image` |
| `scripting` | None listed | Cannot call into frames as written, or add the script to tabs already open |
| `storage` | None listed | The file type setting. See below |
| `contextMenus` | None listed | The right-click item |
| `declarativeNetRequestWithHostAccess` | None listed | Sites that check the Referer refuse the file. The retry from inside the page (`background.js` 196–202) is bound by the site's cross-origin rules, so it does not cover them all. How many sites this affects has not been measured |

Warnings are from the [permissions list](https://developer.chrome.com/docs/extensions/reference/permissions-list) (checked 23 December 2026).

`storage` is the only one a small code change could replace with no loss of features: the popup and the hidden page could share `localStorage`. It is not worth it. It shows no warning, and anyone's saved setting would reset.

### What to expect from review

Broad host access and sensitive permissions such as `downloads` can make review slower ([review process](https://developer.chrome.com/docs/webstore/review-process), checked 23 December 2026). The justification above is the answer to it.
