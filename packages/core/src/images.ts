/**
 * Images members attach (vision). Everything goes through Discord's media proxy as a
 * resized WebP: GIFs become their first frame, huge photos become a few hundred KB.
 * Bytes live in memory for one request only and are never stored.
 */

export const IMAGE_LIMITS = {
  /** Images sent per message. */
  maxImages: 3,
  /** Largest image (after resizing) sent to the model. */
  maxBytes: 8 * 1024 * 1024,
  /** Originals bigger than this are skipped without downloading. */
  maxSourceBytes: 50 * 1024 * 1024,
  /** Longest side after resizing (fewer tokens, faster). */
  maxSide: 1024,
  timeoutMs: 10_000,
};
export type ImageLimits = typeof IMAGE_LIMITS;

/** An attachment or embed image, as Discord describes it. */
export interface ImageSource {
  url: string;
  proxyUrl?: string | null;
  contentType?: string | null;
  name?: string | null;
  size?: number | null;
  width?: number | null;
  height?: number | null;
}

export interface FetchedImage {
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  /** Base64. */
  data: string;
}

const SUPPORTED = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const EXT_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

/** Discord's own CDN and media proxy hosts; nothing else is ever fetched. */
export function isDiscordMediaUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && /^(cdn\.discordapp\.com|media\.discordapp\.net|images-ext-\d+\.discordapp\.net)$/.test(u.hostname);
  } catch {
    return false;
  }
}

function typeOf(s: ImageSource): string | null {
  const ct = s.contentType?.split(";")[0]?.trim().toLowerCase();
  if (ct) return ct;
  const ext = (s.name ?? s.url).split("?")[0]?.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TYPES[ext] ?? null;
}

/** The proxy URL for a resized static WebP (keeps aspect ratio, never upscales). */
export function proxyImageUrl(s: ImageSource, maxSide = IMAGE_LIMITS.maxSide): string | null {
  if (!s.proxyUrl || !isDiscordMediaUrl(s.proxyUrl)) return null;
  const u = new URL(s.proxyUrl);
  u.searchParams.set("format", "webp");
  const { width: w, height: h } = s;
  if (w && h && Math.max(w, h) > maxSide) {
    const scale = maxSide / Math.max(w, h);
    u.searchParams.set("width", String(Math.max(1, Math.round(w * scale))));
    u.searchParams.set("height", String(Math.max(1, Math.round(h * scale))));
  }
  return u.href;
}

export interface ImagePick {
  /** URLs to download, at most `maxImages`. */
  urls: string[];
  /** Image attachments she can't open (unsupported type, too big, no proxy). */
  skipped: number;
}

/**
 * Which images to look at. Non-image files are ignored; images she can't open are
 * counted so she can say so; more than `maxImages` are silently left out.
 */
export function pickImages(sources: ImageSource[], limits: ImageLimits = IMAGE_LIMITS): ImagePick {
  const urls: string[] = [];
  let skipped = 0;
  for (const s of sources) {
    const type = typeOf(s);
    if (!type?.startsWith("image/")) continue;
    const url = SUPPORTED.has(type) && (s.size ?? 0) <= limits.maxSourceBytes ? proxyImageUrl(s, limits.maxSide) : null;
    if (!url) skipped++;
    else if (urls.length < limits.maxImages) urls.push(url);
  }
  return { urls, skipped };
}

/** Download one image with a timeout and size cap; null if it fails or isn't an image we accept. */
export async function fetchImage(
  url: string,
  opts: { fetch?: typeof fetch; maxBytes?: number; timeoutMs?: number } = {},
): Promise<FetchedImage | null> {
  if (!isDiscordMediaUrl(url)) return null;
  const maxBytes = opts.maxBytes ?? IMAGE_LIMITS.maxBytes;
  try {
    const res = await (opts.fetch ?? fetch)(url, { signal: AbortSignal.timeout(opts.timeoutMs ?? IMAGE_LIMITS.timeoutMs), redirect: "error" });
    const mimeType = res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    if (!res.ok || !res.body || (mimeType !== "image/png" && mimeType !== "image/jpeg" && mimeType !== "image/webp")) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    if (Number(res.headers.get("content-length") ?? 0) > maxBytes) {
      await res.body.cancel().catch(() => {});
      return null;
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      total += chunk.byteLength;
      if (total > maxBytes) return null; // leaving the loop cancels the stream
      chunks.push(chunk);
    }
    return { mimeType, data: Buffer.concat(chunks).toString("base64") };
  } catch {
    return null;
  }
}

/** Download the picked images in parallel; failures count as skipped. */
export async function fetchImages(
  pick: ImagePick,
  opts?: Parameters<typeof fetchImage>[1],
): Promise<{ images: FetchedImage[]; skipped: number }> {
  const results = await Promise.all(pick.urls.map((u) => fetchImage(u, opts)));
  const images = results.filter((r): r is FetchedImage => r !== null);
  return { images, skipped: pick.skipped + (results.length - images.length) };
}

/** Links Discord turns into a GIF/image preview: Tenor, GIPHY, or a direct image URL. */
const EMBED_IMAGE_LINK =
  /https?:\/\/(?:[\w-]+\.)*(?:tenor\.com|giphy\.com|gph\.is)\/\S+|https?:\/\/\S+?\.(?:png|jpe?g|gif|webp)(?:[?#]\S*)?(?=\s|$|[)>\]])/i;

/**
 * Does this text contain a link Discord usually previews as an image? Discord often adds
 * that preview a moment after the message is sent (as an edit), so it may be missing at first.
 */
export function mayEmbedImage(text: string): boolean {
  return EMBED_IMAGE_LINK.test(text);
}

/** What memory keeps instead of the image: a short note next to the text. */
export function withImageNote(text: string, count: number, fromReply = false): string {
  if (count <= 0) return text;
  const note = fromReply
    ? count === 1 ? "[about the image in the message they replied to]" : `[about the ${count} images in the message they replied to]`
    : count === 1 ? "[attached an image]" : `[attached ${count} images]`;
  return text ? `${text} ${note}` : note;
}
