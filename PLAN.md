# PointSave: plan

**Goal:** point at an image, press Alt+S (or right-click > "Save image as PNG"), get a PNG. No dialogs, no HTML files, no opened ads.

| What goes wrong today | What this does |
|---|---|
| Saved file is HTML | Every file must decode as an image before it is saved; web pages are rejected |
| Get WebP/AVIF/JPG, want PNG | Converts to PNG at full size. PNGs are kept byte for byte. Animations keep their format |
| Bombarded by dialogs, pop-ups, ad pages | Never clicks the page, no Save As, Downloads/Saved Images or a folder of the user's own in Downloads, with optional website subfolders |
| Right-click misses the image (overlay, background, ad frame) | Looks through everything under the pointer, in every frame, and tries each picture until one matches the screen |
| Tiny or blurry copy | Tries larger versions the page lists, and likely addresses for bigger ones. Warns if the file is smaller than its space on screen, or is a small picture that was stretched |
| Wrong image (rotating ads, or the banner behind a logo) | Compares the file with a snapshot of the screen; offers up to three previews if they differ. A picture further down only counts if it is what shows at the mouse |
| Turned, moving or partly covered picture | Turns the snapshot back, follows the movement, or checks only the parts that show |
| Icon on a sheet of many | Cuts out just that icon |
| Site refuses (hotlink protection) | Sends the page as referrer, then retries from inside the page |
| Nothing retrievable (video, protected canvas) | Says so and offers a screenshot, labelled as one |

**Build order:** snapshot check, find, fetch, convert, save, message, then automated tests in Chrome and Edge.

## Live test, 23 December 2026 (version 0.5.0)

200 pictures on 24 real sites, in Chrome and Edge: 176 saved, 24 not saved automatically. Every saved file was compared by eye with what was on screen, and none was the wrong picture.

- Steam (12) plays a trailer or shows a panel when the mouse is over a picture, so no picture file matches. A screenshot is offered.
- Flickr (5), YouTube (2) and the Guardian (1) were behind a cookie notice.
- The other 4: one NASA picture and one DeviantArt picture under shading or text, one nearly invisible Open Library icon, and one eBay banner that only exists in low resolution.

## Ads

Ad networks don't serve ads to an automated browser, so the test pages include 50 made-up ads: 10 standard sizes, each built five ways ad networks use (nested frames from other sites, click layers, late loading, shrunk to fit). Real ads still need trying by hand.

## Known limits

- If the browser is set to ask where to save each file, it will still ask. Extensions can't override that.
- Pictures stretched less than about 3x often aren't recognised as stretched, and a very soft photo can be mistaken for a stretched one.
- It asks first when it can't confirm: plain pictures under heavy shading, and pictures that are almost completely covered.
- Pictures tilted in 3D are not turned back.
- Browser pages and the extension stores are off limits to all extensions.
