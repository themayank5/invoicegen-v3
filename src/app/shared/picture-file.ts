/** Reads a logo or signature and shrinks it (longest side 500 px), so it stays small in the browser and in every invoice. */
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_SIDE = 500;

export function readPicture(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\//i.test(file.type || '')) return reject(new Error('Please choose an image file (PNG, JPG, WebP or GIF).'));
    if (file.size > MAX_BYTES) return reject(new Error('That image is larger than 10 MB. Please choose a smaller one.'));
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth || 1, image.naturalHeight || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((image.naturalWidth || MAX_SIDE) * scale));
        canvas.height = Math.max(1, Math.round((image.naturalHeight || MAX_SIDE) * scale));
        canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(/png|gif|webp|svg/i.test(file.type) ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.88));
      } catch {
        reject(new Error('Could not process that image.'));
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That file could not be read as an image.'));
    };
    image.src = url;
  });
}
