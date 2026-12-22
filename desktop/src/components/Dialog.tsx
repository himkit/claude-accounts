import { useEffect, useId, useRef, useState } from "react";

/**
 * One modal dialog: title, body text (string with \n\n paragraphs, or nodes),
 * Cancel + the action button. Esc and Cancel close; the safe button
 * (Cancel) takes initial focus.
 */
export function ConfirmDialog({
  title,
  text,
  detail,
  ok,
  destructive,
  busy,
  onCancel,
  onOk,
}: {
  title: string;
  text: string;
  detail?: React.ReactNode;
  ok: string;
  destructive?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onOk: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="dlg-panel w-full max-w-[440px] rounded-xl border border-line bg-raised p-5"
        style={{ boxShadow: "var(--shadow)" }}
      >
        <h2 id={titleId} className="text-[14px] font-semibold text-ink">
          {title}
        </h2>
        <div className="mt-2 space-y-2 text-[13px] text-secondary">
          {text.split("\n\n").map((p, i) => (
            <p key={i} className="whitespace-pre-line">
              {p}
            </p>
          ))}
          {detail}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="rounded-md border border-line bg-surface px-3.5 py-1.5 text-[13px] text-ink hover:bg-wash"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onOk}
            className="rounded-md px-3.5 py-1.5 text-[13px] font-medium text-white disabled:opacity-60"
            style={{
              background: destructive ? "var(--bar-critical)" : "var(--accent)",
            }}
          >
            {ok}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A modal with a text input: the rename dialog. */
export function PromptDialog({
  title,
  text,
  value,
  placeholder,
  ok,
  onCancel,
  onOk,
}: {
  title: string;
  text: string;
  value: string;
  placeholder: string;
  ok: string;
  onCancel: () => void;
  onOk: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="dlg-panel w-full max-w-[400px] rounded-xl border border-line bg-raised p-5"
        style={{ boxShadow: "var(--shadow)" }}
      >
        <h2 id={titleId} className="text-[14px] font-semibold text-ink">
          {title}
        </h2>
        <p className="mt-2 text-[13px] text-secondary">{text}</p>
        <form
          className="mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            onOk(draft);
          }}
        >
          <input
            ref={inputRef}
            value={draft}
            placeholder={placeholder}
            aria-label={title}
            onChange={(e) => setDraft(e.target.value)}
            className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-[13px] text-ink placeholder:text-faint"
          />
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md border border-line bg-surface px-3.5 py-1.5 text-[13px] text-ink hover:bg-wash"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md px-3.5 py-1.5 text-[13px] font-medium text-white"
              style={{ background: "var(--accent)" }}
            >
              {ok}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
