import { FirebaseApp, getApp, getApps, initializeApp } from "firebase/app";
import { Auth, GoogleAuthProvider, getAuth } from "firebase/auth";
import { Firestore, getFirestore } from "firebase/firestore";

export const PROJECT_ID =
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "gen-lang-client-0236964086";

export const FIRESTORE_DATABASE_ID =
  process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID ||
  "ai-studio-android-roozchin-34c7fcf5-54c1-4518-a4ab-008fc84b5a65";

export const ADMIN_EMAIL = "mirzae.uast@gmail.com";

const DEFAULT_WEB_API_KEY = "AIzaSyAx7KVM5LB0ykcl58iKrWgJaWDdWZD33hw";
const DEFAULT_WEB_APP_ID = "1:1074403246094:web:bad4607ac7d69d98a5fc5f";

const envApiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim();
const envAppId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim();

export const FIREBASE_WEB_API_KEY =
  envApiKey && envApiKey !== "YOUR_FIREBASE_WEB_API_KEY"
    ? envApiKey
    : DEFAULT_WEB_API_KEY;
const apiKey = FIREBASE_WEB_API_KEY;
const appId =
  envAppId && envAppId !== "YOUR_FIREBASE_WEB_APP_ID"
    ? envAppId
    : DEFAULT_WEB_APP_ID;
const authDomain =
  process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() ||
  `${PROJECT_ID}.firebaseapp.com`;

export const isFirebaseConfigured = apiKey.length > 0 && appId.length > 0;

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;

if (isFirebaseConfigured) {
  app = getApps().length
    ? getApp()
    : initializeApp({
        apiKey,
        authDomain,
        projectId: PROJECT_ID,
        storageBucket: `${PROJECT_ID}.firebasestorage.app`,
        messagingSenderId: "1074403246094",
        appId,
      });
  auth = getAuth(app);
  // Explicitly target the provisioned named Firestore Enterprise database
  db = getFirestore(app, FIRESTORE_DATABASE_ID);
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export { app, auth, db };
