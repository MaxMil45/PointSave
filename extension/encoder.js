// PNG encoding in a worker: the browser delays the same work in a hidden page by about a second.
onmessage = async ({ data: { id, pic } }) => {
  try {
    const c = new OffscreenCanvas(pic.width, pic.height);
    c.getContext('2d').drawImage(pic, 0, 0);
    postMessage({ id, blob: await c.convertToBlob({ type: 'image/png' }) });
  } catch { postMessage({ id, blob: null }); }
  pic.close();
};
