import type { Page } from "@playwright/test";

/** Records a real five-second WebM clip in the page, so no video file is needed in git. */
export async function recordClip(page: Page) {
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 80;
    canvas.height = 60;
    const ctx = canvas.getContext("2d")!;
    const stream = canvas.captureStream(12);
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
    return new Promise<number[]>((resolve) => {
      const chunks: BlobPart[] = [];
      let frame = 0;
      recorder.ondataavailable = (event) => chunks.push(event.data);
      const draw = setInterval(() => {
        ctx.fillStyle = frame++ % 2 ? "navy" : "darkgreen";
        ctx.fillRect(0, 0, 80, 60);
      }, 83);
      recorder.onstop = async () => {
        clearInterval(draw);
        stream.getTracks().forEach((t) => t.stop());
        resolve(Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer())));
      };
      recorder.start();
      setTimeout(() => recorder.stop(), 5200);
    });
  });
  return Buffer.from(bytes);
}
