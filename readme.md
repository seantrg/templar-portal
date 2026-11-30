# KHT Portal

## Event check-in and service hours

1. An officer opens **Calendar → Add event** and sets **Service hours per check-in**. Leave it at zero for an attendance-only event. Existing events without a service-hour amount remain attendance-only.
2. Once an event starts, it shows under **Ready to check in** on the dashboard until the member records attendance. Members can also check in from **Attendance** or the event in **Calendar**.
3. Checking in to a service event logs its hours immediately, without officer approval. **Mark excused** does not log hours. Manually logged hours and existing pending entries still go through officer review.

The local browser demo at `/?demo=check-in#dashboard` uses sample records and never connects to Firebase. It is for testing the interface, not Firestore permissions.

For live use, publish the updated `firestore.rules` in **Firebase Console → Firestore Database → Rules** for the portal's existing Firebase project, then deploy the updated site. Sign in as a roster member and check in to a started test service event to confirm it creates exactly one entry that counts immediately.
