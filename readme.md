# KHT Portal

## Settings

**Preferences → Settings** holds appearance and account options:

- **Theme** — System, Light or Dark. System follows the device's light/dark setting and updates when it changes. The choice is saved in the browser (`localStorage`, key `kht-theme`) and applied before the page paints, so there is no flash of the wrong theme.
- **Notifications** — the same email-announcement preference shown on the profile, saved to the member's roster document.
- **Account** — shortcuts to edit your profile or sign out.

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
