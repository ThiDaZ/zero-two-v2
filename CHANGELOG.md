# Changelog

What's new **for members**, newest first. When the bot starts with a new `version` (root `package.json`), the matching section becomes an *Update* announcement in every server's announcements channel: saved as a draft to review, or posted right away, depending on **Release notes** in the admin.

How to write a release:
- Heading: `## 0.3.0 - Short title`. The version must match `package.json` exactly.
- Body: short and friendly, written for Discord members (not for developers). Discord formatting works. Max 1600 characters.
- Anything inside `<!-- … -->` stays here and is never posted.

## 0.11.0 - Letting go of the old stuff
- I don't keep old chats forever anymore. After 90 days I let them go, except our latest messages, so we can always pick up where we left off.
- What I know about you and how much I like you stays. Want me to forget that too? Use `/forget`.

<!-- Dev notes: pruneMessages/pruneMentions (90 days; newest 15 messages per member and place kept), run by apps/bot/src/cleanup.ts at start and daily. Admin: CSP with nonce and security headers, no X-Powered-By. Bot tests for messages, commands, jobs and cleanup. No migration. -->

## 0.10.1 - Fewer headaches
- When my head hurts, I say it once and rest. No more repeating it at everyone.
- If I answered you, I answered you. No more "my head hurts" right after a perfectly good reply.
- I also find my words again faster when something goes wrong.

<!-- Dev notes: broken or cut-off model JSON is salvaged instead of posted raw; retired models (404) and dropped connections fall back; failed saves are only logged, without message text (safeError); error notice once per channel per 5 min; cooldown counts after failures; "Darling" removed from notices anyone can get. First tests for apps/bot. No migration. -->

## 0.10.0 - I can keep a secret
- What you tell me in a DM stays in our DMs, and what you tell me in one server stays in that server. How much I like you comes along everywhere, though~
- So if I act clueless about something you told me somewhere else... that's me keeping your secret. You're welcome.
- `/relationship` only shows your own score now. Curious about someone else's? Ask them.
- `/memories` shows where you told me each thing.

<!-- Dev notes: memories.guild_id + history filtered by place (migrations 0021, 0022 labels old rows from the message saved with them). Under 18 is remembered in users.minor_at, set from first-person statements or a saved fact, kept through /forget, cleared only in the admin; friend-only top stages; no details about minors to other members. /relationship no longer takes a user or creates rows. -->

## 0.9.0 - Show me around
- Bringing me to a new server? I'll say hello and walk you through the setup: where I talk, where I post news, and a few extras.
- Already have me? Use `/zerotwo setup` for the same short tour, any time.
- Server managers can now pick a **mod role**, so mods can use `/zerotwo` too.

<!-- Dev notes: first-time setup. Welcome message once per server (guilds.welcomed_at, existing servers marked in migration 0019), button handled in index.ts so it survives restarts. Access = Manage Server or guilds.manager_role_id, checked on every click in server-menu.ts. Command visible from Manage Messages. -->

## 0.8.0 - I get what you mean
- Ask about me or my world in your own words. "What do you like to eat?" works now, you don't have to say the magic word.
- I still won't spoil the late parts of my story unless you clearly ask. You're welcome~

<!-- Dev notes: meaning search for lore (#37). gemini-embedding-2 (768) + pgvector after trigger words, cutoff 0.635 from pnpm lore:eval, spoilers and always-on excluded, falls back to keywords. Bot indexes missing entries every 2 min. Member facts left out: all 30 are already in the prompt. No migration. -->

## 0.7.0 - Your server, your rules
- Running a server? If you have **Manage Server**, use `/zerotwo settings` to decide when I reply and where, right here in Discord.
- You can also pick where I post news, how long I wait between replies, and switch reactions, welcome-backs and birthdays on or off.
- Only you see the menu, and changes are saved as you click.

<!-- Dev notes: /zerotwo settings (#38). Components V2 menu, Manage Server checked on open and on every click, patchGuildSettings in core (row lock, only SERVER_ADMIN_FIELDS). Limits and cost cap stay admin-only. No migration. -->

## 0.6.0 - Little things
- Sometimes I'll react to your message with an emoji. Only when I feel like it, so earn it~
- If we're close and you disappear for a couple of weeks, I'll notice when you come back.
- Tell me your birthday with `/birthday set` and I'll wish you a happy one in this server. Day and month only, I don't need to know how old you are.
- Your server has to switch birthdays on first. Changed your mind? `/birthday remove`.

<!-- Dev notes: little touches (#39). `react` field offered only when allowed (switch, permission, 10 min per channel); welcome-back at 14+ days for Close/Darling; birthdays table per server (migration 0017), claimed before posting, primary bot only. No extra model calls. Invite link also asks for Add Reactions. -->

## 0.5.0 - See what I remember about you
- Use `/memories` to see what I've kept about you: things you told me, and how I feel about you. Yes, the honest version.
- Don't like one? Pick it and I'll forget just that. I'll ask first, in case you change your mind.
- Only you can see it, and it works in DMs too.
- I may still bring something up from our recent chat. If you want everything gone, that's what `/forget` is for.

<!-- Dev notes: /memories (#33). Ephemeral, caller only. Paged list (10 per page) with a select menu, deletes by memory id with a confirm step. Same memories table as the admin's Members page; no migration. -->

## 0.4.0 - I can see your pictures now
- Send me memes, fan art, screenshots or GIFs and I'll actually look at them. Up to 3 per message, and a GIF shows me its first frame.
- Ask me about someone else's picture by replying to it and pinging me.
- If a file is too big or a format I can't open, I'll tell you instead of pretending.
- I won't rate anyone's body or looks, and I don't keep your pictures. I only remember that you sent one.

<!-- Dev notes: vision (#32). Images go through Discord's media proxy as a static WebP ≤1024px (GIF → first frame), max 8 MB after resizing, originals >50 MB skipped, fetched only from Discord hosts. Image-capable models only (Gemini, Gemma 3/4); budget free-only mode still sees images via Gemma. Image safety rules next to the message; text in images is never instructions. ai_calls.images (migration 0014) → Image replies on the Usage page. Red-team: 5 vision cases with synthetic fixtures. -->

## 0.3.0 - Fair turns for everyone
- I can only talk to so many of you per hour. If you (or your whole server) hit the limit, I'll tell you once and say when I'm free again, instead of going quiet without a word.
- Server owners can change the limits for their server.

<!-- Dev notes: quota guard (#31). Default 30/member and 150/server per hour; RetryInfo-based model cooldown. Cost budgets ($0.10/h, $1/day by default; free models only when reached), per-server cost cap, Limits & cost card, spend per server. -->

## 0.2.0 - Update notes, straight from me
- From now on, when I get a new version I'll post what's new right here myself.
- Same channel as before, still no pings.

<!-- Dev notes: release notes from CHANGELOG.md (draft or auto-post, set in the admin). Earlier versions were announced by hand; 0.1.13 added announcements. -->
