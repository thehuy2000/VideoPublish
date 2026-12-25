import { BrowserWindow, safeStorage, shell } from "electron";
import {
  getSavedAccessToken,
  login,
  LoginRequiredError,
  type OAuthProvider,
} from "../core/oauth.ts";
import type { Store } from "../core/store.ts";
import type { Tokens, TokenStore } from "../core/tokens.ts";
import { PLATFORM_NAMES, type Platform } from "../core/types.ts";
import { getFacebookPages, type FacebookPage } from "../platforms/facebook.ts";
import type { FacebookAccount } from "../platforms/facebookPublisher.ts";
import { getTikTokName, tiktokProvider } from "../platforms/tiktok.ts";
import { getYouTubeChannel, youtubeProvider } from "../platforms/youtube.ts";
import type { Account } from "./api.ts";
import { loginToFacebook } from "./facebookLogin.ts";

interface Keys {
  clientId: string;
  clientSecret: string;
}

/** Hai nơi dùng OAuth có refresh token. Facebook đăng nhập theo cách khác. */
type OAuthPlatform = Exclude<Platform, "facebook">;

const OAUTH = {
  youtube: { provider: youtubeProvider, getName: (token: string) => getYouTubeChannel(token) },
  tiktok: { provider: tiktokProvider, getName: (token: string) => getTikTokName(token) },
};

/** Khóa ứng dụng và phiên đăng nhập, mã hóa bằng kho khóa của hệ điều hành trước khi lưu. */
export class Accounts {
  readonly secureStorage: boolean;
  private readonly refreshing = new Map<Platform, Promise<string>>();
  private readonly logins = new Map<Platform, AbortController>();

  constructor(private readonly store: Store) {
    this.secureStorage = safeStorage.isEncryptionAvailable();
    // Linux không có kho khóa: vẫn cho dùng, nhưng giao diện sẽ cảnh báo.
    if (!this.secureStorage && process.platform === "linux") safeStorage.setUsePlainTextEncryption(true);
  }

  describe(platform: Platform): Account {
    const connected = this.isReady(platform);
    const pages = platform === "facebook" && connected ? this.pages() : [];
    return {
      clientId: this.read<Keys>(`keys.${platform}`)?.clientId ?? "",
      connected,
      name: this.store.getSetting(`name.${platform}`),
      pages: pages.map(({ id, name }) => ({ id, name })),
      pageId: pages.length > 0 ? this.facebook.currentPage().id : null,
    };
  }

  isReady(platform: Platform): boolean {
    return this.read(`keys.${platform}`) !== null && this.read(`tokens.${platform}`) !== null;
  }

  saveKeys(platform: Platform, clientId: string, clientSecret: string): void {
    const keys = { clientId: clientId.trim(), clientSecret: clientSecret.trim() };
    if (!keys.clientId || !keys.clientSecret) throw new Error("Nhập đủ cả hai khóa.");
    this.disconnect(platform);
    this.write(`keys.${platform}`, keys);
  }

  async connect(platform: Platform, parent: BrowserWindow | null): Promise<void> {
    this.cancelConnect(platform);
    const controller = new AbortController();
    this.logins.set(platform, controller);
    try {
      if (platform === "facebook") await this.connectFacebook(parent, controller.signal);
      else await this.connectOAuth(platform, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) throw error; // Người dùng tự hủy thì không phải lỗi.
    } finally {
      if (this.logins.get(platform) === controller) this.logins.delete(platform);
    }
  }

  cancelConnect(platform: Platform): void {
    this.logins.get(platform)?.abort();
  }

  disconnect(platform: Platform): void {
    this.cancelConnect(platform);
    this.store.setSetting(`tokens.${platform}`, null);
    this.store.setSetting(`name.${platform}`, null);
  }

  /** Các lượt gọi cùng lúc dùng chung một lần làm mới, vì TikTok đổi refresh token mỗi lần. */
  getToken(platform: OAuthPlatform): Promise<string> {
    let pending = this.refreshing.get(platform);
    if (!pending) {
      pending = this.loadToken(platform).finally(() => this.refreshing.delete(platform));
      this.refreshing.set(platform, pending);
    }
    return pending;
  }

  selectPage(id: string): void {
    if (this.facebook.findPage(id)) this.store.setSetting("facebookPage", id);
  }

  readonly facebook: FacebookAccount = {
    isReady: () => this.isReady("facebook"),
    currentPage: () => {
      const page =
        this.facebook.findPage(this.store.getSetting("facebookPage") ?? "") ?? this.pages()[0];
      if (!page) throw new LoginRequiredError("Facebook");
      return page;
    },
    findPage: (id) => this.pages().find((page) => page.id === id),
    expire: () => this.disconnect("facebook"),
  };

  private pages(): FacebookPage[] {
    return this.read<FacebookPage[]>("tokens.facebook") ?? [];
  }

  private async connectOAuth(platform: OAuthPlatform, signal: AbortSignal): Promise<void> {
    const openUrl = (url: string) => void shell.openExternal(url);
    const tokens = await login(this.provider(platform), openUrl, signal);
    const name = await OAUTH[platform].getName(tokens.accessToken);
    this.write(`tokens.${platform}`, tokens);
    this.store.setSetting(`name.${platform}`, name);
  }

  private async connectFacebook(parent: BrowserWindow | null, signal: AbortSignal): Promise<void> {
    const { clientId, clientSecret } = this.keys("facebook");
    const loginToken = await loginToFacebook(clientId, parent, signal);
    this.write("tokens.facebook", await getFacebookPages(clientId, clientSecret, loginToken));
  }

  private async loadToken(platform: OAuthPlatform): Promise<string> {
    const key = `tokens.${platform}`;
    const tokenStore: TokenStore = {
      load: async () => this.read<Tokens>(key),
      save: async (tokens) => this.write(key, tokens),
      clear: async () => this.store.setSetting(key, null),
    };
    return getSavedAccessToken(this.provider(platform), tokenStore);
  }

  private provider(platform: OAuthPlatform): OAuthProvider {
    const { clientId, clientSecret } = this.keys(platform);
    return OAUTH[platform].provider(clientId, clientSecret);
  }

  private keys(platform: Platform): Keys {
    const keys = this.read<Keys>(`keys.${platform}`);
    if (!keys) throw new LoginRequiredError(PLATFORM_NAMES[platform]);
    return keys;
  }

  private read<T>(key: string): T | null {
    const value = this.store.getSetting(key);
    if (value === null) return null;
    try {
      return JSON.parse(safeStorage.decryptString(Buffer.from(value, "base64"))) as T;
    } catch {
      return null; // Kho khóa đã đổi, ví dụ dữ liệu chép từ máy khác: coi như chưa nhập.
    }
  }

  private write(key: string, value: unknown): void {
    const encrypted = safeStorage.encryptString(JSON.stringify(value));
    this.store.setSetting(key, encrypted.toString("base64"));
  }
}
