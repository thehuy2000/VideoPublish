import { useEffect, useRef, useState } from "react";
import type { AppState, PostView } from "../app/api.ts";
import { PLATFORM_NAMES, type Platform } from "../core/types.ts";
import {
  countCharacters,
  TIKTOK_CAPTION_LIMIT,
  validateFacebookTime,
  validateTikTokCaption,
  validateYouTubeVideo,
  YOUTUBE_DESCRIPTION_LIMIT,
  YOUTUBE_TITLE_LIMIT,
} from "../core/validation.ts";
import { api } from "./api.ts";
import type { Run } from "./App.tsx";
import { Field, TimeInput } from "./Composer.tsx";
import { formatTime, nextHour } from "./format.ts";

export const needsAttention = ({ status }: PostView) =>
  status === "missed" || status === "failed" || status === "waiting_user";

const DESCRIPTION_LIMITS: Record<Platform, number | undefined> = {
  youtube: YOUTUBE_DESCRIPTION_LIMIT,
  tiktok: TIKTOK_CAPTION_LIMIT,
  facebook: undefined,
};

interface Props {
  state: AppState;
  run: Run;
  onCompose: () => void;
}

export function Queue({ state, run, onCompose }: Props) {
  const [editing, setEditing] = useState<PostView | null>(null);
  if (state.posts.length === 0) {
    return (
      <div className="empty">
        <h1>Chưa có bài nào trong hàng đợi</h1>
        <button onClick={onCompose}>Soạn bài</button>
      </div>
    );
  }

  const groups = [
    { name: "Cần bạn xử lý", posts: state.posts.filter(needsAttention) },
    {
      name: "Sắp đăng",
      posts: state.posts.filter((post) => !needsAttention(post) && post.status !== "done"),
    },
    { name: "Đã xong", posts: state.posts.filter((post) => post.status === "done").reverse() },
  ];
  return (
    <div className="queue">
      {groups.map(({ name, posts }) =>
        posts.length > 0 ? (
          <section key={name}>
            <h2>
              {name} <span className="meta">{posts.length}</span>
            </h2>
            <ul>
              {posts.map((post) => (
                <Row key={post.id} post={post} state={state} run={run} onEdit={() => setEditing(post)} />
              ))}
            </ul>
          </section>
        ) : null,
      )}
      {editing && <EditDialog post={editing} run={run} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Row(props: { post: PostView; state: AppState; run: Run; onEdit: () => void }) {
  const { post, state, run, onEdit } = props;
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);
  const action = (label: string, work: () => unknown, className?: string) => (
    <button className={className} onClick={() => void run(work)}>
      {label}
    </button>
  );
  const isOnline = post.platform !== "tiktok" && post.remoteId !== null;
  const editable = ["queued", "failed", "missed"].includes(post.status) && !isOnline;
  return (
    <li className="post">
      <div className="grow">
        <div className="name">
          <span className="platform">{placeName(post)}</span> {post.title}
          {post.simulated && <span className="tag">Mô phỏng</span>}
        </div>
        <div className={needsAttention(post) ? "status attention" : "status"}>
          {describeStatus(post, state)}
        </div>
        {post.status === "uploading" && <progress value={post.progress ?? 0} />}
        {post.error && <div className="problem">{post.error}</div>}
        {post.note && <div className="meta">{post.note}</div>}
      </div>
      <div className="actions">
        {post.status === "waiting_user" && (
          <>
            {post.description && (
              <button
                onClick={() =>
                  void run(async () => {
                    await api.copyText(post.description);
                    setCopied(true);
                  })
                }
              >
                {copied ? "Đã sao chép" : "Sao chép mô tả"}
              </button>
            )}
            {action("Tôi đã đăng", () => api.markPostDone(post.id))}
          </>
        )}
        {post.status === "failed" && !isOnline && action("Thử lại", () => api.retryPost(post.id))}
        {(post.status === "missed" || (post.status === "queued" && post.publishAt !== null)) &&
          action("Đăng ngay", () => api.publishPostNow(post.id))}
        {editable && <button onClick={onEdit}>Sửa</button>}
        {isOnline &&
          action(post.platform === "youtube" ? "Mở YouTube Studio" : "Xem trên Facebook", () =>
            api.openPost(post.id),
          )}
        {action("Mở thư mục", () => api.showPostFile(post.id), "link")}
        {confirming ? (
          <>
            {action(removeLabel(post), () => api.removePost(post.id), "danger")}
            <button className="link" onClick={() => setConfirming(false)}>
              Giữ lại
            </button>
          </>
        ) : (
          <button className="link" onClick={() => setConfirming(true)}>
            Xóa
          </button>
        )}
      </div>
    </li>
  );
}

const placeName = ({ platform, format }: PostView) =>
  format === "reel" ? "Facebook Reels" : PLATFORM_NAMES[platform];

function removeLabel(post: PostView): string {
  // Xóa ở đây không gỡ được video đã nằm trên nền tảng.
  if (post.remoteId) return `Xóa khỏi danh sách, vẫn còn trên ${PLATFORM_NAMES[post.platform]}`;
  return post.status === "uploading" ? "Dừng tải và xóa" : "Xóa bài này";
}

function describeStatus(post: PostView, state: AppState): string {
  const time = post.publishAt === null ? "" : formatTime(post.publishAt);
  switch (post.status) {
    case "queued":
      if (!post.simulated && !state.accounts[post.platform].connected) {
        return `Chờ kết nối ${PLATFORM_NAMES[post.platform]}${time && `, hẹn ${time}`}`;
      }
      if (post.nextRunAt > Date.now()) return `Tự thử lại lúc ${formatTime(post.nextRunAt)}`;
      if (time && post.platform === "tiktok") return `Sẽ gửi lúc ${time}`;
      return time ? `Chờ tải lên, công khai lúc ${time}` : "Chờ tải lên";
    case "uploading":
      return `Đang tải lên ${Math.round((post.progress ?? 0) * 100)}%`;
    case "processing":
      return `${PLATFORM_NAMES[post.platform]} đang xử lý video`;
    case "scheduled":
      return `Đã ở trên ${PLATFORM_NAMES[post.platform]}, tự công khai lúc ${time}`;
    case "waiting_user":
      return "Mở TikTok trên điện thoại, bấm thông báo, dán mô tả rồi đăng";
    case "done":
      return time ? `Đã đăng, hẹn lúc ${time}` : "Đã đăng";
    case "failed":
      return "Không đăng được";
    case "missed":
      return `Lỡ giờ hẹn ${time}. Đăng ngay hoặc chọn giờ khác`;
  }
}

function EditDialog({ post, run, onClose }: { post: PostView; run: Run; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(post.title);
  const [description, setDescription] = useState(post.description);
  const [publishAt, setPublishAt] = useState(
    post.status === "missed" ? nextHour() : post.publishAt,
  );
  useEffect(() => dialog.current?.showModal(), []);

  const isYouTube = post.platform === "youtube";
  const problems = {
    youtube: () => validateYouTubeVideo({ title, description }),
    tiktok: () => validateTikTokCaption(description),
    facebook: () => validateFacebookTime(publishAt, post.format),
  }[post.platform]();
  if (publishAt !== null && publishAt <= Date.now()) problems.push("Giờ hẹn phải ở tương lai.");

  return (
    <dialog ref={dialog} onClose={onClose}>
      <form
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => api.editPost(post.id, { title, description, publishAt })).then(
            (saved) => saved && onClose(),
          );
        }}
      >
        <h2>Sửa bài {placeName(post)}</h2>
        {isYouTube && (
          <Field label="Tiêu đề" count={countCharacters(title)} limit={YOUTUBE_TITLE_LIMIT}>
            <input value={title} onChange={(event) => setTitle(event.target.value)} />
          </Field>
        )}
        <Field
          label="Mô tả"
          count={isYouTube ? countCharacters(description) : description.length}
          limit={DESCRIPTION_LIMITS[post.platform]}
        >
          <textarea
            rows={6}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>
        {publishAt !== null && (
          <Field label="Giờ đăng">
            <TimeInput value={publishAt} onChange={setPublishAt} />
          </Field>
        )}
        {problems.map((problem) => (
          <p className="problem" key={problem}>
            {problem}
          </p>
        ))}
        <div className="row end">
          <button type="button" onClick={onClose}>
            Hủy
          </button>
          <button className="primary" disabled={problems.length > 0}>
            Lưu
          </button>
        </div>
      </form>
    </dialog>
  );
}
