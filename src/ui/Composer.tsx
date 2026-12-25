import { useState, type DragEvent, type ReactNode } from "react";
import type { AppState, VideoFile } from "../app/api.ts";
import { spreadSlots } from "../core/slots.ts";
import { PLATFORM_NAMES, PLATFORMS, type FacebookFormat, type Platform, type Privacy } from "../core/types.ts";
import {
  countCharacters,
  isYouTubeShort,
  TIKTOK_CAPTION_LIMIT,
  validateDraft,
  YOUTUBE_DESCRIPTION_LIMIT,
  YOUTUBE_TITLE_LIMIT,
  type Draft,
} from "../core/validation.ts";
import { api } from "./api.ts";
import type { Run } from "./App.tsx";
import {
  formatDate,
  formatDuration,
  formatSize,
  formatTime,
  fromInputValue,
  nextHour,
  toInputValue,
} from "./format.ts";

interface Props {
  state: AppState;
  drafts: Draft[];
  setDrafts: (update: (drafts: Draft[]) => Draft[]) => void;
  run: Run;
  onQueued: (count: number) => void;
  onOpenSettings: () => void;
}

export function Composer({ state, drafts, setDrafts, run, onQueued, onOpenSettings }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<Record<string, VideoFile["duplicates"]>>({});
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [spreading, setSpreading] = useState(false);
  const [removed, setRemoved] = useState<{ draft: Draft; index: number }[]>([]);
  const { facebook } = state.accounts;
  const selected = drafts.find((draft) => draft.id === selectedId) ?? drafts[0];

  const add = async (read: () => Promise<VideoFile[]>) => {
    setReading(true);
    setRemoved([]);
    await run(async () => {
      const videos = await read();
      setDuplicates((current) => ({
        ...current,
        ...Object.fromEntries(videos.map((video) => [video.fingerprint, video.duplicates])),
      }));
      setDrafts((current) => {
        const known = new Set(current.map((draft) => draft.file));
        const targets = defaultTargets(current.at(-1), state);
        const format = current.at(-1)?.facebookFormat ?? "video";
        const added = videos.filter((video) => !known.has(video.file));
        return [...current, ...added.map((video) => newDraft(video, targets, format))];
      });
    });
    setReading(false);
  };

  const change = (id: string, changes: Partial<Draft>) =>
    setDrafts((current) =>
      current.map((draft) => (draft.id === id ? { ...draft, ...changes } : draft)),
    );

  const remove = (chosen: Draft[]) => {
    if (selected && chosen.includes(selected)) {
      setSelectedId(drafts[drafts.indexOf(selected) + 1]?.id ?? drafts.at(-2)?.id ?? null);
    }
    setRemoved(chosen.map((draft) => ({ draft, index: drafts.indexOf(draft) })));
    const ids = new Set(chosen.map((draft) => draft.id));
    setDrafts((current) => current.filter((draft) => !ids.has(draft.id)));
  };

  const undoRemove = () => {
    setDrafts((current) => {
      const restored = [...current];
      for (const { draft, index } of removed) restored.splice(index, 0, draft);
      return restored;
    });
    setRemoved([]);
  };

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const paths = [...event.dataTransfer.files].map((file) => api.pathOf(file)).filter(Boolean);
    if (paths.length > 0) void add(() => api.readVideos(paths));
  };

  const enqueue = (chosen: Draft[]) =>
    run(async () => {
      await api.enqueue(chosen);
      setRemoved([]);
      const ids = new Set(chosen.map((draft) => draft.id));
      setDrafts((current) => current.filter((draft) => !ids.has(draft.id)));
      onQueued(chosen.length);
    });

  const pickers = (
    <>
      <button disabled={reading} onClick={() => void add(() => api.pickVideos("files"))}>
        {reading ? "Đang đọc video…" : "Chọn video"}
      </button>
      <button disabled={reading} onClick={() => void add(() => api.pickVideos("folder"))}>
        Chọn thư mục
      </button>
    </>
  );
  const undo = removed.length > 0 && (
    <p className="hint" role="status">
      Đã xóa {removed.length} video khỏi danh sách, file gốc vẫn còn.{" "}
      <button className="link" onClick={undoRemove}>
        Hoàn tác
      </button>
    </p>
  );
  const dropTarget = {
    onDragOver: (event: DragEvent) => {
      event.preventDefault();
      setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop: drop,
  };

  if (!selected) {
    return (
      <div className={dragging ? "empty dragging" : "empty"} {...dropTarget}>
        <h1>Kéo video hoặc cả thư mục vào đây</h1>
        <p>Nhận file MP4, MOV và WebM.</p>
        <div className="row">{pickers}</div>
        {undo}
      </div>
    );
  }

  const invalid = drafts.filter((draft) => validateDraft(draft).length > 0).length;
  const disconnected = state.simulate
    ? []
    : PLATFORMS.filter(
        (platform) => !state.accounts[platform].connected && drafts.some((draft) => draft[platform]),
      );

  return (
    <div className="composer" {...dropTarget}>
      <aside className={dragging ? "dragging" : undefined}>
        <div className="row">{pickers}</div>
        <div className="row">
          <span className="grow label">{drafts.length} video</span>
          <button className="link danger" onClick={() => remove(drafts)}>
            Xóa tất cả
          </button>
        </div>
        {undo}
        <ul className="videos">
          {drafts.map((draft) => {
            const problems = validateDraft(draft);
            return (
              <li key={draft.id}>
                <button
                  className="video"
                  aria-current={draft === selected ? "true" : undefined}
                  onClick={() => setSelectedId(draft.id)}
                >
                  <video
                    src={`media://video/${draft.fingerprint}#t=0.5`}
                    preload="metadata"
                    muted
                    onLoadedMetadata={({ currentTarget: video }) => change(draft.id, readShape(video))}
                  />
                  <span className="grow">
                    <span className="name">{draft.title || draft.name}</span>
                    <span className="meta">
                      {draft.publishAt === null ? "Đăng ngay" : formatTime(draft.publishAt)}
                    </span>
                    {problems[0] && <span className="problem">{problems[0]}</span>}
                  </span>
                </button>
                <button
                  className="remove"
                  title="Xóa khỏi danh sách"
                  aria-label={`Xóa ${draft.title || draft.name} khỏi danh sách`}
                  onClick={() => remove([draft])}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
        {drafts.length > 1 && (
          <button onClick={() => setSpreading(!spreading)} aria-expanded={spreading}>
            Rải lịch {drafts.length} video
          </button>
        )}
        {spreading && drafts.length > 1 && (
          <SpreadForm
            count={drafts.length}
            onApply={(slots) => {
              setDrafts((current) =>
                current.map((draft, index) => ({ ...draft, publishAt: slots[index] ?? null })),
              );
              setSpreading(false);
            }}
          />
        )}
      </aside>

      <Editor
        key={selected.id}
        draft={selected}
        duplicates={duplicates[selected.fingerprint] ?? []}
        hasOthers={drafts.length > 1}
        pageName={facebook.pages.find((page) => page.id === facebook.pageId)?.name}
        onChange={(changes) => change(selected.id, changes)}
        onApplyToAll={() =>
          setDrafts((current) =>
            current.map((draft) => ({
              ...draft,
              youtube: selected.youtube,
              tiktok: selected.tiktok,
              facebook: selected.facebook,
              facebookFormat: selected.facebookFormat,
              privacy: selected.privacy,
              madeForKids: selected.madeForKids,
              syntheticMedia: selected.syntheticMedia,
            })),
          )
        }
        onRemove={() => remove([selected])}
      />

      <footer>
        <span className="grow">
          {disconnected.length > 0 && (
            <>
              Chưa kết nối {disconnected.map((platform) => PLATFORM_NAMES[platform]).join(", ")}. Bài
              sẽ chờ trong hàng đợi đến khi bạn{" "}
              <button className="link" onClick={onOpenSettings}>
                kết nối tài khoản
              </button>
              .
            </>
          )}
          {invalid > 0 && ` ${invalid} video cần sửa trước khi đăng.`}
        </span>
        {drafts.length > 1 && (
          <button
            disabled={validateDraft(selected).length > 0}
            onClick={() => void enqueue([selected])}
          >
            Chỉ video này
          </button>
        )}
        <button className="primary" disabled={invalid > 0} onClick={() => void enqueue(drafts)}>
          Đưa {drafts.length} video vào hàng đợi
        </button>
      </footer>
    </div>
  );
}

interface EditorProps {
  draft: Draft;
  duplicates: VideoFile["duplicates"];
  hasOthers: boolean;
  pageName: string | undefined;
  onChange: (changes: Partial<Draft>) => void;
  onApplyToAll: () => void;
  onRemove: () => void;
}

function Editor(props: EditorProps) {
  const { draft, duplicates, hasOthers, pageName, onChange, onApplyToAll, onRemove } = props;
  const problems = validateDraft(draft);
  const platform = (key: Platform) => (
    <label className="check">
      <input
        type="checkbox"
        checked={draft[key]}
        onChange={(event) => onChange({ [key]: event.target.checked })}
      />
      {PLATFORM_NAMES[key]}
    </label>
  );
  const facebookFormat = (format: FacebookFormat, label: string) => (
    <label className="check">
      <input
        type="radio"
        name="facebookFormat"
        checked={draft.facebookFormat === format}
        onChange={() => onChange({ facebookFormat: format })}
      />
      {label}
    </label>
  );
  return (
    <section className="editor">
      <div className="preview">
        <video
          src={`media://video/${draft.fingerprint}`}
          controls
        />
        <p className="meta">
          {draft.name}
          <br />
          {formatSize(draft.size)}
          {draft.duration !== null && `, dài ${formatDuration(draft.duration)}`}
        </p>
        <button className="link danger" onClick={onRemove}>
          Xóa video này
        </button>
      </div>

      <div className="fields">
        {duplicates.map((duplicate) => (
          <p className="warning" key={duplicate.platform}>
            Video này đã được đăng hoặc xếp lịch lên {PLATFORM_NAMES[duplicate.platform]} ngày{" "}
            {formatDate(duplicate.createdAt)}.
          </p>
        ))}

        <fieldset>
          <legend>Nơi đăng</legend>
          <div className="row">
            {platform("youtube")}
            {platform("tiktok")}
            {platform("facebook")}
          </div>
        </fieldset>

        <fieldset>
          <legend>Thời gian</legend>
          <div className="row">
            <label className="check">
              <input
                type="radio"
                name="when"
                checked={draft.publishAt === null}
                onChange={() => onChange({ publishAt: null })}
              />
              Đăng ngay
            </label>
            <label className="check">
              <input
                type="radio"
                name="when"
                checked={draft.publishAt !== null}
                onChange={() => onChange({ publishAt: nextHour() })}
              />
              Hẹn giờ
            </label>
            {draft.publishAt !== null && (
              <TimeInput value={draft.publishAt} onChange={(publishAt) => onChange({ publishAt })} />
            )}
          </div>
          {draft.publishAt !== null && draft.tiktok && (
            <p className="hint">TikTok không tự giữ lịch: máy phải bật và ứng dụng phải chạy lúc đó.</p>
          )}
        </fieldset>

        {draft.youtube && (
          <fieldset>
            <legend>YouTube</legend>
            <p className="hint">{describeYouTubeKind(isYouTubeShort(draft))}</p>
            <Field label="Tiêu đề" count={countCharacters(draft.title)} limit={YOUTUBE_TITLE_LIMIT}>
              <input value={draft.title} onChange={(event) => onChange({ title: event.target.value })} />
            </Field>
            <Field
              label="Mô tả"
              count={countCharacters(draft.description)}
              limit={YOUTUBE_DESCRIPTION_LIMIT}
            >
              <textarea
                rows={6}
                value={draft.description}
                onChange={(event) => onChange({ description: event.target.value })}
              />
            </Field>
            {draft.publishAt === null ? (
              <Field label="Ai xem được">
                <select
                  value={draft.privacy}
                  onChange={(event) => onChange({ privacy: event.target.value as Privacy })}
                >
                  <option value="public">Mọi người</option>
                  <option value="unlisted">Người có đường dẫn</option>
                  <option value="private">Chỉ mình tôi</option>
                </select>
              </Field>
            ) : (
              <p className="hint">YouTube giữ video ở chế độ riêng tư rồi tự công khai đúng giờ.</p>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={draft.madeForKids}
                onChange={(event) => onChange({ madeForKids: event.target.checked })}
              />
              Video dành cho trẻ em
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={draft.syntheticMedia}
                onChange={(event) => onChange({ syntheticMedia: event.target.checked })}
              />
              Có nội dung giống thật được tạo hoặc chỉnh sửa bằng AI
            </label>
          </fieldset>
        )}

        {draft.tiktok && (
          <fieldset>
            <legend>TikTok</legend>
            <Field label="Mô tả" count={draft.caption.length} limit={TIKTOK_CAPTION_LIMIT}>
              <textarea
                rows={4}
                value={draft.caption}
                onChange={(event) => onChange({ caption: event.target.value })}
              />
            </Field>
            {draft.youtube && draft.description && draft.caption !== draft.description && (
              <button className="link" onClick={() => onChange({ caption: draft.description })}>
                Dùng mô tả của YouTube
              </button>
            )}
            <p className="hint">
              Video sẽ vào hộp thư TikTok. Bạn dán mô tả và bấm đăng trên điện thoại.
            </p>
          </fieldset>
        )}

        {draft.facebook && (
          <fieldset>
            <legend>Facebook</legend>
            <div className="row">
              {facebookFormat("video", "Video")}
              {facebookFormat("reel", "Reels")}
            </div>
            <p className="hint">
              {draft.facebookFormat === "reel"
                ? "Reels cần video dọc 9:16, dài từ 3 đến 90 giây."
                : "Từ năm 2025 Facebook chuyển dần mọi video mới thành Reels, nên video đăng kiểu này vẫn có thể hiện như Reels."}
            </p>
            <Field label="Mô tả">
              <textarea
                rows={4}
                value={draft.facebookText}
                onChange={(event) => onChange({ facebookText: event.target.value })}
              />
            </Field>
            {draft.youtube && draft.description && draft.facebookText !== draft.description && (
              <button className="link" onClick={() => onChange({ facebookText: draft.description })}>
                Dùng mô tả của YouTube
              </button>
            )}
            <p className="hint">Đăng công khai lên {pageName ?? "Trang Facebook bạn chọn trong Cài đặt"}.</p>
          </fieldset>
        )}

        {problems.map((problem) => (
          <p className="problem" key={problem}>
            {problem}
          </p>
        ))}
        {hasOthers && (
          <button className="link" onClick={onApplyToAll}>
            Dùng nơi đăng, quyền xem và khai báo này cho mọi video
          </button>
        )}
      </div>
    </section>
  );
}

export function TimeInput({ value, onChange }: { value: number; onChange: (time: number) => void }) {
  return (
    <input
      type="datetime-local"
      aria-label="Giờ đăng"
      defaultValue={toInputValue(value)}
      onChange={(event) => {
        const time = fromInputValue(event.target.value);
        if (time !== null) onChange(time);
      }}
    />
  );
}

export function Field(props: { label: string; count?: number; limit?: number; children: ReactNode }) {
  const { label, count, limit, children } = props;
  const over = count !== undefined && limit !== undefined && count > limit;
  return (
    <label className="field">
      <span className="label">
        {label}
        {limit !== undefined && (
          <span className={over ? "problem" : "meta"}>
            {count?.toLocaleString("vi-VN")}/{limit.toLocaleString("vi-VN")}
          </span>
        )}
      </span>
      {children}
    </label>
  );
}

function SpreadForm({ count, onApply }: { count: number; onApply: (slots: number[]) => void }) {
  const [date, setDate] = useState(toInputValue(Date.now()).slice(0, 10));
  const [times, setTimes] = useState(["11:00", "19:00"]);
  const slots = spreadSlots(count, date, times.filter(Boolean), Date.now());
  const last = slots.at(-1);
  return (
    <div className="spread">
      <Field label="Từ ngày">
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
      </Field>
      <span className="label">Giờ đăng mỗi ngày</span>
      {times.map((time, index) => (
        <div className="row" key={index}>
          <input
            type="time"
            aria-label={`Giờ thứ ${index + 1}`}
            value={time}
            onChange={(event) =>
              setTimes(times.map((other, i) => (i === index ? event.target.value : other)))
            }
          />
          {times.length > 1 && (
            <button className="link" onClick={() => setTimes(times.filter((_, i) => i !== index))}>
              Bỏ
            </button>
          )}
        </div>
      ))}
      <button className="link" onClick={() => setTimes([...times, "20:00"])}>
        Thêm giờ
      </button>
      {last !== undefined && <p className="hint">Video cuối cùng lên lúc {formatTime(last)}.</p>}
      <button disabled={slots.length < count} onClick={() => onApply(slots)}>
        Áp dụng
      </button>
    </div>
  );
}

type Targets = Pick<Draft, Platform>;

/** Theo video thêm trước đó; nếu chưa có thì chọn những nơi đã kết nối, hoặc tất cả. */
function defaultTargets(previous: Draft | undefined, { accounts, simulate }: AppState): Targets {
  if (previous) {
    const { youtube, tiktok, facebook } = previous;
    return { youtube, tiktok, facebook };
  }
  const all = simulate || !PLATFORMS.some((platform) => accounts[platform].connected);
  return {
    youtube: all || accounts.youtube.connected,
    tiktok: all || accounts.tiktok.connected,
    facebook: all || accounts.facebook.connected,
  };
}

function readShape(video: HTMLVideoElement): Partial<Draft> {
  const { duration, videoWidth: width, videoHeight: height } = video;
  return {
    ...(Number.isFinite(duration) && { duration }),
    ...(width > 0 && height > 0 && { width, height }),
  };
}

function describeYouTubeKind(short: boolean | null): string {
  const rule = "YouTube tự xếp loại, ứng dụng không chọn thay được";
  if (short === null) return `Video dọc hoặc vuông dài đến 3 phút sẽ là Shorts, còn lại là video thường. ${rule}.`;
  return short
    ? `Sẽ lên dạng Shorts, vì là video dọc hoặc vuông dài không quá 3 phút. ${rule}.`
    : `Sẽ lên dạng video thường, vì là video ngang hoặc dài hơn 3 phút. ${rule}.`;
}

function newDraft(video: VideoFile, targets: Targets, facebookFormat: FacebookFormat): Draft {
  return {
    id: crypto.randomUUID(),
    file: video.file,
    name: video.name,
    size: video.size,
    fingerprint: video.fingerprint,
    duration: null,
    width: null,
    height: null,
    ...targets,
    title: video.name.replace(/\.[^.]+$/, ""),
    description: "",
    caption: "",
    facebookText: "",
    facebookFormat,
    privacy: "public",
    madeForKids: false,
    syntheticMedia: false,
    publishAt: null,
  };
}
