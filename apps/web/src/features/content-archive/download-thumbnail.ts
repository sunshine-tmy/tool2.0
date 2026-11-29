// Decode at most two visible video thumbnails; release each decoder after one frame.
type Work = { url: string; signal: AbortSignal; resolve: (value?: string) => void; cancel: () => void };
const queue: Work[] = [];
let active = 0;
export function downloadVideoThumbnail(url: string, signal: AbortSignal): Promise<string | undefined> {
  if (signal.aborted) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const work: Work = {
      url,
      signal,
      resolve,
      cancel: () => {
        const index = queue.indexOf(work);
        if (index >= 0) {
          queue.splice(index, 1);
          resolve(undefined);
        }
      }
    };
    queue.push(work);
    signal.addEventListener("abort", work.cancel, { once: true });
    pump();
  });
}
function pump() {
  while (active < 2 && queue.length) {
    const work = queue.shift()!;
    work.signal.removeEventListener("abort", work.cancel);
    if (work.signal.aborted) {
      work.resolve(undefined);
      continue;
    }
    active++;
    void capture(work.url, work.signal)
      .then(work.resolve, () => work.resolve(undefined))
      .finally(() => {
        active--;
        pump();
      });
  }
}
function capture(url: string, signal: AbortSignal): Promise<string | undefined> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    let settled = false;
    const finish = (image?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", aborted);
      video.removeEventListener("loadedmetadata", metadata);
      video.removeEventListener("loadeddata", frame);
      video.removeEventListener("seeked", frame);
      video.removeEventListener("error", failed);
      video.pause();
      video.removeAttribute("src");
      video.load();
      resolve(image);
    };
    const aborted = () => finish();
    const failed = () => finish();
    const metadata = () => {
      const time = Number.isFinite(video.duration) && video.duration > 0 ? Math.min(0.2, video.duration / 2) : 0;
      if (time > 0) {
        try {
          video.currentTime = time;
        } catch {
          /* Fall back to the first decoded frame. */
        }
      }
    };
    const frame = () => {
      if (signal.aborted) return finish();
      if (video.seeking || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
      try {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 384 / Math.max(video.videoWidth, video.videoHeight));
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) return finish();
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const image = canvas.toDataURL("image/jpeg", 0.8);
        finish(image.startsWith("data:image/jpeg") ? image : undefined);
      } catch {
        finish();
      }
    };
    const timer = setTimeout(failed, 15_000);
    signal.addEventListener("abort", aborted, { once: true });
    video.addEventListener("loadedmetadata", metadata);
    video.addEventListener("loadeddata", frame);
    video.addEventListener("seeked", frame);
    video.addEventListener("error", failed);
    if (signal.aborted) return finish();
    video.src = url;
    video.load();
  });
}
