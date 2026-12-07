import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  catalogKind,
  catalogSnapshot,
  type CatalogSnapshot,
} from "../../../packages/protocol/src/catalog.js";
import {
  activityEntry,
  documentEntry,
  GatewayError,
  sendRecord,
} from "../../../packages/protocol/src/wire.js";

type DocumentEntry = z.infer<typeof documentEntry>;
type ActivityEntry = z.infer<typeof activityEntry>;
export class Storage {
  private readonly db;
  private panelCatalogCache?: ReturnType<Storage["readPanelCatalogs"]>;

  constructor(directory: string) {
    const path = join(directory, "workspace.sqlite");
    this.db = new DatabaseSync(path);
    if (process.platform !== "win32") chmodSync(path, 0o600);
    this.db.exec(`
      PRAGMA busy_timeout = 2500;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS document (ref TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS activity (id TEXT PRIMARY KEY, started TEXT NOT NULL, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS catalog (id TEXT PRIMARY KEY, name TEXT NOT NULL, doc TEXT NOT NULL, version INTEGER NOT NULL, updated TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS snapshot (
        id TEXT NOT NULL REFERENCES catalog(id) ON DELETE CASCADE, version INTEGER NOT NULL, value TEXT NOT NULL,
        PRIMARY KEY (id, version)
      );
      CREATE TABLE IF NOT EXISTS entry (
        catalog TEXT NOT NULL REFERENCES catalog(id) ON DELETE CASCADE, id TEXT NOT NULL, kind TEXT NOT NULL,
        name TEXT NOT NULL COLLATE NOCASE, value TEXT NOT NULL, PRIMARY KEY (catalog, kind, id)
      );
      CREATE INDEX IF NOT EXISTS entry_name ON entry(catalog, name);
      CREATE INDEX IF NOT EXISTS activity_time ON activity(started);
    `);
  }

  close() {
    this.db.close();
  }

  documents(): DocumentEntry[] {
    return this.db
      .prepare("SELECT value FROM document ORDER BY rowid DESC LIMIT 100")
      .all()
      .map(({ value }) => ({
        ...documentEntry.parse(JSON.parse(String(value))),
        status: "disconnected",
      }));
  }

  document(entry: DocumentEntry) {
    this.db
      .prepare(
        "INSERT INTO document VALUES (?, ?) ON CONFLICT(ref) DO UPDATE SET value = excluded.value",
      )
      .run(entry.ref, JSON.stringify(entry));
  }

  activity(): ActivityEntry[] {
    return this.db
      .prepare("SELECT value FROM activity ORDER BY started DESC LIMIT 60")
      .all()
      .map(({ value }) => {
        const entry = activityEntry.parse(JSON.parse(String(value)));
        return entry.status === "running"
          ? { ...entry, status: "unknown", code: "OPERATION_STATE_UNKNOWN" }
          : entry;
      });
  }

  log(entry: ActivityEntry) {
    this.db
      .prepare(
        "INSERT INTO activity VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value",
      )
      .run(entry.id, entry.startedAt, JSON.stringify(entry));
    this.db.exec(
      "DELETE FROM activity WHERE id IN (SELECT id FROM activity ORDER BY started DESC LIMIT -1 OFFSET 500)",
    );
  }

