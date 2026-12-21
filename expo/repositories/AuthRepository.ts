import { auth, db } from '@/lib/firebase';
import { User, ID } from '@/types';
import * as AppleAuthentication from 'expo-apple-authentication';
import { Platform } from 'react-native';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  sendPasswordResetEmail,
  onAuthStateChanged,
  OAuthProvider,
  signInWithCredential,
  updateProfile as fbUpdateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  getDocs,
  collection,
  query,
  where,
} from 'firebase/firestore';

type ProfileDoc = {
  id: string;
  handle: string;
  display_name: string;
  avatar_url?: string;
  bio?: string;
  email?: string;
  is_verified?: boolean;
  follower_count?: number;
  following_count?: number;
  created_at?: string;
  updated_at?: string;
};

function profileToUser(p: ProfileDoc, email = ''): User {
  return {
    id: p.id,
    handle: p.handle,
    email: p.email || email,
    displayName: p.display_name,
    avatar: p.avatar_url,
    bio: p.bio,
    isVerified: p.is_verified,
    followerCount: p.follower_count ?? 0,
    followingCount: p.following_count ?? 0,
    createdAt: p.created_at ? new Date(p.created_at).getTime() : Date.now(),
  };
}

class AuthRepository {
  private currentUser: User | null = null;

  /**
   * Resolves once Firebase has restored (or confirmed the absence of) a
   * persisted session. Loads the matching profile into `currentUser`.
   */
  async initialize(): Promise<void> {
    return new Promise<void>((resolve) => {
      const unsub = onAuthStateChanged(auth, async (fbUser) => {
        unsub();
        try {
          if (fbUser) {
            const profile = await this.getProfileById(fbUser.uid);
            this.currentUser = profile
              ? { ...profile, email: fbUser.email || profile.email }
              : await this.ensureProfile(fbUser);
          } else {
            this.currentUser = null;
          }
        } catch (error) {
          console.error('Failed to initialize auth:', error);
          this.currentUser = null;
        }
        resolve();
      });
    });
  }

