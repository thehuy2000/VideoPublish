import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { NewPost, Platform, Post, PostStatus } from "./types.ts";

/** Mỗi phần tử nâng dữ liệu lên một phiên bản. Chỉ thêm vào cuối, không sửa phần tử cũ. */
const MIGRATIONS = [
  `
  CREATE TABLE posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    platform TEXT NOT NULL,
    file TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    privacy TEXT NOT NULL,
    madeForKids INTEGER NOT NULL,
    syntheticMedia INTEGER NOT NULL,
    publishAt INTEGER,
    status TEXT NOT NULL DEFAULT 'queued',
    attempts INTEGER NOT NULL DEFAULT 0,
    nextRunAt INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    note TEXT,
    remoteId TEXT,
    resume TEXT,
    simulated INTEGER NOT NULL,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX posts_status ON posts (status);
  CREATE INDEX posts_fingerprint ON posts (fingerprint);
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`,
  "ALTER TABLE posts ADD COLUMN format TEXT NOT NULL DEFAULT 'video'",
];

const NEW_POST_COLUMNS = [
  "platform",
  "file",
  "fingerprint",
  "title",
  "description",
  "privacy",
  "madeForKids",
  "syntheticMedia",
  "format",
  "publishAt",
  "simulated",
] as const satisfies readonly (keyof NewPost)[];

type Changes = Partial<Omit<Post, "id" | "createdAt">>;

export class Store {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;");
    const { user_version: version } = this.db.prepare("PRAGMA user_version").get() as {
      user_version: number;
    };
    if (version > MIGRATIONS.length) {
      throw new Error("Dữ liệu được tạo bởi phiên bản mới hơn. Hãy cập nhật ứng dụng.");
    }
    if (version < MIGRATIONS.length) {
      this.transaction(() => {
        for (const migration of MIGRATIONS.slice(version)) this.db.exec(migration);
        this.db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
      });
    }
  }

  close(): void {
    this.db.close();
  }

  addPosts(posts: NewPost[], now: number): void {
    const insert = this.db.prepare(
      `INSERT INTO posts (${NEW_POST_COLUMNS.join(", ")}, createdAt)
       VALUES (${NEW_POST_COLUMNS.map(() => "?").join(", ")}, ?)`,
    );
    this.transaction(() => {
      for (const post of posts) {
        insert.run(...NEW_POST_COLUMNS.map((column) => toSql(post[column])), now);
      }
    });
  }

  getPost(id: number): Post | null {
    const row = this.db.prepare("SELECT * FROM posts WHERE id = ?").get(id);
    return row ? toPost(row) : null;
  }

  /** Mọi bài chưa xong, cùng những bài đã xong gần đây nhất. */
  listPosts(doneLimit = 200): Post[] {
    return this.db
      .prepare(
        `SELECT * FROM posts WHERE status != 'done' OR id IN
           (SELECT id FROM posts WHERE status = 'done' ORDER BY id DESC LIMIT ?)
         ORDER BY COALESCE(publishAt, createdAt), id`,
      )
      .all(doneLimit)
      .map(toPost);
  }

  /** Bài ở một trong các trạng thái này và đã đến lượt xử lý, giờ sớm nhất trước. */
  duePosts(statuses: PostStatus[], now: number): Post[] {
    return this.db
      .prepare(
        `SELECT * FROM posts
         WHERE status IN (${statuses.map(() => "?").join(", ")}) AND nextRunAt <= ?
         ORDER BY COALESCE(publishAt, createdAt), id`,
      )
      .all(...statuses, now)
      .map(toPost);
  }

  /** Lần gần nhất file này được đưa vào hàng đợi hoặc đã đăng, theo từng nền tảng. */
  findDuplicates(fingerprint: string): { platform: Platform; createdAt: number }[] {
    return this.db
      .prepare(
        `SELECT platform, MAX(createdAt) AS createdAt FROM posts
         WHERE fingerprint = ? AND simulated = 0
           AND (remoteId IS NOT NULL OR status NOT IN ('failed', 'missed'))
         GROUP BY platform`,
      )
      .all(fingerprint) as unknown as { platform: Platform; createdAt: number }[];
  }

  updatePost(id: number, changes: Changes): void {
    const entries = Object.entries(changes);
    if (entries.length === 0) return;
    this.db
      .prepare(`UPDATE posts SET ${entries.map(([key]) => `${key} = ?`).join(", ")} WHERE id = ?`)
      .run(...entries.map(([, value]) => toSql(value)), id);
  }

  removePost(id: number): void {
    this.db.prepare("DELETE FROM posts WHERE id = ?").run(id);
  }


  getSetting(key: string): string | null {
    const row = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    return row ? (row.value as string) : null;
  }

  setSetting(key: string, value: string | null): void {
    if (value === null) this.db.prepare("DELETE FROM settings WHERE key = ?").run(key);
    else this.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(key, value);
  }

  private transaction(work: () => void): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      work();
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}

function toSql(value: unknown): SQLInputValue {
  if (value === undefined) return null;
  return typeof value === "boolean" ? Number(value) : (value as SQLInputValue);
}

function toPost(row: Record<string, unknown>): Post {
  return {
    ...row,
    madeForKids: Boolean(row.madeForKids),
    syntheticMedia: Boolean(row.syntheticMedia),
    simulated: Boolean(row.simulated),
  } as unknown as Post;
}