  catalogs() {
    return z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          documentRef: z.string(),
          version: z.number(),
          updatedAt: z.string(),
          count: z.number(),
        }),
      )
      .parse(
        this.db
          .prepare(
            `
      SELECT id, name, doc AS documentRef, version, updated AS updatedAt,
        (SELECT COUNT(*) FROM entry WHERE catalog = catalog_table.id) AS count
      FROM catalog AS catalog_table ORDER BY updated DESC LIMIT 100
    `,
          )
          .all(),
      );
  }

  panelCatalogs() {
    return (this.panelCatalogCache ??= this.readPanelCatalogs());
  }

  private readPanelCatalogs() {
    const scopes = this.db
      .prepare(
        `
      SELECT catalog.id, json_extract(snapshot.value, '$.pages') AS pages,
        json_extract(snapshot.value, '$.complete') AS complete
      FROM catalog JOIN snapshot USING (id, version)
    `,
      )
      .all();
    const byId = new Map(scopes.map((row) => [row.id, row]));
    return this.catalogs().map((catalog) => {
      const scope = byId.get(catalog.id);
      return {
        ...catalog,
        pages: scope
          ? catalogSnapshot.shape.pages.parse(JSON.parse(String(scope.pages)))
          : undefined,
        complete: scope ? scope.complete === 1 : undefined,
      };
    });
  }

  snapshot(id: string, version?: number): CatalogSnapshot {
    const row =
      version === undefined
        ? this.db
            .prepare(
              "SELECT value FROM snapshot WHERE id = ? ORDER BY version DESC LIMIT 1",
            )
            .get(id)
        : this.db
            .prepare("SELECT value FROM snapshot WHERE id = ? AND version = ?")
            .get(id, version);
    if (!row)
      throw new GatewayError(
        "DOCUMENT_NOT_FOUND",
        "Catalog or snapshot version was not found.",
      );
    return catalogSnapshot.parse(JSON.parse(String(row.value)));
  }

  save(snapshot: CatalogSnapshot, existing?: string) {
    const payload = JSON.stringify(snapshot);
    if (Buffer.byteLength(payload) > 2_000_000)
      throw new GatewayError(
        "PAYLOAD_TOO_LARGE",
        "Catalog exceeds the 2 MB snapshot limit.",
      );
    const current = existing
      ? this.db
          .prepare("SELECT doc, version FROM catalog WHERE id = ?")
          .get(existing)
      : undefined;
    if (existing && !current)
      throw new GatewayError("DOCUMENT_NOT_FOUND", "Catalog was not found.");
    if (!existing && this.catalogs().length >= 100)
      throw new GatewayError("BUSY", "The 100-catalog limit has been reached.");
    if (current && current.doc !== snapshot.documentRef) {
      throw new GatewayError(
        "CONFLICT",
        "The catalog belongs to another document.",
      );
    }
    const catalogId = existing ?? randomUUID();
    const version = Number(current?.version ?? 0) + 1;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          "INSERT INTO catalog VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, version = excluded.version, updated = excluded.updated",
        )
        .run(
          catalogId,
          snapshot.name,
          snapshot.documentRef,
          version,
          snapshot.extractedAt,
        );
      this.db
        .prepare("INSERT INTO snapshot VALUES (?, ?, ?)")
        .run(catalogId, version, payload);
      this.db.prepare("DELETE FROM entry WHERE catalog = ?").run(catalogId);
      const insert = this.db.prepare(
        "INSERT INTO entry VALUES (?, ?, ?, ?, ?)",
      );
      for (const entry of snapshot.entries)
        insert.run(
          catalogId,
          entry.id,
          entry.kind,
          entry.name,
          JSON.stringify(entry),
        );
      this.db
        .prepare("DELETE FROM snapshot WHERE id = ? AND version <= ?")
        .run(catalogId, version - 10);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    this.panelCatalogCache = undefined;
    return {
      catalogId,
      version,
      count: snapshot.entries.length,
      complete: snapshot.complete,
      warnings: snapshot.warnings,
    };
  }

  search(
    id: string,
    query: string,
    kind: z.infer<typeof catalogKind> | undefined,
    offset: number,
    limit: number,
    live: boolean,
  ) {
    const meta = this.db
      .prepare("SELECT doc, version, updated FROM catalog WHERE id = ?")
      .get(id);
    if (!meta)
      throw new GatewayError("DOCUMENT_NOT_FOUND", "Catalog was not found.");
    const rows = this.db
      .prepare(
        `
      SELECT value FROM entry WHERE catalog = ? AND (? IS NULL OR kind = ?)
        AND instr(lower(name), lower(?)) > 0 ORDER BY name, kind, id LIMIT ? OFFSET ?
    `,
      )
      .all(id, kind ?? null, kind ?? null, query, limit + 1, offset);
    return {
      entries: rows.slice(0, limit).map(({ value }) => {
        const entry = sendRecord.parse(JSON.parse(String(value)));
        const extractedAt = entry.extractedAt ?? meta.updated;
        return {
          ...entry,
          sourceDocumentRef: meta.doc,
          catalogVersion: meta.version,
          extractedAt,
          stale: extractedAt !== meta.updated,
          sourceConnected: live,
          status: "cached",
        };
      }),
      nextOffset: rows.length > limit ? offset + limit : null,
    };
  }

  rename(id: string, name: string) {
    const result = this.db
      .prepare("UPDATE catalog SET name = ? WHERE id = ?")
      .run(name, id);
    if (!result.changes)
      throw new GatewayError("DOCUMENT_NOT_FOUND", "Catalog was not found.");
    this.panelCatalogCache = undefined;
    return { id, name };
  }

  delete(id: string) {
    this.panelCatalogCache = undefined;
    return {
      id,
      deleted: !!this.db.prepare("DELETE FROM catalog WHERE id = ?").run(id)
        .changes,
    };
  }
}
