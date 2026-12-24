import { removeRefusal } from "~/core/copy";
import { needsSignInToSave } from "~/core/format";
import { cliSaved, cliSupported, SWITCH_TARGET_TEXT } from "~/core/logic";
import type { Account } from "~/core/types";
import type { AppStore } from "~/store/contract";
import type { DialogState } from "~/store/ui";
import type { MenuItem } from "./RowMenu";

/** The actions of one account. The main view and Settings → Accounts use the same menu. Actions that do
 * not fit the account stay in the menu, disabled, with the reason. */
export function accountMenuItems(a: Account, s: AppStore, openDialog: (d: DialogState) => void): MenuItem[] {
  const pinned = s.isPinned(a);
  const refusal = removeRefusal(s.status, a);
  const cli = s.status !== null && cliSupported(s.status);
  // With the CLI, the menu lets the user pick what to switch; the main button does `primary`.
  const enabled = cli ? s.switchChoices(a).enabled : [];
  const switchItems: MenuItem[] = enabled.length > 1
    ? enabled.map((t) => ({ label: SWITCH_TARGET_TEXT[t].menu, onSelect: () => void s.requestSwitch(a, t) }))
    : [];
  return [
    ...switchItems,
    { label: "Rename…", onSelect: () => openDialog({ kind: "rename", id: a.id }) },
    { label: a.owned ? "Not mine" : "Mark as mine", onSelect: () => void s.setOwned(a, !a.owned) },
    { label: pinned ? "Unpin" : "Pin to top", onSelect: () => void s.setPinned(a, !pinned) },
    ...(needsSignInToSave(a)
      ? [{ label: "Sign in to save…", onSelect: () => openDialog({ kind: "signin", id: a.id }) }]
      : []),
    {
      label: "Forget login…",
      disabled: !a.savedLogin,
      disabledReason: "This account has no saved login.",
      onSelect: () => openDialog({ kind: "forget", id: a.id }),
    },
    ...(cli
      ? [{
          label: "Forget CLI login…",
          disabled: !cliSaved(a),
          disabledReason: "This account has no saved CLI login.",
          onSelect: () => openDialog({ kind: "cliForget", id: a.id }),
        }]
      : []),
    {
      label: a.hidden ? "Show in list" : "Hide from list",
      disabled: a.current && !a.hidden,
      disabledReason: "The current account always shows.",
      onSelect: () => void s.setHidden(a, !a.hidden),
    },
    { label: "Copy account ID", onSelect: () => void s.copyAccountId(a) },
    {
      label: "Remove account…",
      destructive: true,
      disabled: refusal !== null,
      disabledReason: refusal ?? undefined,
      onSelect: () => openDialog({ kind: "remove", id: a.id }),
    },
  ];
}
