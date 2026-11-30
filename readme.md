# KHT Portal

## Settings

**Preferences → Settings** holds appearance and account options:

- **Theme** — System, Light or Dark. System follows the device's light/dark setting and updates when it changes. The choice is saved on the member's roster document (`theme` field), so it follows them to any device. A `localStorage` copy (key `kht-theme`) is only a cache so the page paints the right theme before Firestore answers and avoids a flash.
- **Notifications** — the same email-announcement preference shown on the profile, saved to the member's roster document.
- **Account** — shortcuts to edit your profile or sign out.

Because the theme lives on the roster document, the updated `firestore.rules` must be published in **Firebase Console → Firestore Database → Rules**. Until then a theme change applies in that browser only, and the app tells you so.

## Photos and videos in chat

A chat message can carry one photo or video. Files go to Firebase Storage; the message document keeps the download URL, storage path, kind, file name and size.

1. **Firebase console → Storage → Get started**, and create the default bucket (a brand-new bucket may require the Blaze plan).
2. Copy the bucket name into `storageBucket` in `firebase-config.js`. Newer projects use `<project>.firebasestorage.app`, older ones use `<project>.appspot.com`.
3. Publish `storage.rules` under **Storage → Rules**, and the updated `firestore.rules` under **Firestore Database → Rules**.
4. Deploy, then attach a file in **General Chat**.

Photos are resized to at most 1600 px as JPEG before upload and must end up 5 MB or smaller; videos are sent as-is and must be 25 MB or smaller. Files live under `chat/<member email>/`, are readable by signed-in members, and can be deleted by their owner or an officer — deleting a chat message deletes its file too. Without a configured bucket the attach button is disabled and the chat shows a setup note.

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
