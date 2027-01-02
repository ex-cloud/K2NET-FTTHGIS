import { Capacitor } from "@capacitor/core";
import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from "@capacitor-community/sqlite";
import {
  registerFieldStorageDriver,
  type FieldStorageDriver,
  type FieldSyncMetaRecord,
  type OfflinePackRecord,
  type OutboxMutationRecord,
  type PendingPhotoRecord,
} from "@tenant-field/lib/field-ops";

const SQLITE_DB_NAME = "k2net_field_ops_native";

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS offline_packs (
  scope_key TEXT PRIMARY KEY NOT NULL,
  downloaded_at INTEGER NOT NULL,
  selected_project_id TEXT,
  payload_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS outbox_mutations (
  client_mutation_id TEXT PRIMARY KEY NOT NULL,
  scope_key TEXT NOT NULL,
  sync_state TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  payload_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_outbox_scope ON outbox_mutations(scope_key);
CREATE TABLE IF NOT EXISTS pending_photos (
  photo_id TEXT PRIMARY KEY NOT NULL,
  scope_key TEXT NOT NULL,
  client_mutation_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  uploaded_object_key TEXT,
  blob_base64 TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_photos_scope ON pending_photos(scope_key);
CREATE INDEX IF NOT EXISTS idx_photos_mutation ON pending_photos(client_mutation_id);
CREATE TABLE IF NOT EXISTS sync_meta (
  scope_key TEXT PRIMARY KEY NOT NULL,
  payload_json TEXT NOT NULL
);
`;

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || "image/jpeg" });
}

export class SqliteFieldStorageDriver implements FieldStorageDriver {
  readonly driverName = "capacitor-sqlite";
  private readonly conn: SQLiteDBConnection;

  constructor(conn: SQLiteDBConnection) {
    this.conn = conn;
  }

  async saveOfflinePack(record: OfflinePackRecord): Promise<void> {
    await this.conn.run(
      `INSERT OR REPLACE INTO offline_packs (scope_key, downloaded_at, selected_project_id, payload_json)
       VALUES (?, ?, ?, ?)`,
      [record.scopeKey, record.downloadedAt, record.selectedProjectId, JSON.stringify(record.pack)]
    );
  }

  async getOfflinePack(scopeKey: string): Promise<OfflinePackRecord | null> {
    const res = await this.conn.query(
      `SELECT scope_key, downloaded_at, selected_project_id, payload_json FROM offline_packs WHERE scope_key = ?`,
      [scopeKey]
    );
    const row = res.values?.[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      scopeKey: String(row.scope_key),
      downloadedAt: Number(row.downloaded_at),
      selectedProjectId: row.selected_project_id ? String(row.selected_project_id) : null,
      pack: JSON.parse(String(row.payload_json)),
    };
  }

  async listAllOfflinePacks(): Promise<OfflinePackRecord[]> {
    const res = await this.conn.query(
      `SELECT scope_key, downloaded_at, selected_project_id, payload_json FROM offline_packs`
    );
    return (res.values ?? []).map((raw) => {
      const row = raw as Record<string, unknown>;
      return {
        scopeKey: String(row.scope_key),
        downloadedAt: Number(row.downloaded_at),
        selectedProjectId: row.selected_project_id ? String(row.selected_project_id) : null,
        pack: JSON.parse(String(row.payload_json)),
      };
    });
  }

  async putOutboxMutation(record: OutboxMutationRecord): Promise<void> {
    await this.conn.run(
      `INSERT OR REPLACE INTO outbox_mutations (client_mutation_id, scope_key, sync_state, created_at, payload_json)
       VALUES (?, ?, ?, ?, ?)`,
      [
        record.clientMutationId,
        record.scopeKey,
        record.syncState,
        record.createdAt,
        JSON.stringify(record),
      ]
    );
  }

  async listOutboxMutations(scopeKey: string): Promise<OutboxMutationRecord[]> {
    const res = await this.conn.query(
      `SELECT payload_json FROM outbox_mutations WHERE scope_key = ? ORDER BY created_at ASC`,
      [scopeKey]
    );
    return (res.values ?? []).map(
      (raw) => JSON.parse(String((raw as Record<string, unknown>).payload_json)) as OutboxMutationRecord
    );
  }

  async getOutboxMutation(clientMutationId: string): Promise<OutboxMutationRecord | null> {
    const res = await this.conn.query(
      `SELECT payload_json FROM outbox_mutations WHERE client_mutation_id = ?`,
      [clientMutationId]
    );
    const row = res.values?.[0] as Record<string, unknown> | undefined;
    return row ? (JSON.parse(String(row.payload_json)) as OutboxMutationRecord) : null;
  }

  async deleteOutboxMutation(clientMutationId: string): Promise<void> {
    await this.conn.run(`DELETE FROM outbox_mutations WHERE client_mutation_id = ?`, [
      clientMutationId,
    ]);
    await this.conn.run(`DELETE FROM pending_photos WHERE client_mutation_id = ?`, [
      clientMutationId,
    ]);
  }

  async savePendingPhoto(record: PendingPhotoRecord): Promise<void> {
    const b64 = await blobToBase64(record.blob);
    await this.conn.run(
      `INSERT OR REPLACE INTO pending_photos
       (photo_id, scope_key, client_mutation_id, project_id, file_name, mime_type, size_bytes, created_at, uploaded_object_key, blob_base64)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.photoId,
        record.scopeKey,
        record.clientMutationId,
        record.projectId,
        record.fileName,
        record.mimeType,
        record.sizeBytes,
        record.createdAt,
        record.uploadedObjectKey,
        b64,
      ]
    );
  }

  async getPendingPhoto(photoId: string): Promise<PendingPhotoRecord | null> {
    const res = await this.conn.query(`SELECT * FROM pending_photos WHERE photo_id = ?`, [photoId]);
    const row = res.values?.[0] as Record<string, unknown> | undefined;
    return row ? this.mapPhotoRow(row) : null;
  }

  async listPendingPhotos(scopeKey: string): Promise<PendingPhotoRecord[]> {
    const res = await this.conn.query(`SELECT * FROM pending_photos WHERE scope_key = ?`, [scopeKey]);
    return (res.values ?? []).map((raw) => this.mapPhotoRow(raw as Record<string, unknown>));
  }

  async deletePendingPhoto(photoId: string): Promise<void> {
    await this.conn.run(`DELETE FROM pending_photos WHERE photo_id = ?`, [photoId]);
  }

  async getSyncMeta(scopeKey: string): Promise<FieldSyncMetaRecord | null> {
    const res = await this.conn.query(`SELECT payload_json FROM sync_meta WHERE scope_key = ?`, [
      scopeKey,
    ]);
    const row = res.values?.[0] as Record<string, unknown> | undefined;
    return row ? (JSON.parse(String(row.payload_json)) as FieldSyncMetaRecord) : null;
  }

  async saveSyncMeta(record: FieldSyncMetaRecord): Promise<void> {
    await this.conn.run(`INSERT OR REPLACE INTO sync_meta (scope_key, payload_json) VALUES (?, ?)`, [
      record.scopeKey,
      JSON.stringify(record),
    ]);
  }

  async purgeScope(scopeKey: string): Promise<void> {
    await this.conn.run(`DELETE FROM offline_packs WHERE scope_key = ?`, [scopeKey]);
    await this.conn.run(`DELETE FROM outbox_mutations WHERE scope_key = ?`, [scopeKey]);
    await this.conn.run(`DELETE FROM pending_photos WHERE scope_key = ?`, [scopeKey]);
    await this.conn.run(`DELETE FROM sync_meta WHERE scope_key = ?`, [scopeKey]);
  }

  async clearAll(): Promise<void> {
    await this.conn.execute(
      `DELETE FROM offline_packs; DELETE FROM outbox_mutations; DELETE FROM pending_photos; DELETE FROM sync_meta;`
    );
  }

  private mapPhotoRow(row: Record<string, unknown>): PendingPhotoRecord {
    const mimeType = String(row.mime_type || "image/jpeg");
    return {
      photoId: String(row.photo_id),
      scopeKey: String(row.scope_key),
      clientMutationId: String(row.client_mutation_id),
      projectId: String(row.project_id || ""),
      fileName: String(row.file_name),
      mimeType,
      sizeBytes: Number(row.size_bytes),
      createdAt: Number(row.created_at),
      uploadedObjectKey: row.uploaded_object_key ? String(row.uploaded_object_key) : null,
      blob: base64ToBlob(String(row.blob_base64 || ""), mimeType),
    };
  }
}

