import { describe, expect, it } from "vitest";
import { IMAGE_LIMITS, fetchImage, fetchImages, isDiscordMediaUrl, mayEmbedImage, pickImages, proxyImageUrl, withImageNote, type ImageSource } from "./images";

const att = (over: Partial<ImageSource> = {}): ImageSource => ({
  url: "https://cdn.discordapp.com/attachments/1/2/meme.png?ex=1",
  proxyUrl: "https://media.discordapp.net/attachments/1/2/meme.png?ex=1&hm=x",
  contentType: "image/png",
  name: "meme.png",
  size: 200_000,
  width: 800,
  height: 600,
  ...over,
});

describe("isDiscordMediaUrl", () => {
  it("only Discord's CDN and media proxy over https", () => {
    for (const u of ["https://cdn.discordapp.com/a.png", "https://media.discordapp.net/a.png", "https://images-ext-1.discordapp.net/external/x"])
      expect(isDiscordMediaUrl(u)).toBe(true);
    for (const u of ["http://cdn.discordapp.com/a.png", "https://evil.com/a.png", "https://cdn.discordapp.com.evil.com/a", "https://169.254.169.254/", "nope"])
      expect(isDiscordMediaUrl(u)).toBe(false);
  });
});

describe("proxyImageUrl", () => {
  it("asks the proxy for a static WebP, keeping signed params", () => {
    const u = new URL(proxyImageUrl(att())!);
    expect(u.hostname).toBe("media.discordapp.net");
    expect(u.searchParams.get("format")).toBe("webp");
    expect(u.searchParams.get("hm")).toBe("x");
    expect(u.searchParams.has("width")).toBe(false); // small enough already
  });

  it("scales the longest side down to maxSide, keeping aspect ratio", () => {
    const u = new URL(proxyImageUrl(att({ width: 2912, height: 1632 }))!);
    expect([u.searchParams.get("width"), u.searchParams.get("height")]).toEqual(["1024", "574"]);
  });

  it("no proxy, or a proxy that isn't Discord → null", () => {
    expect(proxyImageUrl(att({ proxyUrl: null }))).toBeNull();
    expect(proxyImageUrl(att({ proxyUrl: "https://evil.com/x.png" }))).toBeNull();
  });
});

describe("pickImages", () => {
  it("takes png/jpg/webp/gif (GIFs via the proxy's first frame), ignores non-images", () => {
    const pick = pickImages([
      att(),
      att({ contentType: "image/gif", name: "dance.gif" }),
      att({ contentType: "application/pdf", name: "cv.pdf" }),
      att({ contentType: null, name: "photo.JPG" }),
    ]);
    expect(pick.urls).toHaveLength(3);
    expect(pick.skipped).toBe(0);
  });

  it("counts images she can't open: unsupported, too big, no proxy", () => {
    const pick = pickImages([
      att({ contentType: "image/svg+xml" }),
      att({ contentType: "image/heic" }),
      att({ size: IMAGE_LIMITS.maxSourceBytes + 1 }),
      att({ proxyUrl: null }),
      att(),
    ]);
    expect(pick).toEqual({ urls: [expect.any(String)], skipped: 4 });
  });

  it("at most maxImages; extras are left out silently", () => {
    const pick = pickImages(Array.from({ length: 5 }, () => att()));
    expect(pick.urls).toHaveLength(IMAGE_LIMITS.maxImages);
    expect(pick.skipped).toBe(0);
  });
});

const res = (body: Uint8Array<ArrayBuffer> | string, type = "image/webp", status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : new Blob([body]), { status, headers: { "content-type": type, ...headers } });
const fakeFetch = (r: () => Response) => (async () => r()) as unknown as typeof fetch;
const URL_OK = "https://media.discordapp.net/attachments/1/2/a.png?format=webp";

describe("fetchImage", () => {
  it("returns base64 + type for an accepted image", async () => {
    const img = await fetchImage(URL_OK, { fetch: fakeFetch(() => res(new Uint8Array([1, 2, 3]))) });
    expect(img).toEqual({ mimeType: "image/webp", data: "AQID" });
  });

  it("rejects non-Discord URLs without fetching", async () => {
    let called = false;
    const f = (async () => ((called = true), res("x"))) as unknown as typeof fetch;
    expect(await fetchImage("https://evil.com/a.png", { fetch: f })).toBeNull();
    expect(called).toBe(false);
  });

  it("null for errors, wrong types, oversized bodies and network failures", async () => {
    expect(await fetchImage(URL_OK, { fetch: fakeFetch(() => res("x", "image/webp", 404)) })).toBeNull();
    expect(await fetchImage(URL_OK, { fetch: fakeFetch(() => res("<html>", "text/html")) })).toBeNull();
    expect(await fetchImage(URL_OK, { fetch: fakeFetch(() => res("x", "image/gif")) })).toBeNull();
    expect(await fetchImage(URL_OK, { maxBytes: 2, fetch: fakeFetch(() => res(new Uint8Array(3))) })).toBeNull();
    expect(await fetchImage(URL_OK, { maxBytes: 2, fetch: fakeFetch(() => res(new Uint8Array(1), "image/png", 200, { "content-length": "999" })) })).toBeNull();
    expect(await fetchImage(URL_OK, { fetch: (async () => { throw new Error("timeout"); }) as unknown as typeof fetch })).toBeNull();
  });
});

describe("fetchImages", () => {
  it("failed downloads count as skipped", async () => {
    let n = 0;
    const f = (async () => (n++ ? res("x", "text/html") : res(new Uint8Array([1])))) as unknown as typeof fetch;
    const out = await fetchImages({ urls: [URL_OK, URL_OK], skipped: 1 }, { fetch: f });
    expect(out.images).toHaveLength(1);
    expect(out.skipped).toBe(2);
  });
});

describe("withImageNote", () => {
  it("adds a short note instead of the image", () => {
    expect(withImageNote("lol", 0)).toBe("lol");
    expect(withImageNote("lol", 1)).toBe("lol [attached an image]");
    expect(withImageNote("", 2)).toBe("[attached 2 images]");
    expect(withImageNote("what's this?", 1, true)).toBe("what's this? [about the image in the message they replied to]");
  });
});

describe("mayEmbedImage", () => {
  it("spots Tenor, GIPHY and direct image links", () => {
    for (const t of [
      "lol https://tenor.com/view/zero-two-dance-gif-123",
      "https://media.tenor.com/abc/tenor.gif",
      "look https://giphy.com/gifs/darling-xyz",
      "https://gph.is/g/abc",
      "https://example.com/pic.PNG",
      "(https://example.com/a.jpg?w=200)",
      "https://example.com/a.webp#x more text",
    ]) {
      expect(mayEmbedImage(t), t).toBe(true);
    }
  });
  it("ignores plain text and other links", () => {
    for (const t of ["hello zero two", "https://github.com/ThiDaZ/zero-two-v2", "https://example.com/gif-tutorial", "file.png", "https://notgiphy.example/x"]) {
      expect(mayEmbedImage(t), t).toBe(false);
    }
  });
});
