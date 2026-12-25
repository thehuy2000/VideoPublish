import type { Platform, Post, PostEdit } from "../core/types.ts";
import type { Draft } from "../core/validation.ts";

export interface VideoFile {
  file: string;
  name: string;
  size: number;
  fingerprint: string;
  duplicates: { platform: Platform; createdAt: number }[];
}

export interface Account {
  /** Rỗng khi chưa nhập khóa. */
  clientId: string;
  connected: boolean;
  /** Tên kênh hoặc tên tài khoản. */
  name: string | null;
  /** Các Trang Facebook được quyền đăng. Rỗng với nơi khác. */
  pages: { id: string; name: string }[];
  pageId: string | null;
}

export type PostView = Omit<Post, "resume"> & { progress?: number };

export interface AppState {
  posts: PostView[];
  accounts: Record<Platform, Account>;
  simulate: boolean;
  openAtLogin: boolean;
  /** false: hệ điều hành không có kho khóa, dữ liệu đăng nhập chỉ được che sơ sài. */
  secureStorage: boolean;
}

/** Các hàm giao diện được phép gọi ở tiến trình chính. */
export interface MainApi {
  getState(): AppState;
  pickVideos(kind: "files" | "folder"): Promise<VideoFile[]>;
  readVideos(paths: string[]): Promise<VideoFile[]>;
  loadDrafts(): Promise<Draft[]>;
  saveDrafts(drafts: Draft[]): void;
  enqueue(drafts: Draft[]): void;
  retryPost(id: number): void;
  publishPostNow(id: number): void;
  editPost(id: number, changes: PostEdit): void;
  markPostDone(id: number): void;
  removePost(id: number): void;
  openPost(id: number): Promise<void>;
  showPostFile(id: number): void;
  copyText(text: string): void;
  openLink(url: string): Promise<void>;
  saveKeys(platform: Platform, clientId: string, clientSecret: string): void;
  connect(platform: Platform): Promise<void>;
  cancelConnect(platform: Platform): void;
  disconnect(platform: Platform): void;
  selectPage(id: string): void;
  setSimulate(on: boolean): void;
  setOpenAtLogin(on: boolean): Promise<void>;
}

export const MAIN_METHODS = [
  "getState",
  "pickVideos",
  "readVideos",
  "loadDrafts",
  "saveDrafts",
  "enqueue",
  "retryPost",
  "publishPostNow",
  "editPost",
  "markPostDone",
  "removePost",
  "openPost",
  "showPostFile",
  "copyText",
  "openLink",
  "saveKeys",
  "connect",
  "cancelConnect",
  "disconnect",
  "selectPage",
  "setSimulate",
  "setOpenAtLogin",
] as const satisfies readonly (keyof MainApi)[];

export type Reply = { ok: true; value: unknown } | { ok: false; message: string };

type Asynchronous<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => Promise<Awaited<R>> : never;
};

export type RendererApi = Asynchronous<MainApi> & {
  pathOf(file: File): string;
  onState(listener: (state: AppState) => void): () => void;
  onNavigate(listener: (page: "queue") => void): () => void;
};