let sqliteInitialized = false;

async function openOrRetrieveSqliteDb(sqlite: SQLiteConnection): Promise<SQLiteDBConnection> {
  const consistency = await sqlite.checkConnectionsConsistency();
  const isConn = (await sqlite.isConnection(SQLITE_DB_NAME, false)).result;
  if (consistency.result && isConn) {
    const existing = await sqlite.retrieveConnection(SQLITE_DB_NAME, false);
    await existing.open();
    return existing;
  }
  try {
    const encDb = await sqlite.createConnection(SQLITE_DB_NAME, true, "secret", 1, false);
    await encDb.open();
    return encDb;
  } catch (encErr) {
    console.warn("[mobile-field] Encrypted SQLite init failed; retrying standard SQLite:", encErr);
    try {
      await sqlite.closeConnection(SQLITE_DB_NAME, false);
    } catch {
      // ignore cleanup error
    }
    const plainDb = await sqlite.createConnection(SQLITE_DB_NAME, false, "no-encryption", 1, false);
    await plainDb.open();
    return plainDb;
  }
}

/**
 * Activates Native SQLite storage when running inside Android/iOS Capacitor shell.
 * Browser preview automatically retains IndexedDB without error.
 */
export async function initializeNativeSqliteStorage(): Promise<boolean> {
  if (sqliteInitialized) return true;
  if (!Capacitor.isNativePlatform()) {
    return false;
  }
  try {
    const sqlite = new SQLiteConnection(CapacitorSQLite);
    const db = await openOrRetrieveSqliteDb(sqlite);
    await db.execute(SCHEMA_SQL);
    registerFieldStorageDriver(new SqliteFieldStorageDriver(db));
    sqliteInitialized = true;
    return true;
  } catch (err) {
    console.warn("[mobile-field] Native SQLite unavailable; falling back to IndexedDB:", err);
    return false;
  }
}
