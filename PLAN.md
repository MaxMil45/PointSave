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

## Live test, 26 December 2026 (version 0.6.0)

Up to 5 pictures a page. Which pictures counted was written down before any save was tried, and every saved file was compared by eye with what was on screen.

| | Chrome | Edge |
|---|---|---|
| Counted before the test | 90 | 91 |
| Gone or covered when the page was opened again, so not tried | 14 | 8 |
| Tried | 76 | 83 |
| Saved, the right picture | 70 | 78 |
| Saved, the wrong picture | 0 | 0 |
| Rightly not saved automatically | 5 | 5 |
| Not saved, but could have been | 1 | 0 |

- Rightly not saved, in each browser: 4 on Steam, which puts a panel or a video over the picture when the mouse is on it, and 1 small GitHub picture stretched to fill a bigger space.
- Could have been saved: a NASA picture under shading and a headline. PointSave found the right file but wasn't sure. Edge saved the same picture in this run, so it is close to the line.
- Not tried: Amazon, DeviantArt, Mastodon and GitHub show different pictures on each visit, and a few were covered the second time.
- Left out before the test: 367 pictures in Chrome and 366 in Edge. In Chrome 177 were covered by something else, often a cookie notice or a login, 156 were over the limit of 5 a page and 34 were invisible or empty. In Edge it was 152, 180 and 34. Pinterest, CNN, Flickr, the Guardian, YouTube and weather-forecast.com had nothing left to try, and Speedtest showed no pictures. Unsplash, ArtStation, eBay and Allrecipes refused the automated browser.

After that run, the notice for a picture PointSave isn't sure about was reworded to say why, and what a screenshot would include. How pictures are chosen did not change. Steam, NASA and five other sites were then tried again: in each browser 30 counted, 29 tried, 24 saved and all right, 4 rightly not saved (Steam) and 1 that could have been (the same NASA picture, this time in Edge too). These repeats are not added to the table.

Limits: one day, one laptop, one screen size, signed out, no real ads. The pictures are the first ones on each page, not a random choice, and both browsers saw mostly the same ones. This can't be compared directly with the older test below, which counted differently.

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
