/** Turn a pasted/dropped image file into a data URL, shrinking very large images so the database stays light. */
const MAX_WIDTH = 1600, MAX_BYTES = 6 * 1024 * 1024;

export async function imageToDataUrl(file: File): Promise<string | null> {
  const raw: string = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = rej; r.readAsDataURL(file); });
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') return raw.length <= MAX_BYTES ? raw : null; // keep animation / vectors as they are
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = raw; });
  const scale = Math.min(1, MAX_WIDTH / img.naturalWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale); canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const out = canvas.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.9);
  return out.length <= MAX_BYTES ? out : null;
}
