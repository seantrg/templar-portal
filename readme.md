# KHT Portal

## Settings

**Preferences → Settings** holds appearance and account options:

- **Theme** — System, Light or Dark. System follows the device's light/dark setting and updates when it changes. The choice is saved on the member's roster document (`theme` field), so it follows them to any device. A `localStorage` copy (key `kht-theme`) is only a cache so the page paints the right theme before Firestore answers and avoids a flash.
- **Notifications** — the same email-announcement preference shown on the profile, saved to the member's roster document.
- **Account** — shortcuts to edit your profile or sign out.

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
