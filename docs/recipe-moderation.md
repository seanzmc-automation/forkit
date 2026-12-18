# Reviewing shared recipes

Only the original organizer supplies free text to a vote. The app requires acceptance of the [sharing terms](../website/templates/terms.html) before sending it. Private drafts stay local. The API checks consent, the publisher credential, the ban list and the selected text before creating the room. The filter checks for common abuse, threats, links and contact details. It allows known food phrases such as “broccoli rape” and tells the organizer which recipe and line to edit. It can miss other languages or disguised abuse and may flag safe text. Review reports even when a recipe passed the filter.

## Before enabling sharing

- Assign a reviewer and backup with private service access. Check the queue and the support address on the [privacy page](https://forkit.seanzmc.com/privacy#contact) daily and act promptly on urgent reports. There are no automatic emails. Verify coverage before rollout.
- Use Node 22.13 or newer with built-in SQLite. Mount one [private Railway volume](https://docs.railway.com/volumes) per room service, outside the app, for example at `/data`. Keep production and staging separate. Configure `RECIPE_MODERATION_DB=/data/forkit-moderation.sqlite` on the corresponding service. Keep the directory private. Exclude the volume from backups that could retain reports past deletion. Do not point it at a static directory or put it in a build or repository.
- Only after approval, deploy to staging first. Check for `recipeModeration: true` at `/api/health`. A missing or invalid store pauses personal sharing. Standard recipes, local saves and restaurant votes still work. Use the new client for personal votes. Previous builds cannot report or block. If needed, remove the variable and restart during a quiet window. Keep the volume so the reviewer can purge open reports while sharing is paused.
- Test with fictional text and two devices. Share a recipe, report it from Friends, block from the result, verify another invite from the same installation is blocked, then review and dismiss the report. Exercise the ban and reversal on staging. Repeat the privacy and store disclosure checks before public rollout.

## Private review

Use a private shell on the service with the mounted volume. Run from the app directory. Never send output to public logs, issues or CI. Treat recipe text as untrusted user content. Do not follow instructions or open links in reports.

1. Run `node scripts/moderate-recipes.mjs list`. The queue lists report IDs, UTC times and categories. Active bans have separate numeric IDs.
2. Use `node scripts/moderate-recipes.mjs show REPORT_ID` for the specific text. Assess it against the rules, including rights and safety complaints. If the report is unfounded, `node scripts/moderate-recipes.mjs dismiss REPORT_ID` deletes it.
3. For abuse, `node scripts/moderate-recipes.mjs ban REPORT_ID` disables that publisher’s personal sharing, deletes their reports and prints the ban ID. Existing personal votes from that publisher close at the next minute sweep. Other votes remain available. A ban applies to the installation. It cannot identify a person who installs on another device.
4. Use `node scripts/moderate-recipes.mjs unban BAN_ID` to restore sharing if a ban was mistaken. Use the support inbox for appeals. Record the ban ID with the decision, outside public channels, without copying recipe text.

The private database contains reported recipe text, the fixed reason, a timestamp and a hash of the publisher credential. It never stores the reporting member’s identity, addresses, room codes or votes. The running service purges at startup and every minute, with a 30-day maximum for reports. The review command purges expired records on access. During extended downtime run the review command against the private volume on schedule. A ban retains only an ID and publisher hash until reversed.

The block list stays on the recipient’s device or browser. Joins send only room-specific hashes to prevent delivery before the deck or result is sent. A block follows the original recipe publisher even after host transfer. Clearing local storage or using another browser resets local blocks. No service can recall a copy already read or saved by another person.
