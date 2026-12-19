import { beforeAll, describe, expect, it } from "vitest";
import { announcements, eq, guilds, type Db } from "@zt/db";
import {
  announcementReach,
  announcementTargets,
  cancelAnnouncement,
  claimDueAnnouncements,
  createAnnouncement,
  deliveredGuildIds,
  dueBackOnline,
  finishAnnouncement,
  getDeliveries,
  listAnnouncements,
  markBackPosted,
  recordDelivery,
} from "./announcements-db";
import { setAnnounceChannel, syncGuild } from "./guilds";
import { createTestDb } from "./test-db";

const t = (min: number) => new Date(Date.UTC(2026, 11, 18, 10, min));
const input = (over = {}) => ({ kind: "notice" as const, title: "Hi", body: "Body", version: null, sendAt: null, backOnline: false, backMessage: null, ...over });
const g = (id: string) => ({ id, name: `S${id}`, icon: null, memberCount: 3, channels: [{ id: `${id}9`, name: "news", category: null, position: 0 }] });

describe("announcements DB", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createTestDb();
    for (const id of ["10001", "10002", "10003"]) await syncGuild(db, g(id));
  });

  it("only servers with a channel (and still joined) are targets", async () => {
    expect(await setAnnounceChannel(db, "10001", "100019")).toEqual({ ok: true });
    expect(await setAnnounceChannel(db, "10002", "100029")).toEqual({ ok: true });
    expect(await setAnnounceChannel(db, "10002", "999999")).toMatchObject({ ok: false });
    await db.update(guilds).set({ leftAt: t(0) }).where(eq(guilds.id, "10002"));
    expect(await announcementTargets(db)).toEqual([{ guildId: "10001", guildName: "S10001", channelId: "100019" }]);
    expect(await announcementReach(db)).toEqual({ withChannel: 1, withoutChannel: 1 });
    expect(await setAnnounceChannel(db, "10001", null)).toEqual({ ok: true });
    expect(await announcementTargets(db)).toEqual([]);
    await setAnnounceChannel(db, "10001", "100019");
  });

  it("scheduled ones wait; due ones are claimed once; cancel only before sending", async () => {
    const later = await createAnnouncement(db, input({ sendAt: t(30) }), t(0));
    const now = await createAnnouncement(db, input(), t(0));
    expect((await claimDueAnnouncements(db, t(1))).map((a) => a.id)).toEqual([now]);
    expect(await cancelAnnouncement(db, now)).toBe(false); // already sending
    expect(await cancelAnnouncement(db, later)).toBe(true);
    expect((await claimDueAnnouncements(db, t(31))).map((a) => a.id)).toEqual([now]); // cancelled never sends; `now` resumes
    await finishAnnouncement(db, now, "abc", t(2));
    expect(await claimDueAnnouncements(db, t(32))).toEqual([]);
  });

  it("deliveries: recorded per server, resumed runs skip them, list shows counts", async () => {
    const id = await createAnnouncement(db, input({ title: "Counts" }), t(0));
    await recordDelivery(db, { announcementId: id, guildId: "10001", phase: "main", ok: true, channelId: "100019", messageId: "m1" });
    await recordDelivery(db, { announcementId: id, guildId: "10003", phase: "main", ok: false, channelId: null, error: "Missing Access" });
    expect(await deliveredGuildIds(db, id, "main")).toEqual(new Set(["10001", "10003"]));
    expect(await deliveredGuildIds(db, id, "back")).toEqual(new Set());
    // A retry overwrites the failed row instead of adding a second one.
    await recordDelivery(db, { announcementId: id, guildId: "10003", phase: "main", ok: true, channelId: "100039", messageId: "m2" });
    const row = (await listAnnouncements(db)).find((a) => a.id === id)!;
    expect(row).toMatchObject({ sent: 2, failed: 0, backSent: 0 });
    expect((await getDeliveries(db, id)).map((d) => [d.guildName, d.ok])).toEqual([
      ["S10001", true],
      ["S10003", true],
    ]);
  });

  it("back online: only after a restart, only for a new version on Render, within 7 days, once", async () => {
    const m = await createAnnouncement(db, input({ kind: "maintenance", backOnline: true, backMessage: "back!" }), t(0));
    await db.update(announcements).set({ status: "sent", sentAt: t(5), sentByCommit: "v1" }).where(eq(announcements.id, m));
    const due = async (o: { commit: string | null; startedAt: Date; now?: Date }) => (await dueBackOnline(db, o)).map((a) => a.id);

    expect(await due({ commit: "v1", startedAt: t(1) })).toEqual([]); // the process that sent it (started earlier)
    expect(await due({ commit: "v1", startedAt: t(10) })).toEqual([]); // Render restarted the same version
    expect(await due({ commit: "v2", startedAt: t(10) })).toEqual([m]); // the update is live
    expect(await due({ commit: null, startedAt: t(10) })).toEqual([m]); // local: any restart counts
    expect(await due({ commit: "v2", startedAt: t(10), now: new Date(t(5).getTime() + 8 * 86_400_000) })).toEqual([]); // too old
    await markBackPosted(db, m, t(11));
    expect(await due({ commit: "v3", startedAt: t(20) })).toEqual([]);
  });
});
