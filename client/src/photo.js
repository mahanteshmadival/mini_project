// Photo helpers shared by the report form and the phone page
export const isPhoto = (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(f.name); // some phones give an empty type

// Phone photos are 3-12 MB. Shrink to at most 1600 px (about 150-400 KB): faster upload, far less memory on the phone,
// and small enough to keep a copy in sessionStorage so a page reload does not lose the photo.
export async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.8));
    if (blob) return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
  } catch { /* a format the browser cannot decode: send the original */ }
  return file.type ? file : new File([file], file.name, { type: 'image/jpeg' });
}
export const toDataUrl = (f) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => res(null); r.readAsDataURL(f); });
export const fromDataUrl = async (u) => { const b = await (await fetch(u)).blob(); return new File([b], 'photo.jpg', { type: b.type || 'image/jpeg' }); };
