import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  // @ts-ignore - getReactNativePersistence is exported from firebase/auth but
  // missing from some type bundles; it exists at runtime.
  getReactNativePersistence,
  type Auth,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

/**
 * Firebase configuration.
 *
 * Values are read from Expo public env vars (EXPO_PUBLIC_*) so they can be set
 * via `.env` without committing secrets. See `.env.example` and FIREBASE_SETUP.md.
 *
 * NOTE: Firebase web config values (apiKey etc.) are NOT secrets in the
 * traditional sense — security is enforced by Firestore Security Rules + App
 * Check, not by hiding the apiKey. But keeping them in env keeps the repo clean.
 */
const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? '',
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? '',
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID ?? '',
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId,
);

if (!isFirebaseConfigured) {
  console.warn(
    '[firebase] Missing EXPO_PUBLIC_FIREBASE_* env vars. ' +
      'Auth and Firestore will not work until you configure them (see FIREBASE_SETUP.md).',
  );
}

// Initialize (or reuse) the Firebase app singleton.
const app: FirebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);

// Auth: on native we need AsyncStorage-backed persistence; on web getAuth is fine.
let auth: Auth;
if (Platform.OS === 'web') {
  auth = getAuth(app);
} else {
  try {
    auth = initializeAuth(app, {
      persistence: getReactNativePersistence(AsyncStorage),
    });
  } catch {
    // initializeAuth throws if already initialized (e.g. Fast Refresh) — fall back.
    auth = getAuth(app);
  }
}

const db: Firestore = getFirestore(app);

export { app, auth, db };

/**
 * Lightweight connectivity / configuration check used at app startup.
 * Mirrors the old `initializeDatabase` from lib/supabase.ts so callers don't change.
 */
export const initializeDatabase = async (): Promise<boolean> => {
  try {
    if (!isFirebaseConfigured) {
      console.warn('Firebase not configured, continuing in offline mode');
      return false;
    }
    console.log('Firebase initialized. Auth + Firestore ready.');
    return true;
  } catch (error) {
    console.error('Firebase initialization error:', error);
    return false;
  }
};
