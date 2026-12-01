/* Free web push for the chapter portal (Firebase Cloud Messaging, no-cost on Spark).
   The config below must match firebase-config.js — a service worker cannot import
   an ES module, so these values are repeated here. */
importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyAL75CWEyafnVXAN0vUteqefAesmuJTpO4",
  authDomain: "templar-portal-database.firebaseapp.com",
  projectId: "templar-portal-database",
  messagingSenderId: "20032048574",
  appId: "1:20032048574:web:7ae106aa84d298c837fdef",
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage(payload => {
  const note = payload.notification || {};
  const data = payload.data || {};
  self.registration.showNotification(note.title || data.title || "KHT Portal", {
    body: note.body || data.body || "",
    icon: "./icon-192.png",
    badge: "./icon-192.png",
    tag: data.tag || undefined,
    data: { url: data.url || "./#dashboard" },
  });
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "./#dashboard", self.location.href).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
      for (const client of list) {
        if ("focus" in client) return client.navigate(target).then(() => client.focus());
      }
      return self.clients.openWindow(target);
    })
  );
});
