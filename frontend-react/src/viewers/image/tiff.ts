import UTIF from "utif";

/**
 * Decodes a TIFF or a camera raw file (DNG, CR2, NEF) that browsers do not
 * show into a PNG. Like UTIF.replaceIMG, which ExtendedImage.vue uses, it
 * takes the largest color image of the file, so a raw file shows its full
 * picture rather than its small embedded preview.
 */
export async function decodeTiff(buffer: ArrayBuffer): Promise<Blob> {
  const ifds = UTIF.decode(buffer);
  const candidates = [...ifds, ...(ifds[0]?.subIFD ?? [])];
  let page = ifds[0];
  let largest = 0;
  for (const ifd of candidates) {
    if (ifd.t258 === undefined || ifd.t258.length < 3) continue;
    // ImageWidth and ImageLength, read before anything is decoded.
    const area = (ifd.t256?.[0] ?? 0) * (ifd.t257?.[0] ?? 0);
    if (area > largest) {
      largest = area;
      page = ifd;
    }
  }
  if (page === undefined) throw new Error("No image in the file");
  UTIF.decodeImage(buffer, page, ifds);
  const { width, height } = page;
  if (!(width > 0 && height > 0)) throw new Error("No image in the file");

  const rgba = UTIF.toRGBA8(page);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("No canvas");
  context.putImageData(
    new ImageData(
      new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, width * height * 4),
      width,
      height
    ),
    0,
    0
  );
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob === null ? reject(new Error("No PNG")) : resolve(blob)),
      "image/png"
    )
  );
}
