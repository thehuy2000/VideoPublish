import { useCallback, useEffect, useRef, useState } from "react";
import type { AppState } from "../app/api.ts";
import type { Draft } from "../core/validation.ts";
import { api, messageOf } from "./api.ts";
import { Composer } from "./Composer.tsx";
import { needsAttention, Queue } from "./Queue.tsx";
import { Settings } from "./Settings.tsx";

type Page = "compose" | "queue" | "settings";
export type Run = (action: () => unknown) => Promise<boolean>;

const SAVE_DELAY_MS = 400;

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [page, setPage] = useState<Page>("compose");
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  useEffect(() => {
    const stopState = api.onState(setState);
    const stopNavigate = api.onNavigate(setPage);
    const showError = (error: unknown) => setMessage({ text: messageOf(error), isError: true });
    api.getState().then(setState, showError);
    api.loadDrafts().then(setDrafts, showError);
    return () => {
      stopState();
      stopNavigate();
    };
  }, []);

  // Tự lưu bài đang soạn, trừ lần đầu khi vừa đọc lên.
  const loaded = useRef(false);
  useEffect(() => {
    if (!drafts) return;
    if (!loaded.current) {
      loaded.current = true;
      return;
    }
    const timer = setTimeout(() => void api.saveDrafts(drafts), SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [drafts]);

  useEffect(() => {
    if (!message || message.isError) return;
    const timer = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  const run: Run = useCallback(async (action) => {
    try {
      await action();
      return true;
    } catch (error) {
      setMessage({ text: messageOf(error), isError: true });
      return false;
    }
  }, []);

  if (!state || !drafts) {
    return <div className="loading">{message?.text ?? "Đang mở…"}</div>;
  }

  const attention = state.posts.filter(needsAttention).length;
  const tab = (target: Page, label: string, count?: number) => (
    <button
      className="tab"
      aria-current={page === target ? "page" : undefined}
      onClick={() => setPage(target)}
    >
      {label}
      {count ? <span className="count">{count}</span> : null}
    </button>
  );

  return (
    <div className="app">
      <nav>
        {tab("compose", "Soạn bài", drafts.length)}
        {tab("queue", "Hàng đợi", attention)}
        {tab("settings", "Cài đặt")}
      </nav>
      {state.simulate && (
        <div className="banner">
          Đang ở chế độ mô phỏng: bài mới sẽ không được đăng thật.
          <button className="link" onClick={() => void run(() => api.setSimulate(false))}>
            Tắt mô phỏng
          </button>
        </div>
      )}
      <main>
        {page === "compose" && (
          <Composer
            state={state}
            drafts={drafts}
            setDrafts={(update) => setDrafts((current) => update(current ?? []))}
            run={run}
            onQueued={(count) => {
              setMessage({ text: `Đã đưa ${count} video vào hàng đợi.`, isError: false });
              setPage("queue");
            }}
            onOpenSettings={() => setPage("settings")}
          />
        )}
        {page === "queue" && <Queue state={state} run={run} onCompose={() => setPage("compose")} />}
        {page === "settings" && <Settings state={state} run={run} />}
      </main>
      {message && (
        <div className={message.isError ? "toast error" : "toast"} role="alert">
          <span>{message.text}</span>
          <button className="link" onClick={() => setMessage(null)}>
            Đóng
          </button>
        </div>
      )}
    </div>
  );
}
