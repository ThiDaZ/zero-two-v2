import { describe, expect, it } from "vitest";
import { inviteUrl, permissionBits, readClientId } from "./invite";

const ID = "123456789012345678";

describe("invite links", () => {
  it("asks only for the five permissions she needs", () => {
    // 64 + 1024 + 2048 + 65536 + 274877906944
    expect(permissionBits()).toBe("274877975616");
  });

  it("builds a server invite with bot + slash command scopes", () => {
    const u = new URL(inviteUrl(ID));
    expect(u.origin + u.pathname).toBe("https://discord.com/oauth2/authorize");
    expect(Object.fromEntries(u.searchParams)).toEqual({
      client_id: ID,
      scope: "bot applications.commands",
      permissions: "274877975616",
      integration_type: "0",
    });
  });

  it("can preselect a server; ignores a bad id", () => {
    const u = new URL(inviteUrl(ID, "222222222222222222"));
    expect(u.searchParams.get("guild_id")).toBe("222222222222222222");
    expect(u.searchParams.get("disable_guild_select")).toBe("true");
    expect(new URL(inviteUrl(ID, "x&scope=admin")).searchParams.get("guild_id")).toBeNull();
  });

  it("reads the client id from env, rejecting junk", () => {
    expect(readClientId({ DISCORD_CLIENT_ID: ` ${ID} ` })).toBe(ID);
    for (const bad of [undefined, "", "abc", "123", `${ID}?x=1`]) expect(readClientId({ DISCORD_CLIENT_ID: bad })).toBeNull();
  });
});
