import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  powerMonitor,
  powerSaveBlocker,
  protocol,
  shell,
  Tray,
} from "electron";
import { join } from "node:path";
import { Scheduler } from "../core/scheduler.ts";
import { Store } from "../core/store.ts";
import { PLATFORM_NAMES, type NewPost, type Platform, type Post } from "../core/types.ts";
import { validateDraft, VIDEO_TYPES, type Draft } from "../core/validation.ts";
import type { Publisher } from "../platforms/publisher.ts";
import { SimulatedPublisher } from "../platforms/simulatedPublisher.ts";
import { FacebookPublisher } from "../platforms/facebookPublisher.ts";
import { TikTokPublisher } from "../platforms/tiktokPublisher.ts";
import { YouTubePublisher } from "../platforms/youtubePublisher.ts";
import { Accounts } from "./accounts.ts";
import { MAIN_METHODS, type AppState, type MainApi, type Reply } from "./api.ts";
import { getOpenAtLogin, HIDDEN_FLAG, setOpenAtLogin } from "./openAtLogin.ts";
import { MEDIA_SCHEME, Videos } from "./videos.ts";

const STATE_INTERVAL_MS = 200;
const LINK_HOSTS = new Set([
  "console.cloud.google.com",
  "developers.tiktok.com",
  "developers.facebook.com",
  "studio.youtube.com",
]);
const distFile = (name: string) => join(app.getAppPath(), "dist", name);

app.commandLine.appendSwitch("lang", "vi"); // Ô chọn ngày giờ hiện kiểu Việt Nam.
app.setAppUserModelId("app.videopublish"); // Windows cần để hiện thông báo.
protocol.registerSchemesAsPrivileged([
  { scheme: MEDIA_SCHEME, privileges: { standard: true, stream: true } },
]);

let window: BrowserWindow | null = null;
let quitting = false;

if (app.requestSingleInstanceLock()) {
  app.on("second-instance", showWindow);
  app.whenReady().then(start, fail);
} else {
  app.quit();
}

function fail(error: unknown): void {
  dialog.showErrorBox("Video Publish không mở được", error instanceof Error ? error.message : String(error));
  app.exit(1);
}

