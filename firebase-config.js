// Paste the values from Firebase console > Project settings > Your apps > Web app.
export const firebaseConfig = {
  apiKey: "AIzaSyAL75CWEyafnVXAN0vUteqefAesmuJTpO4",
  authDomain: "templar-portal-database.firebaseapp.com",
  projectId: "templar-portal-database",
  appId: "1:20032048574:web:7ae106aa84d298c837fdef"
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
