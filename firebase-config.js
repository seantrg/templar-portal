// Paste the values from Firebase console > Project settings > Your apps > Web app.
export const firebaseConfig = {
  apiKey: "AIzaSyAL75CWEyafnVXAN0vUteqefAesmuJTpO4",
  authDomain: "templar-portal-database.firebaseapp.com",
  projectId: "templar-portal-database",
  messagingSenderId: "20032048574",
  appId: "1:20032048574:web:7ae106aa84d298c837fdef"
};

// Free web push (Firebase Cloud Messaging, no-cost on the Spark plan).
// Firebase console > Project settings > Cloud Messaging > Web configuration
// > Web Push certificates > Generate key pair, then paste the public key here.
// Empty means the push button stays off with a setup note.
export const pushConfig = {
  vapidKey: "BLg12tKG6C79r9WJvqnI7KyPRWNJRqPrTAfpESGyJqOCPKVe9s8r5_JUhPvRE4ubdhyPa4Co931CkygnkF6xj8A",
};

// Free photo and video hosting for chat (Cloudinary's free plan, no credit card).
// 1. Create an account: https://cloudinary.com/users/register_free
// 2. Dashboard shows your cloud name -> mediaConfig.cloud
// 3. Settings > Upload > Upload presets > Add: signing mode "Unsigned" -> mediaConfig.preset
// Leave both empty to keep attachments turned off.
export const mediaConfig = {
  cloud: "uleirili",
  preset: "templarupload",
};
