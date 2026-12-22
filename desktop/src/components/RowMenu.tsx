import { useEffect, useRef, useState } from "react";
import { Ellipsis } from "lucide-react";

export interface MenuItem {
  label: string;
  destructive?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onSelect: () => void;
}

/**
 * The ⋯ menu of an account row. Opens on click or right-click of the row;
 * Esc closes, ↑/↓ move between items, Enter selects.
 */
export function RowMenu({
  label,
  items,
  disabled,
}: {
  label: string;
  items: MenuItem[];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // Fixed to the window, so a scrolling table does not clip it; above the button when there is no room below.
  const [place, setPlace] = useState<React.CSSProperties>({});
  const toggle = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!open && r) {
      const height = items.length * 32 + 10;
      const right = window.innerWidth - r.right;
      const below = r.bottom + height <= window.innerHeight || r.top < height;
      setPlace(below ? { top: r.bottom, right } : { bottom: window.innerHeight - r.top, right });
    }
    setOpen(!open);
  };
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const first = menuRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        btnRef.current?.focus();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const els = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
        const i = els.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === "ArrowDown" ? (i + 1) % els.length : (i - 1 + els.length) % els.length;
        els[next]?.focus();
      } else if (e.key === "Tab") {
        setOpen(false);
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && !btnRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    const close = () => setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open ]);

  return (
    <div className="relative" ref={menuRef}>
      <button
        ref={btnRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={toggle}
        className="rounded-md p-1 text-secondary hover:bg-wash disabled:opacity-45"
      >
        <Ellipsis size={16} />
      </button>
      {open && (
        <div
          role="menu"
          className="fixed z-30 w-44 rounded-lg border border-line bg-raised py-1"
          style={{ ...place, boxShadow: "var(--shadow)" }}
        >
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              type="button"
              disabled={it.disabled}
              title={it.disabled ? it.disabledReason : undefined}
              onClick={() => {
                setOpen(false);
                btnRef.current?.focus();
                it.onSelect();
              }}
              className="block w-full px-3 py-1.5 text-left text-[13px] hover:bg-wash disabled:opacity-45 disabled:hover:bg-transparent"
              style={it.destructive && !it.disabled ? { color: "var(--err)" } : undefined}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
