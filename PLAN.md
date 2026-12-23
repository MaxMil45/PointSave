# PointSave: plan

**Goal:** point at an image, press Alt+S (or right-click > "Save image as PNG"), get a PNG. No dialogs, no HTML files, no opened ads.

| What goes wrong today | What this does |
|---|---|
| Saved file is HTML | Every file must decode as an image before it is saved; web pages are rejected |
| Get WebP/AVIF/JPG, want PNG | Converts to PNG at full size. PNGs are kept byte for byte. Animations keep their format |
| Bombarded by dialogs, pop-ups, ad pages | Never clicks the page, no Save As, one folder: Downloads/Saved Images |
| Right-click misses the image (overlay, background, ad frame) | Looks through everything under the pointer, in every frame, and tries each picture until one matches the screen |
| Tiny or blurry copy | Tries larger versions the page lists, and likely addresses for bigger ones. Warns if the file is smaller than its space on screen, or is a small picture that was stretched |
| Wrong image (rotating ads, or the banner behind a logo) | Compares the file with a snapshot of the screen; asks if they differ. A picture further down only counts if it is what shows at the mouse |
| Site refuses (hotlink protection) | Sends the page as referrer, then retries from inside the page |
| Nothing retrievable (video, protected canvas) | Says so and offers a screenshot, labelled as one |

**Build order:** snapshot check, find, fetch, convert, save, message, then automated tests in Chrome and Edge.

## Live test, 23 December 2026 (version 0.4.0)

199 pictures on 24 real sites, in Chrome and Edge: 174 saved, 25 not saved automatically. Every saved file was compared by eye with what was on screen, and none was the wrong picture.

- 20 of the 25 had something else on screen: a cookie notice, a hover panel or a protected video.
- The other 5 were asked about: two small, shaded NASA pictures, one nearly black wallpaper, one low-resolution preview and one error-page background.

## Known limits

- If the browser is set to ask where to save each file, it will still ask. Extensions can't override that.
- Pictures stretched less than about 3x often aren't recognised as stretched, and a very soft photo can be mistaken for a stretched one.
- It asks first when it can't confirm: rotated pictures, moving strips, pictures almost hidden by a header, plain pictures under shading, and single icons from a sheet.
- Icons drawn with a CSS mask aren't found.
- Browser pages and the extension stores are off limits to all extensions.

**Later:** a test with 50 ads (few ads load in an automated browser), more site rules.
