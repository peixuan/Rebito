import type { Locator } from "@playwright/test";

/** Sample the displayed image. WebGL can clear its drawing buffer after compositing. */
export async function centerPixel(canvas: Locator) {
  const image = await canvas.screenshot();
  return canvas.page().evaluate(async (bytes) => {
    const bitmap = await createImageBitmap(
      new Blob([new Uint8Array(bytes)], { type: "image/png" }),
    );
    const context = new OffscreenCanvas(1, 1).getContext("2d");
    if (!context) throw new Error("Missing screenshot reader");
    context.drawImage(
      bitmap,
      Math.floor(bitmap.width / 2),
      Math.floor(bitmap.height / 2),
      1,
      1,
      0,
      0,
      1,
      1,
    );
    bitmap.close();
    return [...context.getImageData(0, 0, 1, 1).data];
  }, Array.from(image));
}
