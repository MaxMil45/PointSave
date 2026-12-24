// Image encoding in a worker: the browser delays the same work in a hidden page by about a second.
onmessage = async ({ data: { id, pic, type } }) => {
  try {
    const c = new OffscreenCanvas(pic.width, pic.height);
    const g = c.getContext('2d');
    if (type === 'image/jpeg') {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, pic.width, pic.height);
    }
    g.drawImage(pic, 0, 0);
    postMessage({ id, blob: await c.convertToBlob({ type, quality: 0.92 }) });
  } catch { postMessage({ id, blob: null }); }
  pic.close();
};
