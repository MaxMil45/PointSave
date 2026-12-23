# PointSave: plan

**Goal:** point at an image, press Alt+S (or right-click > "Save image as PNG"), get a PNG. No dialogs, no HTML files, no opened ads.

| What goes wrong today | What this does |
|---|---|
| Saved file is HTML | Every file must decode as an image before it is saved; web pages are rejected |
| Get WebP/AVIF/JPG, want PNG | Converts to PNG at full size. PNGs are kept byte for byte. Animations keep their format |
| Bombarded by dialogs, pop-ups, ad pages | Never clicks the page, no Save As, one folder: Downloads/Saved Images |
| Right-click misses the image (overlay, background, ad frame) | Looks through everything under the pointer, in every frame, and tries each picture until one matches the screen |
| Tiny or blurry copy | Tries larger versions the page lists, and likely addresses for bigger ones. Warns if the file is smaller than its space on screen, or is a small picture that was stretched |
| Wrong image (rotating ads) | Compares the file with a snapshot of the screen; asks if they differ |
| Site refuses (hotlink protection) | Sends the page as referrer, then retries from inside the page |
| Nothing retrievable (video, protected canvas) | Says so and offers a screenshot, labelled as one |

**Build order:** snapshot check, find, fetch, convert, save, message, then automated tests in Chrome and Edge.

## Live test, 23 December 2026

199 pictures on 24 real sites, in Chrome and Edge: 171 saved, 28 not saved automatically.

- 19 of the 28 had something else on screen: a cookie notice, a hover panel or a protected video.
- 4 were small previews on wallpapers.com. Fixed afterwards: a rerun saved 12 of 12.
- The other 5 were asked about instead of saved: two small, shaded NASA pictures, one nearly black wallpaper, one low-resolution preview and one error-page background.
- 1 of the 171 was the wrong thing: a play button instead of the video's thumbnail. Fixed afterwards, with a test.

## Known limits

- If the browser is set to ask where to save each file, it will still ask. Extensions can't override that.
- Pictures stretched less than about 3x often aren't recognised as stretched.
- Rotated pictures can't be confirmed, so it asks first.
- Browser pages and the extension stores are off limits to all extensions.

**Later:** a test with 50 ads (few ads load in an automated browser), more site rules.
