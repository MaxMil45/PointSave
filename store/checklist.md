# PointSave: what only the owner can do

In order. Nothing has been submitted. Rules were checked on 23 December 2026. Do not take a dashboard's wording from this page if the screen says something newer.

## Before either store

1. **Privacy page.** The policy is live at `https://pointsave.vercel.app/privacy.html`. Open it and check it loads before you submit. Check its content against [permissions.md](permissions.md#privacy-policy). Chrome wants the Limited Use statement on the homepage or one click from it ([User data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), checked 23 December 2026), so the README, which is the homepage given in the listing, must link to the policy too.
2. **Contact address.** Use an address you are happy to show. Chrome shows the verified contact email with the listing ([set up your account](https://developer.chrome.com/docs/webstore/set-up-account), checked 23 December 2026).
3. **Build the store zip.** From the repository root:

   ```
   node scripts/build-zip.test.mjs
   node scripts/build-zip.mjs
   ```

   Upload `dist/PointSave-<version>.zip` to both stores. It has `manifest.json` at its root, as required ([Chrome: prepare](https://developer.chrome.com/docs/webstore/prepare), checked 23 December 2026).
4. **Try that zip by hand** in Chrome and Edge: unzip it and load it unpacked. Try both shortcuts, the right-click item, the popup buttons and some real adverts. The tests have only been written for Windows. If you can, try a Mac or Linux too, because the stores will offer it there.
5. **Check the first-run page.** The version you submit must explain what it handles and wait for agreement before doing anything on a page. Version 0.5.0 does not. Version 0.6.0 and later do (`welcome.html`). See [permissions.md](permissions.md#agreement-before-first-use).
6. **Look at the pictures** listed below. They are all made.

For the GitHub release, not the stores: `node scripts/build-zip.mjs --folder` writes `dist/PointSave.zip` with a `PointSave` folder inside, so the steps in the README stay true.

Each new upload needs a higher `version` in `manifest.json` ([Chrome: prepare](https://developer.chrome.com/docs/webstore/prepare), checked 23 December 2026).

## Chrome Web Store

1. **Account.** Use a Google account. Turn on 2-Step Verification, which is required before publishing ([policy](https://developer.chrome.com/docs/webstore/program-policies/two-step-verification), checked 23 December 2026).
2. **Register** at the [developer dashboard](https://chrome.google.com/webstore/devconsole). Agree to the terms. There is a **one-time registration fee**, shown on that screen. The account email cannot be changed later ([register](https://developer.chrome.com/docs/webstore/register), checked 23 December 2026).
3. **Account page.** Publisher name: `MaxMil45`. Verify the contact email. A physical address is only needed for items that sell things ([set up your account](https://developer.chrome.com/docs/webstore/set-up-account), checked 23 December 2026). Declare whether you are a trader or not. That is your legal call ([trader rules](https://developer.chrome.com/docs/webstore/program-policies/trader-disclosure), checked 23 December 2026).
4. **Add new item** and upload the zip ([publish](https://developer.chrome.com/docs/webstore/publish), checked 23 December 2026).
5. **Store listing tab.** Paste from [listing.md](listing.md): description, category, language, homepage and support URLs. Upload the icon and at least one screenshot.
6. **Privacy tab.** Paste from [permissions.md](permissions.md): single purpose, each justification, remote code, data boxes, certifications, privacy policy URL.
7. **Distribution tab.** No in-app payments. All regions unless you want fewer. Visibility: **Public**, **Unlisted** (anyone with the link) or **Private** (named testers). All three get the same review ([distribution](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution), checked 23 December 2026).
8. **Test instructions tab** (optional). Paste the reviewer notes from [listing.md](listing.md#notes-for-reviewers).
9. **Submit for review.** You can untick automatic publishing and publish by hand later, within 30 days of approval ([publish](https://developer.chrome.com/docs/webstore/publish), checked 23 December 2026).
10. **Wait.** Most reviews finish within a few days. Some take a few weeks. After three weeks, contact support. A new developer, a new item, access to all sites and sensitive permissions such as `downloads` can all slow it ([review process](https://developer.chrome.com/docs/webstore/review-process), checked 23 December 2026).

## Microsoft Edge Add-ons

1. **Account.** A Microsoft account. You can sign in with GitHub and one is made for you ([register](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/create-dev-account), checked 23 December 2026).
2. **Register** for the Edge programme in [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/public/login). **No registration fee.** Choose an individual account. Publisher display name: `MaxMil45`. Country and account type cannot be changed later ([register](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/create-dev-account), checked 23 December 2026).
3. **Wait** for the confirmation email.
4. **Create new extension** and upload the same zip. The steps from here are in [publish an extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension) (checked 23 December 2026).
5. **Availability.** Visibility: **Public** or **Hidden** (link only). Markets: all by default.
6. **Properties.** Category, website, support URL. Mature content: no.
7. **Privacy.** Same answers as Chrome, from [permissions.md](permissions.md).
8. **Store listings.** Description, logo (required), screenshots, search terms, from [listing.md](listing.md). Do not mention other browsers ([policy 1.1.2](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), checked 23 December 2026).
9. **Publish**, with the reviewer notes in "Notes for certification".
10. **Wait.** Certification can take up to seven business days ([publish an extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension), checked 23 December 2026).

## Pictures needed

| Picture | Store | Exact size | Needed? | State |
|---|---|---|---|---|
| Icon in the zip | Both | 128 × 128 PNG | Required | **Have**: `extension/icons/128.png`. See the note below |
| Small icons | Both | 16, 32 and 48 square | Used by the browser | **Have** |
| Screenshots | Chrome | 1280 × 800 (or 640 × 400), 1 to 5 | At least 1 required | **Have**: [five](#screenshots) |
| Small promo tile | Chrome | 440 × 280 PNG or JPEG | Optional. Items without one are shown after items with one | **Have**: `store/pictures/small-tile-440x280.png` |
| Marquee | Chrome | 1400 × 560 PNG or JPEG | Optional | **Have**: `store/pictures/large-tile-1400x560.png` |
| Extension logo | Edge | Square. 300 × 300 recommended, 128 × 128 minimum | Required | **Have**: `store/pictures/logo-300.png` |
| Screenshots | Edge | 1280 × 800 (or 640 × 480), up to 6 | Optional | **Have**: [five](#screenshots) |
| Small promotional tile | Edge | 440 × 280 | Optional | **Have**: the same small tile |
| Large promotional tile | Edge | 1400 × 560 PNG | Optional | **Have**: the same large tile |

Sources: [Chrome: images](https://developer.chrome.com/docs/webstore/images) and [Edge: publish an extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension), checked 23 December 2026.

**Icon note.** Chrome asks for about 96 × 96 of art with 16 clear pixels on each side. The visible art in `128.png` is 116 × 116, with 6 clear pixels each side. It may look larger than its neighbours. Not confirmed that a reviewer would mind.

`docs/saved.png` and `docs/blurry.png` are 1827 × 1053 and `docs/banner.png` is 1920 × 600. None fits a store slot as it is.

### Screenshots

In `store/screenshots`. At 1280 × 800, so one set fits both stores. Full bleed, square corners, not blurred or stretched, little added text. Use made-up pages, not other people's sites or pictures. Show no user numbers, ratings or prices.

1. `1-saved.png`: a picture saved at full size, with the "Saved" message.
2. `2-low-quality.png`: the "Low quality. Save anyway?" warning.
3. `3-right-click-chrome.png` or `3-right-click-edge.png`: the menu with "Save image as PNG".
4. `4-popup-chrome.png` or `4-popup-edge.png`: the toolbar popup.
5. `5-hidden-behind-a-layer.png`: a background picture under an invisible layer, saved.

1, 2 and 5 show no browser parts, so both stores can use them. The mouse pointer in those three is drawn in, because the browser leaves it out of a page capture. Everything else is as it appeared.

If the messages or popup change, take them again: `cd test`, then `node screenshots.mjs chrome` and `node screenshots.mjs edge`. Look at each one before uploading.

For the Edge listing, take them in Edge and keep other browsers' names and buttons out of shot.

## After approval

Add the two store links to the README and the website.
