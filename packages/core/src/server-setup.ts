/** Who may set her up in a server, and when she says hello there. Pure (no DB imports). */

export interface ServerAccess {
  /** Has Manage Server. True for the owner and administrators too. */
  manageServer: boolean;
  roleIds: readonly string[];
}

/** `/zerotwo` and its menus: Manage Server, or the role picked by someone who has it. */
export function canSetUp(who: ServerAccess, managerRoleId: string | null): boolean {
  return who.manageServer || (managerRoleId !== null && who.roleIds.includes(managerRoleId));
}

const SNOWFLAKE = /^\d{5,25}$/;

/** Null = nobody extra. The @everyone role has the server's own id and would let everyone in. */
export function managerRoleError(guildId: string, roleId: string | null): string | null {
  if (roleId === null) return null;
  if (!SNOWFLAKE.test(roleId)) return "Pick a role from the list.";
  if (roleId === guildId) return "@everyone can't be the mod role. Pick a role only your mods have.";
  return null;
}

/** Joined while the bot was restarting: still say hello, but not days later. */
export const WELCOME_WINDOW_MS = 24 * 60 * 60_000;

export function welcomeIsFresh(joinedAt: Date | null, now = Date.now()): boolean {
  return joinedAt !== null && now - joinedAt.getTime() < WELCOME_WINDOW_MS;
}
