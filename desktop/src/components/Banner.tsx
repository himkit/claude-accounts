import { CircleCheck, CircleX, Info, X } from "lucide-react";
import type { Banner as BannerT, BannerKind } from "~/core/types";

const icon: Record<BannerKind, typeof Info> = {
  error: CircleX,
  warning: Info,
  success: CircleCheck,
  info: Info,
};

const fg: Record<BannerKind, string> = {
  error: "var(--err)",
  warning: "var(--warn)",
  success: "var(--ok)",
  info: "var(--info)",
};

/** A result or warning banner. Dismissable when onDismiss is given. */
export function BannerView({
  banner,
  onDismiss,
}: {
  banner: BannerT;
  onDismiss?: () => void;
}) {
  const Icon = icon[banner.kind];
  return (
    <div
      role={banner.kind === "error" ? "alert" : "status"}
      className="flex items-start gap-2 rounded-lg border border-line bg-surface px-3 py-2"
    >
      <Icon size={16} className="mt-[1px] shrink-0" style={{ color: fg[banner.kind] }} />
      <p className="min-w-0 flex-1 whitespace-pre-line text-[12px] leading-snug text-ink">{banner.text}</p>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="shrink-0 rounded-md p-0.5 text-secondary hover:bg-wash"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}
