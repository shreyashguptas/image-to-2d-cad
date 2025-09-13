import { removeBackground } from "@imgly/background-removal";

export type BackgroundRemovalResult = {
  blob: Blob;
  elapsedMs: number;
};

export async function removeBackgroundFromBlob(imageBlob: Blob): Promise<BackgroundRemovalResult> {
  const start = performance.now();
  // @imgly/background-removal loads a model in-browser and returns a blob
  const output = await removeBackground(imageBlob, {
    debug: false,
    output: { format: "image/png" },
  });
  const elapsedMs = performance.now() - start;
  return { blob: output, elapsedMs };
}


