// Map image layer. Never interactive (pointer-events:none in CSS).
export function createMapLayer(worldEl) {
  const img = document.createElement('img');
  img.id = 'mapImg';
  img.draggable = false;
  worldEl.appendChild(img);
  let shown = null;
  return {
    setImage({ b64, w, h }) {
      if (b64 !== shown) img.src = shown = b64; // the same one again would be read anew, all millions of its pixels
      worldEl.style.width = `${w}px`;
      worldEl.style.height = `${h}px`;
    },
    clear() {
      img.removeAttribute('src');
      shown = null;
      worldEl.style.width = worldEl.style.height = '0px';
    },
  };
}
