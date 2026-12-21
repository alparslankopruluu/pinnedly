import { auth, db } from '@/lib/firebase';
import { EntityShare, ShareRequest, SharePermission, ID, User } from '@/types';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
} from 'firebase/firestore';

type ProfileDoc = {
  id: string;
  handle: string;
  display_name: string;
  avatar_url?: string;
  bio?: string;
  is_verified?: boolean;
  follower_count?: number;
  following_count?: number;
  created_at?: string;
};

type ShareDoc = {
  id: string;
  entity_id: string;
  entity_type: 'note' | 'bookmark' | 'list' | 'project';
  user_id: string;
  permission: SharePermission;
  created_by: string;
  created_at?: string;
};

function mapProfileToUser(p: ProfileDoc): User {
  return {
    id: p.id,
    handle: p.handle,
    email: '',
    displayName: p.display_name,
    avatar: p.avatar_url,
    bio: p.bio,
    isVerified: p.is_verified,
    followerCount: p.follower_count ?? 0,
    followingCount: p.following_count ?? 0,
    createdAt: p.created_at ? new Date(p.created_at).getTime() : Date.now(),
  };
}

class SharingRepository {
  private async findUserByQuery(q: string): Promise<ProfileDoc | null> {
    const snap = await getDocs(collection(db, 'profiles'));
    const needle = q.toLowerCase();
    const match = snap.docs
      .map((d) => ({ ...(d.data() as ProfileDoc), id: d.id }))
      .find(
        (p) =>
          p.handle?.toLowerCase().includes(needle) ||
          p.display_name?.toLowerCase().includes(needle),
      );
    return match || null;
  }

  private async getProfile(id: string): Promise<ProfileDoc | null> {
    const snap = await getDoc(doc(db, 'profiles', id));
    if (!snap.exists()) return null;
    return { ...(snap.data() as ProfileDoc), id: snap.id };
  }

  private mapShare(d: ShareDoc, profile?: ProfileDoc | null): EntityShare {
    return {
      id: d.id,
      entityId: d.entity_id,
      entityType: d.entity_type,
      userId: d.user_id,
      permission: d.permission,
      createdBy: d.created_by,
      createdAt: d.created_at ? new Date(d.created_at).getTime() : Date.now(),
      user: profile ? mapProfileToUser(profile) : undefined,
    };
  }

  async shareEntity(request: ShareRequest, currentUserId: ID): Promise<EntityShare> {
    try {
      const targetUser = await this.findUserByQuery(request.userEmail);
      if (!targetUser) throw new Error('User not found');

      // Check if already shared
      const existing = await getDocs(
        query(
          collection(db, 'shares'),
          where('entity_id', '==', request.entityId),
          where('entity_type', '==', request.entityType),
          where('user_id', '==', targetUser.id),
        ),
      );
      if (!existing.empty) throw new Error('Entity already shared with this user');

      const ref = doc(collection(db, 'shares'));
      const data: ShareDoc = {
        id: ref.id,
        entity_id: request.entityId,
        entity_type: request.entityType,
        user_id: targetUser.id,
        permission: request.permission,
        created_by: currentUserId,
        created_at: new Date().toISOString(),
      };
      await setDoc(ref, data);
      return this.mapShare(data, targetUser);
    } catch (error) {
      console.error('Share entity error:', error);
      throw error;
    }
  }

  async getEntityShares(entityId: ID, entityType: string): Promise<EntityShare[]> {
    try {
      const snap = await getDocs(
        query(
          collection(db, 'shares'),
          where('entity_id', '==', entityId),
          where('entity_type', '==', entityType),
        ),
      );
      return Promise.all(
        snap.docs.map(async (d) => {
          const share = { ...(d.data() as ShareDoc), id: d.id };
          const profile = await this.getProfile(share.user_id);
          return this.mapShare(share, profile);
        }),
      );
    } catch (error) {
      console.error('Get entity shares error:', error);
      return [];
    }
  }

  async updateSharePermission(shareId: ID, permission: SharePermission): Promise<void> {
    try {
      await updateDoc(doc(db, 'shares', shareId), { permission });
    } catch (error) {
      console.error('Update share permission error:', error);
      throw error;
    }
  }

  async removeShare(shareId: ID): Promise<void> {
    try {
      await deleteDoc(doc(db, 'shares', shareId));
    } catch (error) {
      console.error('Remove share error:', error);
      throw error;
    }
  }

  async getUserShares(userId: ID): Promise<EntityShare[]> {
    try {
      const snap = await getDocs(
        query(collection(db, 'shares'), where('user_id', '==', userId)),
      );
      return Promise.all(
        snap.docs.map(async (d) => {
          const share = { ...(d.data() as ShareDoc), id: d.id };
          const profile = await this.getProfile(share.created_by);
          return this.mapShare(share, profile);
        }),
      );
    } catch (error) {
      console.error('Get user shares error:', error);
      return [];
    }
  }

  async checkPermission(
    entityId: ID,
    entityType: string,
    userId: ID,
  ): Promise<SharePermission | null> {
    try {
      const snap = await getDocs(
        query(
          collection(db, 'shares'),
          where('entity_id', '==', entityId),
          where('entity_type', '==', entityType),
          where('user_id', '==', userId),
        ),
      );
      if (snap.empty) return null;
      return (snap.docs[0].data() as ShareDoc).permission;
    } catch (error) {
      console.error('Check permission error:', error);
      return null;
    }
  }
}

export const sharingRepository = new SharingRepository();
