import type { Client, Message } from "discord.js";
import { fetchImages, pickImages, type FetchedImage, type ImagePick, type ImageSource } from "@zt/core";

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
