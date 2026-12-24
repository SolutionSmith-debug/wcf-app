import qrcode from "qrcode-generator";

/** A QR code as one SVG path of black squares, with the four squares of quiet zone scanners need. "Q" still reads with a quarter of it worn away. */
export function qrPath(text: string, level: "M" | "Q" = "M"): { size: number; d: string } {
  const q = qrcode(0, level);
  q.addData(text, "Byte");
  q.make();
  const n = q.getModuleCount();
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
  return { size: n + 8, d };
}
