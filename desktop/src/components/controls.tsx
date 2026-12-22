import { useId } from "react";

/** Labeled on/off switch (role="switch"), 13px label with a caption below. */
export function Toggle({
  label,
  help,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  help?: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-[13px] text-ink">
          {label}
        </label>
        {help && <p className="mt-0.5 text-[12px] text-secondary">{help}</p>}
      </div>
      <button
        id={id}
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className="mt-0.5 h-[22px] w-[38px] shrink-0 rounded-full border border-line transition-colors disabled:opacity-45"
        style={{ background: checked ? "var(--accent)" : "var(--switch-off)" }}
      >
        <span
          className="block h-[16px] w-[16px] rounded-full bg-white shadow transition-transform"
          style={{ transform: checked ? "translateX(17px)" : "translateX(3px)" }}
        />
      </button>
    </div>
  );
}

/** Section heading inside Settings and the main view. */
export function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-[12px] font-semibold text-secondary uppercase tracking-wide">
      {children}
    </h2>
  );
}
