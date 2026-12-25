import { useState } from "react";
import type { AppState } from "../app/api.ts";
import { PLATFORM_NAMES, type Platform } from "../core/types.ts";
import { api } from "./api.ts";
import type { Run } from "./App.tsx";
import { Field } from "./Composer.tsx";

const REDIRECT_URIS: Partial<Record<Platform, string>> = {
  tiktok: "http://127.0.0.1:3455/callback/",
  facebook: "https://www.facebook.com/connect/login_success.html",
};
const KEY_FIELDS = {
  youtube: {
    id: "Client ID",
    secret: "Client secret",
    link: "https://console.cloud.google.com/auth/clients",
    linkLabel: "Mở Google Cloud Console",
    steps: [
      "Tạo một project mới, rồi bật YouTube Data API v3 trong API Library.",
      "Trong Google Auth Platform, điền tên ứng dụng và email, chọn đối tượng External.",
      "Vào Audience, bấm Publish app. Nếu bỏ qua, cứ 7 ngày bạn phải đăng nhập lại.",
      "Vào Clients, bấm Create client, chọn loại Desktop app.",
      "Chép Client ID và Client secret vào hai ô bên dưới.",
      "Khi đăng nhập, Google báo ứng dụng chưa xác minh. Bấm Advanced để đi tiếp, rồi tích đủ các ô quyền.",
    ],
  },
  tiktok: {
    id: "Client key",
    secret: "Client secret",
    link: "https://developers.tiktok.com/apps/",
    linkLabel: "Mở TikTok for Developers",
    steps: [
      "Tạo ứng dụng trong Manage apps, rồi gạt nút cạnh tên sang Sandbox và tạo một sandbox.",
      "Thêm Login Kit, chọn Desktop và điền Redirect URI ở dưới, đúng từng ký tự.",
      "Thêm Content Posting API, với hai quyền video.upload và user.info.basic. Bấm Apply changes.",
      "Trong Sandbox settings, thêm tài khoản TikTok của bạn vào Target users. Có thể mất đến một giờ mới có hiệu lực.",
      "Chép Client key và Client secret của sandbox vào hai ô bên dưới.",
    ],
  },
  facebook: {
    id: "App ID",
    secret: "App secret",
    link: "https://developers.facebook.com/apps/",
    linkLabel: "Mở Meta for Developers",
    steps: [
      "Cần có một Trang Facebook. Facebook không cho ứng dụng đăng lên trang cá nhân.",
      "Tạo ứng dụng với use case “Manage everything on your Page”, rồi thêm quyền pages_manage_posts và pages_read_engagement.",
      "Trong Facebook Login for Business > Settings, bật đăng nhập từ trình duyệt nhúng (Embedded Browser OAuth Login) và điền Redirect URI ở dưới.",
      "Vào App settings > Basic, chép App ID và App secret vào hai ô bên dưới.",
      "Đăng nhập bằng tài khoản quản lý cả ứng dụng lẫn Trang, và chọn Trang muốn đăng.",
      "Chuyển ứng dụng sang chế độ Live (cần địa chỉ trang chính sách riêng tư). Ở chế độ Development, bài đăng chỉ mình bạn thấy.",
    ],
  },
};

export function Settings({ state, run }: { state: AppState; run: Run }) {
  return (
    <div className="settings">
      {!state.secureStorage && (
        <p className="warning">
          Máy này không có kho khóa (như GNOME Keyring hoặc KWallet), nên khóa và phiên đăng nhập chỉ
          được che sơ sài. Hãy cài một kho khóa trước khi kết nối tài khoản thật.
        </p>
      )}
      <AccountCard platform="youtube" state={state} run={run} />
      <AccountCard platform="tiktok" state={state} run={run} />
      <AccountCard platform="facebook" state={state} run={run} />
      <section>
        <h2>Ứng dụng</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={state.simulate}
            onChange={(event) => void run(() => api.setSimulate(event.target.checked))}
          />
          Chế độ mô phỏng
        </label>
        <p className="hint">Dùng thử mọi chức năng mà không gửi gì lên mạng. Không cần khóa.</p>
        <label className="check">
          <input
            type="checkbox"
            checked={state.openAtLogin}
            onChange={(event) => void run(() => api.setOpenAtLogin(event.target.checked))}
          />
          Tự chạy khi mở máy
        </label>
        <p className="hint">
          Đóng cửa sổ thì ứng dụng vẫn chạy ở khay hệ thống. Cần chạy sẵn thì TikTok mới gửi đúng giờ.
        </p>
      </section>
    </div>
  );
}

function AccountCard({ platform, state, run }: { platform: Platform; state: AppState; run: Run }) {
  const account = state.accounts[platform];
  const fields = KEY_FIELDS[platform];
  const redirectUri = REDIRECT_URIS[platform];
  const [editing, setEditing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [clientId, setClientId] = useState(account.clientId);
  const [clientSecret, setClientSecret] = useState("");
  const showKeys = editing || !account.clientId;

  const connect = async () => {
    setConnecting(true);
    await run(() => api.connect(platform));
    setConnecting(false);
  };

  return (
    <section>
      <h2>{PLATFORM_NAMES[platform]}</h2>
      {showKeys ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => api.saveKeys(platform, clientId, clientSecret)).then((saved) => {
              if (!saved) return;
              setClientSecret("");
              setEditing(false);
            });
          }}
        >
          <details>
            <summary>Cách lấy khóa</summary>
            <ol>
              {fields.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </details>
          <button type="button" className="link" onClick={() => void run(() => api.openLink(fields.link))}>
            {fields.linkLabel}
          </button>
          {redirectUri && (
            <p className="hint">
              Redirect URI cần đăng ký: <code>{redirectUri}</code>{" "}
              <button
                type="button"
                className="link"
                onClick={() => void run(() => api.copyText(redirectUri))}
              >
                Sao chép
              </button>
            </p>
          )}
          <Field label={fields.id}>
            <input value={clientId} onChange={(event) => setClientId(event.target.value)} />
          </Field>
          <Field label={fields.secret}>
            <input
              type="password"
              value={clientSecret}
              onChange={(event) => setClientSecret(event.target.value)}
            />
          </Field>
          <div className="row">
            <button className="primary" disabled={!clientId.trim() || !clientSecret.trim()}>
              Lưu khóa
            </button>
            {editing && (
              <button type="button" onClick={() => setEditing(false)}>
                Hủy
              </button>
            )}
          </div>
        </form>
      ) : (
        <>
          <p>
            {account.connected
              ? `Đã kết nối ${account.name ?? ""}`
              : connecting
                ? "Đăng nhập trong cửa sổ vừa mở, rồi quay lại đây."
                : "Đã có khóa, chưa đăng nhập."}
          </p>
          {account.pageId && (
            <Field label="Đăng lên Trang">
              <select
                value={account.pageId}
                onChange={(event) => void run(() => api.selectPage(event.target.value))}
              >
                {account.pages.map((page) => (
                  <option key={page.id} value={page.id}>
                    {page.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="row">
            {account.connected ? (
              <button onClick={() => void run(() => api.disconnect(platform))}>Ngắt kết nối</button>
            ) : connecting ? (
              <button onClick={() => void run(() => api.cancelConnect(platform))}>Hủy</button>
            ) : (
              <button className="primary" onClick={() => void connect()}>
                Đăng nhập {PLATFORM_NAMES[platform]}
              </button>
            )}
            <button className="link" onClick={() => setEditing(true)}>
              Đổi khóa
            </button>
          </div>
        </>
      )}
    </section>
  );
}