  /** Subscribe to auth state changes; returns unsubscribe fn. */
  onAuthChange(cb: (user: User | null) => void): () => void {
    return onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        const profile = await this.getProfileById(fbUser.uid);
        this.currentUser = profile
          ? { ...profile, email: fbUser.email || profile.email }
          : await this.ensureProfile(fbUser);
      } else {
        this.currentUser = null;
      }
      cb(this.currentUser);
    });
  }

  private async getProfileById(id: string): Promise<User | null> {
    try {
      const snap = await getDoc(doc(db, 'profiles', id));
      if (!snap.exists()) return null;
      return profileToUser({ ...(snap.data() as ProfileDoc), id: snap.id });
    } catch (error) {
      console.error('Error fetching profile:', error);
      return null;
    }
  }

  /** Create a profile doc for a Firebase user that doesn't have one yet. */
  private async ensureProfile(fbUser: FirebaseUser, displayNameOverride?: string): Promise<User> {
    const email = fbUser.email || '';
    const baseHandle = (email.split('@')[0] || 'user').toLowerCase().replace(/[^a-z0-9]/g, '');
    const handle = baseHandle || `user${Math.random().toString(36).substr(2, 4)}`;
    const displayName = displayNameOverride || fbUser.displayName || email.split('@')[0] || 'User';

    const profile: ProfileDoc = {
      id: fbUser.uid,
      handle,
      display_name: displayName,
      email,
      is_verified: false,
      follower_count: 0,
      following_count: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    await setDoc(doc(db, 'profiles', fbUser.uid), profile, { merge: true });
    this.currentUser = profileToUser(profile, email);
    return this.currentUser;
  }

  async signIn(email: string, password: string): Promise<User> {
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      const profile = await this.getProfileById(cred.user.uid);
      this.currentUser = profile
        ? { ...profile, email: cred.user.email || '' }
        : await this.ensureProfile(cred.user);
      return this.currentUser;
    } catch (error) {
      console.error('Sign in error:', error);
      throw error;
    }
  }

  async signUp(email: string, password: string, displayName: string): Promise<User> {
    try {
      console.log('Starting sign up process for:', email);
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      try {
        await fbUpdateProfile(cred.user, { displayName });
      } catch {
        // non-fatal
      }

      const handle = email.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '');
      const profile: ProfileDoc = {
        id: cred.user.uid,
        handle,
        display_name: displayName,
        email,
        is_verified: false,
        follower_count: 0,
        following_count: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      await setDoc(doc(db, 'profiles', cred.user.uid), profile);
      console.log('Profile created successfully');

      this.currentUser = profileToUser(profile, email);
      return this.currentUser;
    } catch (error) {
      console.error('Sign up error:', error);
      throw error;
    }
  }

  async signOut(): Promise<void> {
    try {
      await fbSignOut(auth);
      this.currentUser = null;
    } catch (error) {
      console.error('Sign out error:', error);
      throw error;
    }
  }

  getCurrentUser(): User | null {
    return this.currentUser;
  }

  async updateProfile(updates: Partial<User>): Promise<User> {
    if (!this.currentUser) throw new Error('No user logged in');
    try {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (updates.handle !== undefined) patch.handle = updates.handle;
      if (updates.displayName !== undefined) patch.display_name = updates.displayName;
      if (updates.avatar !== undefined) patch.avatar_url = updates.avatar;
      if (updates.bio !== undefined) patch.bio = updates.bio;

      await updateDoc(doc(db, 'profiles', this.currentUser.id), patch);
      this.currentUser = { ...this.currentUser, ...updates };
      return this.currentUser;
    } catch (error) {
      console.error('Update profile error:', error);
      throw error;
    }
  }

  async checkHandleAvailability(handle: string): Promise<boolean> {
    try {
      const snap = await getDocs(
        query(collection(db, 'profiles'), where('handle', '==', handle.toLowerCase())),
      );
      return snap.empty; // available if no match
    } catch (error) {
      return true; // assume available on error
    }
  }

  async searchUsers(queryStr: string): Promise<User[]> {
    if (!queryStr.trim()) return [];
    try {
      // Firestore has no ILIKE/contains; fetch profiles and filter client-side.
      const snap = await getDocs(collection(db, 'profiles'));
      const q = queryStr.toLowerCase();
      return snap.docs
        .map((d) => ({ ...(d.data() as ProfileDoc), id: d.id }))
        .filter(
          (p) =>
            p.handle?.toLowerCase().includes(q) ||
            p.display_name?.toLowerCase().includes(q),
        )
        .slice(0, 10)
        .map((p) => profileToUser(p));
    } catch (error) {
      console.error('Search users error:', error);
      return [];
    }
  }

  async getUserById(id: ID): Promise<User | null> {
    return this.getProfileById(id);
  }

  async signInWithApple(): Promise<User> {
    if (Platform.OS !== 'ios') {
      throw new Error('Apple Sign-In is only available on iOS');
    }
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });

      if (!credential.identityToken) {
        throw new Error('No identity token received from Apple');
      }

      const provider = new OAuthProvider('apple.com');
      const firebaseCredential = provider.credential({
        idToken: credential.identityToken,
      });

      const result = await signInWithCredential(auth, firebaseCredential);
      const fbUser = result.user;

      let profile = await this.getProfileById(fbUser.uid);
      if (!profile) {
        const displayName = credential.fullName
          ? `${credential.fullName.givenName || ''} ${credential.fullName.familyName || ''}`.trim()
          : fbUser.email?.split('@')[0] || 'User';
        this.currentUser = await this.ensureProfile(fbUser, displayName);
        return this.currentUser;
      }

      this.currentUser = { ...profile, email: fbUser.email || '' };
      return this.currentUser;
    } catch (error) {
      console.error('Apple sign in error:', error);
      throw error;
    }
  }

  async searchUsersByEmail(email: string): Promise<User[]> {
    // Email isn't queryable across other users; reuse handle/name search.
    return this.searchUsers(email);
  }

  async resetPassword(email: string): Promise<void> {
    try {
      await sendPasswordResetEmail(auth, email);
    } catch (error) {
      console.error('Reset password error:', error);
      throw error;
    }
  }
}

export const authRepository = new AuthRepository();
