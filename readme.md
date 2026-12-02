# KHT Portal

## Settings

**Preferences → Settings** holds appearance and account options:

- **Theme** — System, Light or Dark. System follows the device's light/dark setting and updates when it changes. The choice is saved on the member's roster document (`theme` field), so it follows them to any device. A `localStorage` copy (key `kht-theme`) is only a cache so the page paints the right theme before Firestore answers and avoids a flash.
- **Push notifications** — per device. The button requests browser permission, registers `firebase-messaging-sw.js`, and stores the FCM token in the `pushSubs` collection. Alerts cover new chat messages, new announcements and events starting soon. Signing out removes the device's subscription.
- **Email notifications** — the same `notify` preference shown on the profile, saved to the member's roster document. The notification job only emails members where `notify` is not `false`.
- **Account** — shortcuts to edit your profile or sign out.

The sidebar footer, under the member's name, has **Report a bug**, which opens the chapter's Google Form (<https://forms.gle/pCiqfvAxJLsv77m17>) in a new tab, so a report does not interrupt what the member was doing.

Because the theme lives on the roster document, the updated `firestore.rules` must be published in **Firebase Console → Firestore Database → Rules**. Until then a theme change applies in that browser only, and the app tells you so.

## Photos and videos in chat

A chat message can carry one photo or video. Everything runs on free plans: GitHub Pages for the site, the Firebase **Spark (free)** plan for sign-in and Firestore, and the **Cloudinary free plan** for media. No billing account or credit card is involved anywhere.

Firebase Storage is deliberately **not** used: creating a bucket on a new project requires the paid Blaze plan.

1. Create a free Cloudinary account (no card): <https://cloudinary.com/users/register_free>.
2. Copy the **cloud name** from the Cloudinary dashboard into `mediaConfig.cloud` in `firebase-config.js`.
3. **Settings → Upload → Upload presets → Add upload preset**, signing mode **Unsigned** (optionally restrict formats to `jpg,png,webp,gif,mp4,mov,webm`), and copy its name into `mediaConfig.preset`.
4. Publish the updated `firestore.rules` under **Firestore Database → Rules**.
5. Deploy, then attach a file in **General Chat**.

Photos are resized to at most 1600 px and re-encoded as JPEG in the browser before upload, and must end up 5 MB or smaller; videos are sent as-is and must be 25 MB or smaller. Images are delivered through `f_auto,q_auto,w_1600,c_limit` to keep bandwidth credits low. If `mediaConfig` is empty the attach button is disabled and the chat shows a setup note.

The free plan gives 25 monthly credits, where 1 credit is about 1 GB of storage, 1 GB of image bandwidth, or 1,000 transformations. Deleting a chat message removes the message record, but unsigned uploads cannot be deleted from the browser without an API secret, so the file stays in the Cloudinary Media Library until you remove it there.

## Notifications (push and email), all free

Both channels are free and need no server. The static site cannot send anything by itself, so a scheduled **GitHub Actions** job does it (free for public repositories): it polls every 5 minutes, finds new chat messages, new announcements and events starting within the next hour, sends them, and records what it sent — `notifiedAt` on announcements, `remindedAt` on events, and a `chatAt` cursor in the `meta/notify` document for chat — so nothing is sent twice.

| Piece | Service | Cost |
| --- | --- | --- |
| Push delivery | Firebase Cloud Messaging | No-cost Firebase product, on Spark |
| Push scheduler and sender | GitHub Actions | Free for public repositories |
| Email delivery | Brevo free plan | 300 sends/day, no card |

### One-time setup

1. **Web push key.** Firebase console → **Project settings → Cloud Messaging → Web configuration → Web Push certificates → Generate key pair**. Paste the public key into `pushConfig.vapidKey` in `firebase-config.js`. Push is off with a setup note until you do.
2. **Service account.** Firebase console → **Project settings → Service accounts → Generate new private key**. Copy the whole JSON file contents into a GitHub secret named `FIREBASE_SERVICE_ACCOUNT` (**Settings → Secrets and variables → Actions → New repository secret**). This lets the job read Firestore and send push; it is never shipped to the browser.
3. **Email sender.** Create a free Brevo account (<https://www.brevo.com>), verify a sender address under **Senders, Domains & IPs → Senders**, and add two secrets: `BREVO_API_KEY` (from **SMTP & API → API keys**) and `BREVO_SENDER` — paste **only the address**, with no display name, quotes or trailing blank line, because Brevo rejects anything else in the sender field. No domain is needed — a single verified sender can email anyone on the roster.
4. **Publish the rules** under **Firestore Database → Rules**; they add the `pushSubs` collection.
5. Open **Actions → Chapter notifications → Run workflow** to run it once, then press **Enable on this device** under **Settings** on each device that should receive push.

`firebase-messaging-sw.js` repeats the project settings because a service worker cannot import an ES module. If you ever change `firebase-config.js`, update that file to match.

### What members get

- **Push:** one notification per new chat message (`New message from Alex`, with the text or "Sent a photo"), one per new announcement, and one when an event starts within the next hour. Tapping it opens the portal at that page. No message is sent for a member's own posts, on any channel. Chat notifications are push only — chat never goes into the email digest.
- **Email:** one email per run, combining everything new for that member, with plain-text alternative and HTML escaping. Members who turn email off in **Settings** are skipped. If Brevo's daily allowance runs out, the job logs the failure and does not mark the item as sent, so the next run tries again.

### Android: notifications only appear when Chrome is open

This is a phone setting, not the portal. Chrome receives pushes through Android's shared push connection, and Android holds "normal priority" messages back while the phone is idle (screen off, unplugged, sitting still) — the backlog is delivered the moment the phone wakes or Chrome is opened. Two things fix it:

1. **The job now sends high urgency push** (`Urgency: high` / Android high priority, short TTL), so Android wakes the device for a new chat message, announcement or reminder instead of waiting for you to touch the phone. Nothing to configure — it is in `scripts/notify.mjs`.
2. **Stop Android from throttling Chrome:**
   - **Settings → Apps → Chrome → Battery → Unrestricted** (on Android 12+ it may read **App battery usage**).
   - Turn off **Battery saver** and **Data saver** while you are testing; both delay or block background delivery.
   - Do **not** use **Force stop** on Chrome (or a "clean up" app that does), which cuts its push connection until the next launch.
   - Install the portal to the home screen (**Chrome menu → Add to Home screen**) — `manifest.webmanifest` ships for this. Once installed, Chrome keeps it as an app with its own notification channel and delivery is more reliable.
   - Make sure **Settings → Notifications** for the site are allowed and the notification channel is not set to silent.

Check delivery with **Actions → Chapter notifications → Run workflow** while the phone is locked in another room; the notification should arrive within a few seconds of the run finishing, not when you next open Chrome.

### If emails do not arrive

Push working but email not is almost always a Brevo setting, not the portal. Get Brevo's own answer in the log:

1. **Actions → Chapter notifications → Run workflow**, put your own address in **test_email**, run it.
2. Open the run and read the last step. It either says `test email: accepted by Brevo. Check the inbox and the spam folder.` or `test email FAILED - Brevo <status>: …` with Brevo's message.
3. Fix what the message says:

| Log says | Meaning | Fix |
| --- | --- | --- |
| `email: skipped. Add the BREVO_API_KEY …` | A secret is missing or named differently | Re-add both repository secrets, exactly `BREVO_API_KEY` and `BREVO_SENDER` |
| `Brevo 401` | API key wrong, revoked or has a trailing space/newline | Create a new key under **SMTP & API → API keys** and replace the secret |
| `Brevo 400` `valid sender email required` | The `BREVO_SENDER` secret is not a bare address — a display name, quotes or a pasted newline came with it | Set the secret to just `you@example.com` (a `Name <you@example.com>` wrapper is stripped automatically) |
| `Brevo 400` `sender not valid` / `not verified` | The address is well-formed but not a verified sender | Verify it under **Senders, Domains & IPs → Senders** (6-digit code by email) |
| `Brevo 403` | The account is not allowed to send, or the key lacks transactional permission | Check the API key's permissions, or the Brevo account's status banner |
| `Test email: accepted` but nothing in the inbox | Delivered but filtered | Look in spam, and in Brevo **Transactional → Logs** for the real delivery event |

A test run never touches Firestore, so it is safe to repeat. If Brevo accepts mail but members get nothing, they are either marked inactive, have email turned off in **Settings**, or the item was already marked as sent by an earlier run — see below.

Only items whose emails all went out are marked as sent, so a Brevo outage or a bad key retries on the next run. If the secrets were missing when an announcement was first sent by push, that item is already marked: clear `notifiedAt` (announcements) or `remindedAt` (events) in **Firestore → Data** and the next run emails it. Your own posts are never emailed to you.


- **iPhone/iPad:** Safari only delivers web push to apps installed on the home screen. The portal ships `manifest.webmanifest` and the `icon-*.png` icons for this: use **Share → Add to Home Screen**, then enable push from **Settings** inside the installed app.
- **Delay:** there is no webhook, so the job only notices a new message on its next poll — normally within ~5 minutes, but GitHub delays or drops scheduled runs under load, so treat it as "within a few minutes" and never as instant. A freshly added schedule can also take a while to start; the **Run workflow** button in the Actions tab sends immediately. Instant push would need the sender's own browser or a server to fire FCM on the spot, which costs money or a second hosted service, so the free setup stays on the poll. Note that whoever posts a message never receives their own notification.
- **Chat tuning:** `CHAT_MAX_AGE_MINUTES` (default 60) is how old a message can be and still be pushed, so a long outage does not replay hours of chat at once. The first run after this feature is deployed only records its starting point in `meta/notify` and pushes no history. `REMIND_MINUTES` (default 60) controls how far ahead a reminder fires; `TIME_ZONE` (default `America/New_York`) controls how times are written in emails — these are set in `.github/workflows/notify.yml`.
- **Scheduled workflows can be paused** by GitHub after 60 days without repository activity; run the workflow manually or push any commit to resume.
- **300 emails/day** is the Brevo free cap, so a chapter of ~20 members can handle many announcements per day. Nothing can bill you: Brevo, FCM and Actions are all on free tiers with no card on file.

`BREVO_SENDER=you@example.com node scripts/notify.mjs --self-test` checks the reminder window, announcement filtering, subject lines, HTML escaping and — because a sender is set — the exact Brevo request and its error handling, all with the network stubbed out.

## Admin panel

Administrators see **Administration → Admin Panel**. Pick a member from the searchable list to:

- change their **role** (member, officer, admin) or **access** (active, inactive) — applied as soon as the select changes;
- **edit their profile** (name, phone, committee, grad year);
- **remove individual service-hour or attendance entries**, or clear all of a member's hours or attendance at once.

Removing a check-in also removes the service hours that check-in logged, so totals stay consistent. Administrators cannot change their own role or access (another administrator must do it). Role and access changes need the existing `firestore.rules`, which already allow administrators to write `roster` documents, and officers (including admins) to delete `hours` and `attendance` records.

The demo at `/?demo=check-in#admin` includes sample members so the panel can be tried without Firebase.

## Event check-in and service hours

1. An officer opens **Calendar → Add event** and sets **Service hours per check-in**. Leave it at zero for an attendance-only event. Existing events without a service-hour amount remain attendance-only.
2. Once an event starts, it shows under **Ready to check in** on the dashboard until the member records attendance. Members can also check in from **Attendance** or the event in **Calendar**.
3. Checking in to a service event logs its hours immediately, without officer approval. **Mark excused** does not log hours. Manually logged hours and existing pending entries still go through officer review.

The local browser demo at `/?demo=check-in#dashboard` uses sample records and never connects to Firebase. It is for testing the interface, not Firestore permissions.

For live use, publish the updated `firestore.rules` in **Firebase Console → Firestore Database → Rules** for the portal's existing Firebase project, then deploy the updated site. Sign in as a roster member and check in to a started test service event to confirm it creates exactly one entry that counts immediately.
