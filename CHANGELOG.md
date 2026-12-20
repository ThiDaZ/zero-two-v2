# Changelog

What's new **for members**, newest first. When the bot starts with a new `version` (root `package.json`), the matching section becomes an *Update* announcement in every server's announcements channel: saved as a draft to review, or posted right away, depending on **Release notes** in the admin.

How to write a release:
- Heading: `## 0.3.0 - Short title`. The version must match `package.json` exactly.
- Body: short and friendly, written for Discord members (not for developers). Discord formatting works. Max 1600 characters.
- Anything inside `<!-- … -->` stays here and is never posted.

## 0.3.0 - Fair turns for everyone
- I can only talk to so many of you per hour. If you (or your whole server) hit the limit, I'll tell you once and say when I'm free again, instead of going quiet without a word.
- Server owners can change the limits for their server.

<!-- Dev notes: quota guard (#31). Default 30/member and 150/server per hour; RetryInfo-based model cooldown. Cost budgets ($0.10/h, $1/day by default; free models only when reached), per-server cost cap, Limits & cost card, spend per server. -->

## 0.2.0 - Update notes, straight from me
- From now on, when I get a new version I'll post what's new right here myself.
- Same channel as before, still no pings.

<!-- Dev notes: release notes from CHANGELOG.md (draft or auto-post, set in the admin). Earlier versions were announced by hand; 0.1.13 added announcements. -->
