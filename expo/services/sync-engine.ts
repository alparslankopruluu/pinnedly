import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import React from 'react';
import { auth, db } from '@/lib/firebase';
import {
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where,
  type QueryConstraint,
} from 'firebase/firestore';

// Types for sync operations
export type SyncOperation = {
  id: string;
  type: 'CREATE' | 'UPDATE' | 'DELETE';
  table: string;
  data: any;
  timestamp: number;
  retryCount: number;
  userId?: string;
};

export type SyncStatus = {
  isOnline: boolean;
  lastSyncTime: number;
  pendingOperations: number;
  syncInProgress: boolean;
};

export type ConflictResolution = 'local' | 'remote' | 'merge';

// Owner-scoped tables: a row "belongs" to the user via owner_id.
const OWNER_TABLES = new Set(['projects', 'bookmarks', 'notes', 'todos', 'bookmark_lists']);

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

class SyncEngine {
  private syncQueue: SyncOperation[] = [];
  private isOnline: boolean = true;
  private syncInProgress: boolean = false;
  private listeners: ((status: SyncStatus) => void)[] = [];

  constructor() {
    this.initializeNetworkListener();
    this.loadSyncQueue();
    this.startPeriodicSync();
  }

  // ---- auth helper (Firebase) ----
  private getUid(): string | null {
    return auth.currentUser?.uid ?? null;
  }

  // Initialize network connectivity listener
  private initializeNetworkListener() {
    if (Platform.OS === 'web') {
      window.addEventListener('online', () => {
        this.isOnline = true;
        if (this.getUid()) this.processSyncQueue();
        this.notifyListeners();
      });
      window.addEventListener('offline', () => {
        this.isOnline = false;
        this.notifyListeners();
      });
      this.isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    } else {
      // TODO(Faz 4): integrate @react-native-community/netinfo for real native
      // connectivity. For now assume online and rely on Firestore error fallback.
      this.isOnline = true;
    }
  }

  // Load sync queue from local storage
  private async loadSyncQueue() {
    try {
      const queueData = await AsyncStorage.getItem('sync_queue');
      if (queueData) {
        this.syncQueue = JSON.parse(queueData);
        console.log(`Loaded ${this.syncQueue.length} operations from sync queue`);
      }
    } catch (error) {
      console.error('Failed to load sync queue:', error);
    }
  }

  private async saveSyncQueue() {
    try {
      await AsyncStorage.setItem('sync_queue', JSON.stringify(this.syncQueue));
    } catch (error) {
      console.error('Failed to save sync queue:', error);
    }
  }

