import { Events, type Client, type Message, type PartialMessage } from "discord.js";
import { fetchImages, mayEmbedImage, pickImages, type FetchedImage, type ImagePick, type ImageSource } from "@zt/core";

const EMBED_WAIT_MS = 3000;

/**
 * Attachments plus GIF/image embeds (Tenor/GIPHY links, bare image links). Embeds use
 * their thumbnail, which the media proxy serves as a still frame. Link previews are ignored.
 */
export function imageSources(message: Message): ImageSource[] {
  const attachments: ImageSource[] = [...message.attachments.values()].map((a) => ({
    url: a.url,
    proxyUrl: a.proxyURL,
    contentType: a.contentType,
    name: a.name,
    size: a.size,
    width: a.width,
    height: a.height,
  }));
  const embeds: ImageSource[] = message.embeds
    .filter((e) => (e.data.type === "gifv" || e.data.type === "image") && e.thumbnail?.proxyURL)
    .map((e) => ({
      url: e.thumbnail!.url,
      proxyUrl: e.thumbnail!.proxyURL,
      contentType: "image/png", // the proxy re-encodes it as WebP anyway
      width: e.thumbnail!.width,
      height: e.thumbnail!.height,
    }));
  return [...attachments, ...embeds];
}

const hasEmbedImage = (m: Message | PartialMessage) => m.embeds.some((e) => (e.data.type === "gifv" || e.data.type === "image") && e.thumbnail?.proxyURL);

/**
 * Discord often adds a Tenor/GIPHY/image-link preview a moment after the message is
 * sent, as an edit. If the text has such a link but no preview yet, wait for that edit
 * (up to 3 s), then check once more. Returns the message with its previews; never throws.
 */
export async function withLateEmbeds(client: Client, message: Message, text: string): Promise<Message> {
  if (!mayEmbedImage(text) || hasEmbedImage(message)) return message;
  const updated = await new Promise<boolean>((resolve) => {
    const onUpdate = (_old: unknown, next: Message | PartialMessage) => {
      if (next.id === message.id && hasEmbedImage(next)) done(true);
    };
    const timer = setTimeout(() => done(false), EMBED_WAIT_MS);
    function done(ok: boolean) {
      clearTimeout(timer);
      client.off(Events.MessageUpdate, onUpdate);
      resolve(ok);
    }
    client.on(Events.MessageUpdate, onUpdate);
  });
  // The cached message is patched in place on edits; fetch once if the event didn't come.
  if (updated || hasEmbedImage(message)) return message;
  return message.fetch(true).catch(() => message);
}

export interface LoadedImages {
  images: FetchedImage[];
  skipped: number;
  /** The images came from the message they replied to, not their own. */
  fromReply: boolean;
}

/**
 * The images she looks at: the message's own, or (when it has text but no images and
 * replies to someone else's message) the replied-to message's. Never throws.
 */
export async function loadImages(client: Client, message: Message, own: ImagePick, hasText: boolean): Promise<LoadedImages> {
  const none: LoadedImages = { images: [], skipped: 0, fromReply: false };
  try {
    if (own.urls.length || own.skipped) return { ...(await fetchImages(own)), fromReply: false };
    if (!hasText || !message.reference?.messageId || message.mentions.repliedUser?.id === client.user?.id) return none;
    const ref = await message.fetchReference();
    if (ref.author.id === client.user?.id) return none;
    const pick = pickImages(imageSources(ref));
    if (!pick.urls.length && !pick.skipped) return none;
    return { ...(await fetchImages(pick)), fromReply: true };
  } catch (err) {
    console.warn("[images] skipped:", err instanceof Error ? err.message : err);
    return none;
  }
}
