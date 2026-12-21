import { auth, db } from '@/lib/firebase';
import { BookmarkList, ID } from '@/types';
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

type ListDoc = {
  id: string;
  name: string;
  description?: string;
  is_public: boolean;
  owner_id: string;
  follower_count?: number;
  created_at?: string;
  updated_at?: string;
};

function mapList(d: ListDoc): BookmarkList {
  return {
    id: d.id,
    name: d.name,
    description: d.description,
    isPublic: d.is_public,
    ownerId: d.owner_id,
    followerCount: d.follower_count ?? 0,
    bookmarks: [],
    createdAt: d.created_at ? new Date(d.created_at).getTime() : Date.now(),
    updatedAt: d.updated_at ? new Date(d.updated_at).getTime() : Date.now(),
  };
}

class BookmarkListRepository {
  async createList(name: string, description?: string, isPublic: boolean = false): Promise<BookmarkList> {
    try {
      const user = auth.currentUser;
      if (!user) throw new Error('User not authenticated');

      const ref = doc(collection(db, 'bookmark_lists'));
      const now = new Date().toISOString();
      const data: ListDoc = {
        id: ref.id,
        name: name.trim(),
        description: description?.trim(),
        is_public: isPublic,
        owner_id: user.uid,
        follower_count: 0,
        created_at: now,
        updated_at: now,
      };
      await setDoc(ref, data);
      return mapList(data);
    } catch (error) {
      console.error('Create list error:', error);
      throw error;
    }
  }

  async getMyLists(): Promise<BookmarkList[]> {
    try {
      const user = auth.currentUser;
      if (!user) return [];
      const snap = await getDocs(
        query(collection(db, 'bookmark_lists'), where('owner_id', '==', user.uid)),
      );
      return snap.docs
        .map((d) => mapList({ ...(d.data() as ListDoc), id: d.id }))
        .sort((a, b) => b.createdAt - a.createdAt);
    } catch (error) {
      console.error('Get my lists error:', error);
      return [];
    }
  }

  async getPublicLists(limitCount: number = 20): Promise<BookmarkList[]> {
    try {
      const snap = await getDocs(
        query(collection(db, 'bookmark_lists'), where('is_public', '==', true)),
      );
      return snap.docs
        .map((d) => mapList({ ...(d.data() as ListDoc), id: d.id }))
        .sort((a, b) => b.followerCount - a.followerCount)
        .slice(0, limitCount);
    } catch (error) {
      console.error('Get public lists error:', error);
      return [];
    }
  }

  async getListById(id: ID): Promise<BookmarkList | null> {
    try {
      const snap = await getDoc(doc(db, 'bookmark_lists', id));
      if (!snap.exists()) return null;
      return mapList({ ...(snap.data() as ListDoc), id: snap.id });
    } catch (error) {
      console.error('Get list by id error:', error);
      return null;
    }
  }

  async updateList(
    id: ID,
    updates: Partial<Pick<BookmarkList, 'name' | 'description' | 'isPublic'>>,
  ): Promise<BookmarkList> {
    try {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (updates.name !== undefined) patch.name = updates.name.trim();
      if (updates.description !== undefined) patch.description = updates.description?.trim();
      if (updates.isPublic !== undefined) patch.is_public = updates.isPublic;

      await updateDoc(doc(db, 'bookmark_lists', id), patch);
      const updated = await this.getListById(id);
      if (!updated) throw new Error('List not found after update');
      return updated;
    } catch (error) {
      console.error('Update list error:', error);
      throw error;
    }
  }

  async deleteList(id: ID): Promise<void> {
    try {
      await deleteDoc(doc(db, 'bookmark_lists', id));
    } catch (error) {
      console.error('Delete list error:', error);
      throw error;
    }
  }

  async followList(listId: ID): Promise<void> {
    try {
      const user = auth.currentUser;
      if (!user) throw new Error('User not authenticated');
      const ref = doc(collection(db, 'list_followers'));
      await setDoc(ref, {
        id: ref.id,
        list_id: listId,
        user_id: user.uid,
        created_at: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Follow list error:', error);
      throw error;
    }
  }

  async unfollowList(listId: ID): Promise<void> {
    try {
      const user = auth.currentUser;
      if (!user) throw new Error('User not authenticated');
      const snap = await getDocs(
        query(
          collection(db, 'list_followers'),
          where('list_id', '==', listId),
          where('user_id', '==', user.uid),
        ),
      );
      await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
    } catch (error) {
      console.error('Unfollow list error:', error);
      throw error;
    }
  }

  async isFollowingList(listId: ID): Promise<boolean> {
    try {
      const user = auth.currentUser;
      if (!user) return false;
      const snap = await getDocs(
        query(
          collection(db, 'list_followers'),
          where('list_id', '==', listId),
          where('user_id', '==', user.uid),
        ),
      );
      return !snap.empty;
    } catch (error) {
      return false;
    }
  }

  async getFollowedLists(): Promise<BookmarkList[]> {
    try {
      const user = auth.currentUser;
      if (!user) return [];
      const followsSnap = await getDocs(
        query(collection(db, 'list_followers'), where('user_id', '==', user.uid)),
      );
      const listIds = followsSnap.docs.map((d) => (d.data() as any).list_id).filter(Boolean);
      const lists = await Promise.all(listIds.map((id: string) => this.getListById(id)));
      return lists.filter((l): l is BookmarkList => !!l);
    } catch (error) {
      console.error('Get followed lists error:', error);
      return [];
    }
  }

  async searchPublicLists(queryStr: string): Promise<BookmarkList[]> {
    if (!queryStr.trim()) return [];
    try {
      const all = await this.getPublicLists(100);
      const q = queryStr.toLowerCase();
      return all
        .filter(
          (l) =>
            l.name.toLowerCase().includes(q) ||
            (l.description || '').toLowerCase().includes(q),
        )
        .slice(0, 20);
    } catch (error) {
      console.error('Search public lists error:', error);
      return [];
    }
  }
}

export const bookmarkListRepository = new BookmarkListRepository();