  // Add operation to sync queue
  public async queueOperation(operation: Omit<SyncOperation, 'id' | 'timestamp' | 'retryCount'>) {
    const syncOp: SyncOperation = {
      ...operation,
      id: `sync_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      timestamp: Date.now(),
      retryCount: 0,
    };

    this.syncQueue.push(syncOp);
    await this.saveSyncQueue();
    console.log(`Queued ${operation.type} operation for ${operation.table}`);

    if (this.isOnline) {
      this.processSyncQueue();
    }
    this.notifyListeners();
  }

  // Process sync queue
  public async processSyncQueue() {
    if (!this.isOnline || this.syncInProgress || this.syncQueue.length === 0) {
      return;
    }

    this.syncInProgress = true;
    this.notifyListeners();
    console.log(`Processing ${this.syncQueue.length} sync operations`);

    const processedOperations: string[] = [];

    for (const operation of this.syncQueue) {
      try {
        await this.executeOperation(operation);
        processedOperations.push(operation.id);
        console.log(`Successfully synced operation ${operation.id}`);
      } catch (error) {
        console.error(`Failed to sync operation ${operation.id}:`, error);
        operation.retryCount++;
        if (operation.retryCount >= 3) {
          console.warn(`Removing operation ${operation.id} after 3 failed attempts`);
          processedOperations.push(operation.id);
        }
      }
    }

    this.syncQueue = this.syncQueue.filter((op) => !processedOperations.includes(op.id));
    await this.saveSyncQueue();
    await AsyncStorage.setItem('last_sync_time', Date.now().toString());

    this.syncInProgress = false;
    this.notifyListeners();
  }

  // Execute individual sync operation against Firestore
  private async executeOperation(operation: SyncOperation) {
    const { type, table, data } = operation;
    console.log(`Executing ${type} operation for ${table}:`, data.id);

    if (!this.getUid()) {
      throw new Error('User not authenticated');
    }

    try {
      const ref = doc(db, table, String(data.id));
      switch (type) {
        case 'CREATE':
        case 'UPDATE':
          // merge:true upserts (creates if missing, patches otherwise)
          await setDoc(ref, data, { merge: true });
          break;
        case 'DELETE':
          await deleteDoc(ref);
          break;
      }
      console.log(`Successfully executed ${type} operation for ${table}:`, data.id);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Failed to execute ${type} operation for ${table}:`, msg);
      throw new Error(`${type} operation failed: ${msg}`);
    }
  }

  // Build the set of project ids the current user can access (owned + member of)
  private async getAccessibleProjectIds(uid: string): Promise<string[]> {
    const ids = new Set<string>();
    try {
      const owned = await getDocs(query(collection(db, 'projects'), where('owner_id', '==', uid)));
      owned.forEach((d) => ids.add(d.id));
      const memberships = await getDocs(
        query(collection(db, 'project_members'), where('user_id', '==', uid)),
      );
      memberships.forEach((d) => {
        const pid = (d.data() as any).project_id;
        if (pid) ids.add(String(pid));
      });
    } catch (error) {
      console.warn('Failed to compute accessible project ids:', error);
    }
    return Array.from(ids);
  }

  // Run a query and return docs with id merged in
  private async runQuery(table: string, constraints: QueryConstraint[]): Promise<any[]> {
    const snap = await getDocs(query(collection(db, table), ...constraints));
    return snap.docs.map((d) => ({ ...(d.data() as any), id: d.id }));
  }

  // Fetch rows for a table scoped to what the current user can read
  private async fetchScoped(table: string, uid: string): Promise<any[]> {
    if (table === 'profiles') {
      // Profiles are publicly readable to authenticated users
      return this.runQuery('profiles', []);
    }

    if (OWNER_TABLES.has(table)) {
      if (table === 'projects') {
        const accessibleIds = await this.getAccessibleProjectIds(uid);
        const owned = await this.runQuery('projects', [where('owner_id', '==', uid)]);
        const byId = new Map<string, any>(owned.map((p) => [p.id, p]));
        const missing = accessibleIds.filter((id) => !byId.has(id));
        for (const ids of chunk(missing, 10)) {
          if (ids.length === 0) continue;
          const rows = await this.runQuery('projects', [where('__name__', 'in', ids)]);
          rows.forEach((r) => byId.set(r.id, r));
        }
        return Array.from(byId.values());
      }
      return this.runQuery(table, [where('owner_id', '==', uid)]);
    }

    if (table === 'tasks' || table === 'project_members') {
      const accessibleIds = await this.getAccessibleProjectIds(uid);
      if (accessibleIds.length === 0) return [];
      const rows: any[] = [];
      for (const ids of chunk(accessibleIds, 10)) {
        rows.push(...(await this.runQuery(table, [where('project_id', 'in', ids)])));
      }
      return rows;
    }

    if (table === 'list_followers') {
      return this.runQuery('list_followers', [where('user_id', '==', uid)]);
    }

    if (table === 'shares') {
      const recv = await this.runQuery('shares', [where('user_id', '==', uid)]);
      const sent = await this.runQuery('shares', [where('created_by', '==', uid)]);
      const byId = new Map<string, any>();
      [...recv, ...sent].forEach((s) => byId.set(s.id, s));
      return Array.from(byId.values());
    }

    // default: owner scope
    return this.runQuery(table, [where('owner_id', '==', uid)]);
  }

  // Sync data from remote to local
  public async syncFromRemote(table: string) {
    if (!this.isOnline) {
      console.log('Cannot sync from remote: offline');
      return;
    }
    const uid = this.getUid();
    if (!uid) {
      console.warn(`User not authenticated, skipping sync for ${table}`);
      return;
    }
    try {
      console.log(`Starting sync from remote for table: ${table}`);
      const data = await this.fetchScoped(table, uid);
      if (data.length > 0) {
        await AsyncStorage.setItem(`local_${table}`, JSON.stringify(data));
        console.log(`Synced ${data.length} records from ${table}`);
      } else {
        console.log(`No records to sync for ${table}`);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Failed to sync from remote ${table}:`, msg);
      throw new Error(`Failed to sync from remote ${table}: ${msg}`);
    }
  }

  // Get data with offline-first approach
  public async getData(table: string, useCache: boolean = true): Promise<any[]> {
    try {
      console.log(`Getting data for table: ${table}, online: ${this.isOnline}`);

      if (this.isOnline) {
        const uid = this.getUid();
        if (!uid) {
          console.warn(`User not authenticated, using local cache for ${table}`);
        } else {
          try {
            const data = await this.fetchScoped(table, uid);
            await AsyncStorage.setItem(`local_${table}`, JSON.stringify(data));
            console.log(`Fetched ${data.length} records from remote for ${table}`);
            return data;
          } catch (remoteError) {
            const msg = remoteError instanceof Error ? remoteError.message : String(remoteError);
            console.warn(`Remote fetch failed for ${table}, falling back to local:`, msg);
          }
        }
      }

      if (useCache) {
        const localData = await AsyncStorage.getItem(`local_${table}`);
        if (localData) {
          const parsed = JSON.parse(localData);
          console.log(`Serving ${parsed.length} records from local cache for ${table}`);
          return parsed;
        }
      }

      console.log(`No data available for ${table}`);
      return [];
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Failed to get data for ${table}:`, msg);
      return [];
    }
  }

  // Create data with offline support
  public async createData(table: string, data: any) {
    try {
      console.log(`Creating data for table: ${table}`);
      const timestamp = Date.now();
      const userId = this.getUid();

      const dataWithTimestamp = {
        ...data,
        id: data.id || `local_${timestamp}_${Math.random().toString(36).substr(2, 9)}`,
        owner_id: data.owner_id || userId || 'local_user',
        created_at: new Date(timestamp).toISOString(),
        updated_at: new Date(timestamp).toISOString(),
      };

      await this.updateLocalData(table, dataWithTimestamp, 'CREATE');

      if (userId) {
        await this.queueOperation({ type: 'CREATE', table, data: dataWithTimestamp });
      } else {
        console.log('No authenticated user, data stored locally only');
      }

      console.log(`Data created successfully for ${table}:`, dataWithTimestamp.id);
      return dataWithTimestamp;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Failed to create data for ${table}:`, msg);
      throw new Error(`Failed to create data for ${table}: ${msg}`);
    }
  }

  // Update data with offline support
  public async updateData(table: string, id: string, updates: any) {
    const timestamp = Date.now();
    const dataWithTimestamp = {
      ...updates,
      id,
      updated_at: new Date(timestamp).toISOString(),
    };

    await this.updateLocalData(table, dataWithTimestamp, 'UPDATE');
    await this.queueOperation({ type: 'UPDATE', table, data: dataWithTimestamp });
    return dataWithTimestamp;
  }

  // Delete data with offline support
  public async deleteData(table: string, id: string) {
    await this.updateLocalData(table, { id }, 'DELETE');
    await this.queueOperation({ type: 'DELETE', table, data: { id } });
  }

  // Update local data storage
  private async updateLocalData(table: string, data: any, operation: 'CREATE' | 'UPDATE' | 'DELETE') {
    try {
      const localData = await AsyncStorage.getItem(`local_${table}`);
      let records: any[] = localData ? JSON.parse(localData) : [];

      switch (operation) {
        case 'CREATE':
          records.push(data);
          break;
        case 'UPDATE': {
          const idx = records.findIndex((r) => r.id === data.id);
          if (idx >= 0) records[idx] = { ...records[idx], ...data };
          break;
        }
        case 'DELETE':
          records = records.filter((r) => r.id !== data.id);
          break;
      }

      await AsyncStorage.setItem(`local_${table}`, JSON.stringify(records));
    } catch (error) {
      console.error(`Failed to update local data for ${table}:`, error);
    }
  }

  // Resolve conflicts using last-write-wins strategy
  public async resolveConflicts(table: string, localData: any, remoteData: any): Promise<any> {
    const localTime = new Date(localData.updated_at).getTime();
    const remoteTime = new Date(remoteData.updated_at).getTime();
    if (localTime > remoteTime) {
      console.log(`Conflict resolved: keeping local version for ${table}:${localData.id}`);
      return localData;
    }
    console.log(`Conflict resolved: keeping remote version for ${table}:${remoteData.id}`);
    return remoteData;
  }

  // Start periodic sync (every 30 seconds when online)
  private startPeriodicSync() {
    setInterval(() => {
      if (this.isOnline && !this.syncInProgress && this.getUid()) {
        this.processSyncQueue();
      }
    }, 30000);
  }

  public getSyncStatus(): SyncStatus {
    return {
      isOnline: this.isOnline,
      lastSyncTime: 0,
      pendingOperations: this.syncQueue.length,
      syncInProgress: this.syncInProgress,
    };
  }

  public onSyncStatusChange(callback: (status: SyncStatus) => void) {
    this.listeners.push(callback);
    return () => {
      this.listeners = this.listeners.filter((listener) => listener !== callback);
    };
  }

  private notifyListeners() {
    const status = this.getSyncStatus();
    this.listeners.forEach((listener) => listener(status));
  }

  // Force full sync
  public async forceSync() {
    if (!this.isOnline) {
      throw new Error('Cannot force sync while offline');
    }
    if (!this.getUid()) {
      console.warn('User not authenticated, skipping force sync');
      return;
    }
    console.log('Starting force sync...');
    const tables = [
      'profiles', 'projects', 'tasks', 'project_members',
      'bookmarks', 'notes', 'bookmark_lists', 'todos', 'list_followers', 'shares',
    ];
    for (const table of tables) {
      try {
        await this.syncFromRemote(table);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        console.error(`Failed to sync table ${table}:`, msg);
      }
    }
    await this.processSyncQueue();
    console.log('Force sync completed');
  }

  public async getCurrentUserId(): Promise<string | null> {
    return this.getUid();
  }

  // Clear all local data (for logout)
  public async clearLocalData() {
    const tables = [
      'profiles', 'projects', 'tasks', 'project_members',
      'bookmarks', 'notes', 'bookmark_lists', 'todos', 'list_followers', 'shares',
    ];
    for (const table of tables) {
      await AsyncStorage.removeItem(`local_${table}`);
    }
    this.syncQueue = [];
    await this.saveSyncQueue();
    console.log('Local data cleared');
  }
}

// Export singleton instance
export const syncEngine = new SyncEngine();

// React hook for sync status
export const useSyncStatus = () => {
  const [status, setStatus] = React.useState<SyncStatus>(syncEngine.getSyncStatus());
  React.useEffect(() => {
    const unsubscribe = syncEngine.onSyncStatusChange(setStatus);
    return unsubscribe;
  }, []);
  return status;
};

// React hook for offline-first data fetching
export const useOfflineData = (table: string) => {
  const [data, setData] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const fetchData = React.useCallback(async () => {
    try {
      setLoading(true);
      const result = await syncEngine.getData(table);
      setData(result);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [table]);

  React.useEffect(() => {
    fetchData();
  }, [fetchData]);

  return { data, loading, error, refetch: fetchData };
};
