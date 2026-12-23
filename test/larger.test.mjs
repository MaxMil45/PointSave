// Checks the address guesses. Usage: node larger.test.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
const larger = new Function(fs.readFileSync(new URL('../extension/larger.js', import.meta.url), 'utf8') + ';return larger')();
const has = (from, to) => assert.ok(larger(from).includes(to), `${from}\n  gave ${JSON.stringify(larger(from))}\n  wanted ${to}`);
has('https://site.com/wp/photo-300x200.jpg', 'https://site.com/wp/photo.jpg');
has('https://site.com/a.jpg?id=7&w=300&q=60', 'https://site.com/a.jpg?id=7');
has('https://site.com/_next/image?url=%2Fpics%2Fa.png&w=640&q=75', 'https://site.com/pics/a.png');
has('https://site.com/cdn-cgi/image/width=300,quality=70/https://cdn.site.com/a.png', 'https://cdn.site.com/a.png');
has('https://i0.wp.com/blog.com/a.jpg?resize=300%2C200', 'https://blog.com/a.jpg');
has('https://pbs.twimg.com/media/AbC?format=jpg&name=small', 'https://pbs.twimg.com/media/AbC?format=jpg&name=orig');
has('https://i.pinimg.com/236x/aa/bb/cc/x.jpg', 'https://i.pinimg.com/originals/aa/bb/cc/x.jpg');
has('https://preview.redd.it/some-title-v0-abc123.jpg?width=640&auto=webp&s=1f', 'https://i.redd.it/abc123.jpg');
has('https://lh3.googleusercontent.com/xyz=w300-h200-no', 'https://lh3.googleusercontent.com/xyz=s0');
has('https://1.bp.blogspot.com/-a/b/c/s320/pic.jpg', 'https://1.bp.blogspot.com/-a/b/c/s0/pic.jpg');
has('https://i.ytimg.com/vi/ID/hqdefault.jpg?sqp=1', 'https://i.ytimg.com/vi/ID/maxresdefault.jpg');
has('https://m.media-amazon.com/images/I/71abc._AC_SX300_.jpg', 'https://m.media-amazon.com/images/I/71abc.jpg');
has('https://live.staticflickr.com/65535/123_abcdef_m.jpg', 'https://live.staticflickr.com/65535/123_abcdef_b.jpg');
has('https://shop.com/cdn/shop/products/shirt_300x300.jpg?v=1', 'https://shop.com/cdn/shop/products/shirt.jpg?v=1');
has('https://res.cloudinary.com/demo/image/upload/w_300,c_fill/v1/cat.jpg', 'https://res.cloudinary.com/demo/image/upload/v1/cat.jpg');
has('https://wallpapers.com/images/thumbnail/some-picture.webp', 'https://wallpapers.com/images/hd/some-picture.webp');
// Nothing to try: signed, plain or not a web address.
for (const u of ['https://site.com/a.jpg?w=300&sig=abc', 'https://site.com/a.jpg', 'data:image/png;base64,AA', undefined, 'not a url'])
  assert.deepEqual(larger(u), [], String(u));
console.log('address guesses ok');
