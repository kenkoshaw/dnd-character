// Image downscale + re-encode for Firebase-friendly base64 payloads.
export const MAX_SOURCE_BYTES = 8 * 1024 * 1024;

export function fitDimensions(w, h, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(w, h));
  return { w: Math.round(w * scale), h: Math.round(h * scale) };
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not load image — file may be corrupt or unsupported.'));
    };
    img.src = url;
  });
}

function encode(img, maxSide, type, quality, background = '#fff') {
  // img: an <img> (naturalWidth) or a <canvas> (width), e.g. a cropped room
  const { w, h } = fitDimensions(img.naturalWidth ?? img.width, img.naturalHeight ?? img.height, maxSide);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d');
  if (type === 'image/jpeg') { // JPEG has no alpha; canvas flattens to black by default
    g.fillStyle = background;
    g.fillRect(0, 0, w, h);
  }
  g.drawImage(img, 0, 0, w, h);
  return { b64: canvas.toDataURL(type, quality), w, h };
}

// Map: JPEG, retry at lower quality/size until base64 ≤ ~2.8M chars (~2 MB binary).
export async function processMapImage(file) {
  if (file.size > MAX_SOURCE_BYTES) throw new Error('Image larger than 8 MB — please resize it first.');
  return compressMap(await loadImage(file));
}

// A room cropped from a bigger picture (a canvas) gets the same treatment.
export async function processMapCanvas(canvas) {
  return compressMap(canvas);
}

function compressMap(src) {
  const out = compress(src, [[3000, 0.85], [3000, 0.7], [2048, 0.7], [1600, 0.6]], 2_800_000);
  if (!out) throw new Error('Could not compress map under 2 MB.');
  return out;
}

// The first [longest side, quality] that fits in `limit` characters, or null.
function compress(src, attempts, limit, background) {
  for (const [maxSide, q] of attempts) {
    const out = encode(src, maxSide, 'image/jpeg', q, background);
    if (out.b64.length <= limit) return out;
  }
  return null;
}

// A handout's picture for the whole screen, with a small one for the DM's list.
// See-through parts take the colour of the dark screen it is shown on.
export async function processHandoutImage(file) {
  if (file.size > MAX_SOURCE_BYTES) throw new Error('Image larger than 8 MB — please resize it first.');
  const img = await loadImage(file);
  const out = compress(img, [[1600, 0.85], [1600, 0.7], [1200, 0.7], [1000, 0.6]], 1_200_000, '#14141a');
  if (!out) throw new Error('Could not make this picture small enough. Try another one.');
  return { image: out.b64, thumb: encode(img, 120, 'image/jpeg', 0.7, '#14141a').b64 };
}

// The pixels of a stored map ({b64, w, h}), at most maxSide long, for the finder (mapFinder.js).
// → { data, width, height, scale: its pixels per pixel of the map }
export async function mapPixels(image, maxSide) {
  const img = new Image();
  img.src = image.b64;
  await img.decode();
  const scale = Math.min(1, maxSide / Math.max(image.w, image.h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(image.w * scale); canvas.height = Math.floor(image.h * scale);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, 0, 0, image.w * scale, image.h * scale);
  const { data, width, height } = g.getImageData(0, 0, canvas.width, canvas.height);
  return { data, width, height, scale };
}
