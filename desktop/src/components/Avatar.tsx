import { colorIndex, initials } from "~/core/format";
import type { Account } from "~/core/types";

/** Round initials chip, tinted by a stable palette index (same every launch). */
export function Avatar({ account, size = 32 }: { account: Account; size?: number }) {
  const i = ((colorIndex(account) % 8) + 8) % 8;
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold select-none"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, Math.round(size * 0.36)),
        background: `var(--av${i}-bg)`,
        color: `var(--av${i}-fg)`,
      }}
    >
      {initials(account)}
    </span>
  );
}