function start(): void {
  const store = new Store(join(app.getPath("userData"), "video-publish.db"));
  const accounts = new Accounts(store);
  const videos = new Videos(store);
  protocol.handle(MEDIA_SCHEME, (request) => videos.serve(request));

  const ready = (platform: "youtube" | "tiktok") => async () => accounts.isReady(platform);
  const token = (platform: "youtube" | "tiktok") => () => accounts.getToken(platform);
  const publishers: Record<Platform, Publisher> = {
    youtube: new YouTubePublisher(ready("youtube"), token("youtube")),
    tiktok: new TikTokPublisher(ready("tiktok"), token("tiktok")),
    facebook: new FacebookPublisher(accounts.facebook),
  };
  const simulated = new SimulatedPublisher();
  const scheduler = new Scheduler({
    store,
    publisherFor: (platform, isSimulated) => (isSimulated ? simulated : publishers[platform]),
    onChange: () => {
      keepAwakeWhileUploading(scheduler.isUploading);
      pushState();
    },
    onStatus: notify,
  });

  const getState = (): AppState => ({
    posts: store.listPosts().map(({ resume: _, ...post }) => ({
      ...post,
      progress: scheduler.progressOf(post.id),
    })),
    accounts: {
      youtube: accounts.describe("youtube"),
      tiktok: accounts.describe("tiktok"),
      facebook: accounts.describe("facebook"),
    },
    simulate: store.getSetting("simulate") === "1",
    openAtLogin: getOpenAtLogin(),
    secureStorage: accounts.secureStorage,
  });

  let stateTimer: NodeJS.Timeout | undefined;
  function pushState(): void {
    stateTimer ??= setTimeout(() => {
      stateTimer = undefined;
      if (!quitting) window?.webContents.send("state", getState());
    }, STATE_INTERVAL_MS);
  }

  const api: MainApi = {
    getState,
    async pickVideos(kind) {
      const { filePaths } = await dialog.showOpenDialog(window!, {
        properties: kind === "files" ? ["openFile", "multiSelections"] : ["openDirectory"],
        filters: [{ name: "Video", extensions: Object.keys(VIDEO_TYPES).map((type) => type.slice(1)) }],
      });
      return videos.read(filePaths);
    },
    readVideos: (paths) => videos.read(paths),
    async loadDrafts() {
      const drafts = JSON.parse(store.getSetting("drafts") ?? "[]") as Draft[];
      // Bỏ những file không còn, và mở lại quyền xem trước cho những file còn.
      const files = new Set((await videos.read(drafts.map((draft) => draft.file))).map(({ file }) => file));
      return drafts
        .filter((draft) => files.has(draft.file))
        // Bài soạn từ phiên bản cũ thiếu những trường được thêm sau.
        .map((draft) => ({ ...NEW_DRAFT_FIELDS, ...draft }));
    },
    saveDrafts: (drafts) => store.setSetting("drafts", JSON.stringify(drafts)),
    enqueue(drafts) {
      for (const draft of drafts) {
        const [problem] = validateDraft(draft);
        if (problem) throw new Error(`${draft.name}: ${problem}`);
      }
      const simulate = store.getSetting("simulate") === "1";
      store.addPosts(drafts.flatMap((draft) => toPosts(draft, simulate)), Date.now());
      void scheduler.tick();
    },
    retryPost: (id) => scheduler.retry(id),
    publishPostNow: (id) => scheduler.publishNow(id),
    editPost: (id, changes) => scheduler.edit(id, changes),
    markPostDone: (id) => scheduler.markDone(id),
    removePost: (id) => scheduler.remove(id),
    async openPost(id) {
      const post = store.getPost(id);
      if (!post?.remoteId || post.platform === "tiktok") return;
      const [first, second] = post.remoteId.split("/").map(encodeURIComponent);
      await shell.openExternal(
        post.platform === "youtube"
          ? `https://studio.youtube.com/video/${first}/edit`
          : post.format === "reel"
            ? `https://www.facebook.com/reel/${second}`
            : `https://www.facebook.com/${first}/videos/${second}`,
      );
    },
    showPostFile(id) {
      const post = store.getPost(id);
      if (post) shell.showItemInFolder(post.file);
    },
    copyText: (text) => clipboard.writeText(text),
    async openLink(url) {
      const { protocol: scheme, host } = new URL(url);
      if (scheme === "https:" && LINK_HOSTS.has(host)) await shell.openExternal(url);
    },
    saveKeys: (platform, id, secret) => accounts.saveKeys(platform, id, secret),
    async connect(platform) {
      await accounts.connect(platform, window);
      showWindow();
      void scheduler.tick();
    },
    cancelConnect: (platform) => accounts.cancelConnect(platform),
    disconnect: (platform) => accounts.disconnect(platform),
    selectPage: (id) => accounts.selectPage(id),
    setSimulate: (on) => store.setSetting("simulate", on ? "1" : null),
    setOpenAtLogin,
  };
  for (const method of MAIN_METHODS) {
    ipcMain.handle(`api:${method}`, async (_event, ...args): Promise<Reply> => {
      try {
        const value = await (api[method] as (...args: unknown[]) => unknown)(...args);
        if (method !== "getState" && method !== "saveDrafts") pushState();
        return { ok: true, value };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    });
  }

  Menu.setApplicationMenu(process.platform === "darwin" ? macMenu() : null);
  createTray();
  createWindow(!process.argv.includes(HIDDEN_FLAG));
  app.on("activate", showWindow);
  app.on("window-all-closed", () => {}); // Vẫn chạy nền để đăng đúng giờ.
  powerMonitor.on("resume", () => void scheduler.tick());
  scheduler.start();

  let stopped = false;
  app.on("before-quit", (event) => {
    quitting = true;
    if (stopped) return;
    event.preventDefault();
    void scheduler.stop().finally(() => {
      stopped = true;
      store.close();
      app.quit();
    });
  });
}

const NEW_DRAFT_FIELDS = {
  facebook: false,
  facebookText: "",
  facebookFormat: "video",
  width: null,
  height: null,
} satisfies Partial<Draft>;

function toPosts(draft: Draft, simulated: boolean): NewPost[] {
  const shared = {
    file: draft.file,
    fingerprint: draft.fingerprint,
    title: draft.title.trim(),
    privacy: draft.privacy,
    madeForKids: draft.madeForKids,
    syntheticMedia: draft.syntheticMedia,
    format: "video" as const,
    publishAt: draft.publishAt,
    simulated,
  };
  const posts: NewPost[] = [];
  if (draft.youtube) posts.push({ ...shared, platform: "youtube", description: draft.description });
  if (draft.tiktok) posts.push({ ...shared, platform: "tiktok", description: draft.caption });
  if (draft.facebook) {
    // Bài trên Trang luôn công khai.
    posts.push({
      ...shared,
      platform: "facebook",
      description: draft.facebookText,
      privacy: "public",
      format: draft.facebookFormat,
    });
  }
  return posts;
}

function createWindow(visible: boolean): void {
  window = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 860,
    minHeight: 560,
    show: false,
    title: "Video Publish",
    icon: distFile("icon.png"),
    webPreferences: {
      preload: distFile("preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      spellcheck: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  if (visible) window.once("ready-to-show", () => window?.show());
  window.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    window?.hide();
  });
  void window.loadFile(distFile("index.html"));
}

function showWindow(): void {
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

let tray: Tray | null = null; // Giữ tham chiếu, nếu không biểu tượng sẽ biến mất.
function createTray(): void {
  const icon = nativeImage.createFromPath(distFile("icon.png")).resize({ width: 18, height: 18 });
  tray = new Tray(icon);
  tray.setToolTip("Video Publish");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Mở Video Publish", click: showWindow },
      { type: "separator" },
      { label: "Thoát hẳn (ngừng đăng theo lịch)", click: () => app.quit() },
    ]),
  );
  if (process.platform !== "darwin") tray.on("click", showWindow);
}

function macMenu(): Menu {
  // Thiếu menu Edit thì macOS không nhận phím tắt sao chép và dán.
  return Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]);
}

let blocker: number | null = null;
function keepAwakeWhileUploading(uploading: boolean): void {
  if (uploading && blocker === null) blocker = powerSaveBlocker.start("prevent-app-suspension");
  if (!uploading && blocker !== null) {
    powerSaveBlocker.stop(blocker);
    blocker = null;
  }
}

function notify(post: Post): void {
  const messages: Partial<Record<Post["status"], string>> = {
    waiting_user: "Video đã vào hộp thư TikTok. Mở điện thoại để đăng.",
    failed: `Đăng ${PLATFORM_NAMES[post.platform]} bị lỗi: ${post.error}`,
    missed: `Đã lỡ giờ đăng ${PLATFORM_NAMES[post.platform]}. Mở ứng dụng để chọn giờ khác.`,
  };
  const body = messages[post.status];
  if (!body || !Notification.isSupported()) return;
  const title = `${post.simulated ? "[Mô phỏng] " : ""}${post.title}`;
  const notification = new Notification({ title, body });
  notification.on("click", () => {
    showWindow();
    window?.webContents.send("navigate", "queue");
  });
  notification.show();
}
