# Security policy

## Reporting a vulnerability
Please **don't open a public issue**. Report it privately through GitHub: **Security → Report a vulnerability** on this repository. Include steps to reproduce and what an attacker could do.

You'll get a reply as soon as possible. Once there's a fix, the report can be made public, credited to you if you like.

In scope, for example:
- getting into the admin without the password, or keeping access after logout
- one Discord member reading another member's memories or relationship data, across servers or in DMs
- making the bot ping `@everyone`/roles, or leak its system prompt or the server's secrets
- prompt-injection tricks that change stored data (memories, relationship score)

## If you run your own copy
- Keep `DISCORD_TOKEN`, `GEMINI_API_KEY`, `DATABASE_URL`, `DISCORD_CLIENT_SECRET` and `ADMIN_*` in your host's environment settings, never in the repo.
- Use a long, unique `ADMIN_PASSWORD` and a random `ADMIN_SESSION_SECRET` (`openssl rand -base64 48`). Changing the secret ends password sessions; use the admin's **Devices** page to log out other browsers. Leave `ADMIN_PASSWORD_LOGIN` empty once Discord login works.
- If a token leaks: Discord Developer Portal → Bot → **Reset Token**; regenerate the Gemini key; reset the Neon role password.
