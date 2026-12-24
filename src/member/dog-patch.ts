import { qrPath } from "../lib/qr";

const W = 900, H = 1200, QR = 720;

/** The patch as a print shop needs it: a red band, the code and four words, 3 by 4 inches. */
export function patchSvg(url: string): string {
  const { size, d } = qrPath(url, "Q");
  const words = (y: number, px: number, fill: string, s: string) =>
    `<text x="${W / 2}" y="${y}" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="${px}" text-anchor="middle" fill="${fill}">${s}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="3in" height="4in" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#FFFFFF"/><rect width="${W}" height="230" fill="#DB0000"/>`
    + words(98, 74, "#FFFFFF", "IN CASE OF") + words(186, 86, "#FFFFFF", "EMERGENCY")
    + `<g transform="translate(${(W - QR) / 2} 250) scale(${QR / size})" shape-rendering="crispEdges"><path d="${d}" fill="#000000"/></g>`
    + words(1110, 150, "#0D0D0D", "SCAN ME") + "</svg>";
}

function save(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export const savePatchSvg = (url: string): void => save("service-dog-patch.svg", new Blob([patchSvg(url)], { type: "image/svg+xml" }));
/** The same picture as a PNG, 600 dots an inch. */
export async function savePatchPng(url: string): Promise<void> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(patchSvg(url))}`;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = W * 2;
  c.height = H * 2;
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((done) => c.toBlob(done, "image/png"));
  if (!blob) throw new Error("no picture");
  save("service-dog-patch.png", blob);
}
