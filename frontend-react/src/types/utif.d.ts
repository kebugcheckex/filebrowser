declare module "utif" {
  /** One image file directory: an image of the file and its tags. */
  interface IFD {
    /** Set by decodeImage. */
    width: number;
    height: number;
    /** ImageWidth and ImageLength. */
    t256?: number[];
    t257?: number[];
    /** BitsPerSample, one entry per channel. */
    t258?: number[];
    subIFD?: IFD[];
    [tag: string]: unknown;
  }

  const UTIF: {
    decode(buffer: ArrayBuffer): IFD[];
    decodeImage(buffer: ArrayBuffer, ifd: IFD, ifds?: IFD[]): void;
    toRGBA8(ifd: IFD): Uint8Array<ArrayBuffer>;
  };
  export default UTIF;
}
