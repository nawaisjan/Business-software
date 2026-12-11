/**
 * Reads barcodes from a camera picture (plans/research/camera-scanning.md). Uses the browser's own
 * BarcodeDetector where it has one (Chrome on Android and Mac); elsewhere (Windows, iPhone,
 * Firefox) a ZXing reader compiled to WebAssembly. Its file is bundled inline, so it works
 * offline and from the desktop app's file:// pages, and only loads when a camera opens.
 */

/** Shop barcodes (EAN/UPC on goods, Code 128/39 on labels we print) and QR codes. */
const FORMATS = [
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "code_128",
  "code_39",
  "code_93",
  "codabar",
  "itf",
  "qr_code",
  "data_matrix",
];

export interface BarcodeReader {
  /** The codes in this video frame (usually none or one). */
  read: (source: HTMLVideoElement) => Promise<string[]>;
}

interface Detector {
  detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
}
interface DetectorClass {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats?: () => Promise<string[]>;
}

let reader: Promise<BarcodeReader> | null = null;

export function barcodeReader(): Promise<BarcodeReader> {
  reader ??= makeReader().catch((e: unknown) => {
    reader = null; // Try again next time (e.g. the chunk failed to load).
    throw e;
  });
  return reader;
}

async function makeReader(): Promise<BarcodeReader> {
  const native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  const supported = native ? await native.getSupportedFormats?.().catch(() => []) : [];
  let detector: Detector;
  if (native && supported?.includes("ean_13")) {
    detector = new native({ formats: FORMATS.filter((f) => supported.includes(f)) });
  } else {
    const [{ BarcodeDetector, prepareZXingModule }, { default: wasm }] = await Promise.all([
      import("barcode-detector/ponyfill"),
      import("zxing-wasm/reader/zxing_reader.wasm?inline"),
    ]);
    // Handed over as bytes: nothing to fetch, so it works offline, from file:// and under the web app's
    // content policy. Loaded now, so a broken load shows as an error instead of a camera that never reads.
    const wasmBinary = Uint8Array.from(atob(wasm.slice(wasm.indexOf(",") + 1)), (c) => c.charCodeAt(0)).buffer;
    await prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true });
    detector = new BarcodeDetector({ formats: FORMATS as never });
  }
  return {
    read: async (source) => (await detector.detect(source)).map((b) => b.rawValue.trim()).filter(Boolean),
  };
}
