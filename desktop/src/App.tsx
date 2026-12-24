import { useAppStore } from "~/store";
import { useUiStore } from "~/store/ui";
import {
  addAccountConfirm,
  cliAddConfirm,
  cliForgetConfirm,
  forgetConfirm,
  installUpdateConfirm,
  removeConfirmation,
  renamePrompt,
  restoreConfirm,
  signInToSaveConfirm,
  switchConfirm,
  syncPreviewLines,
  uninstallConfirm,
} from "~/core/copy";
import { ConfirmDialog, PromptDialog } from "~/components/Dialog";
import { cliSupported, sessionLine } from "~/core/logic";
import { MainView } from "./views/MainView";
import { SettingsView } from "./views/SettingsView";
import { WelcomeView } from "./views/WelcomeView";
// PROTOTYPE (throwaway): redesign variants, dev + browser only. Remove with desktop/src/prototype/.
import { PrototypeMain, prototypeEnabled } from "./prototype/redesign";

/** All modal dialogs, driven by store state. Only one shows at a time. */
function Dialogs() {
  const s = useAppStore();
  const ui = useUiStore();
  const d = ui.dialog;
  const close = ui.closeDialog;
  const busy = s.busy !== null;

  if (s.pendingSwitch) {
    const a = s.pendingSwitch;
    const sessions = s.pendingTarget === "desktop" ? [] : s.pendingSessions;
    const t = switchConfirm(a, s.pendingTarget, sessions);
    return (
      <ConfirmDialog
        title={t.title}
        text={t.text}
        detail={
          sessions.length > 0 ? (
            <ul className="space-y-0.5 rounded-md border border-line bg-surface px-2.5 py-1.5 font-mono text-[11px] text-ink">
              {sessions.map((x) => (
                <li key={x.pid} className="truncate" title={sessionLine(x)}>
                  {sessionLine(x)}
                </li>
              ))}
            </ul>
          ) : undefined
        }
        ok={t.ok}
        destructive={sessions.length > 0}
        busy={busy}
        onCancel={() => s.cancelSwitch()}
        onOk={() => void s.confirmSwitch()}
      />
    );
  }

  if (s.syncPreview) {
    const t = s.syncPrompt();
    if (t && s.status) {
      const lines = syncPreviewLines(s.status, s.syncPreview);
      return (
        <ConfirmDialog
          title={t.title}
          text={t.text}
          detail={
            lines.length > 0 ? (
              <ul className="list-disc pl-5">
                {lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            ) : undefined
          }
          ok={t.ok}
          busy={busy}
          onCancel={() => s.cancelSync()}
          onOk={() => void s.confirmSync()}
        />
      );
    }
  }

  if (d.kind === "none") return null;

  if (d.kind === "installUpdate") {
    const t = installUpdateConfirm(s.update?.latest ?? s.appVersion);
    return (
      <ConfirmDialog
        title={t.title}
        text={t.text}
        ok={t.ok}
        busy={busy}
        onCancel={close}
        onOk={() => {
          close();
          void s.installUpdate();
        }}
      />
    );
  }

  if (d.kind === "uninstall") {
    const t = uninstallConfirm(s.platform, s.status?.paths);
    return (
      <ConfirmDialog
        title={t.title}
        text={t.text}
        ok={t.ok}
        destructive
        busy={busy}
        onCancel={close}
        onOk={() => {
          close();
          void s.uninstall();
        }}
      />
    );
  }

  if (d.kind === "add") {
    return (
      <ConfirmDialog
        title={addAccountConfirm.title}
        text={addAccountConfirm.text}
        detail={
          s.status && cliSupported(s.status) ? (
            <p>
              To switch the claude CLI in your terminals too, each account also needs one sign-in there.{" "}
              <button
                type="button"
                onClick={() => ui.openDialog({ kind: "addCli" })}
                className="text-accent-ink underline underline-offset-2 hover:opacity-80"
              >
                Add a CLI login instead…
              </button>
            </p>
          ) : undefined
        }
        ok={addAccountConfirm.ok}
        busy={busy}
        onCancel={close}
        onOk={() => {
          close();
          void s.addAccount();
        }}
      />
    );
  }

  if (d.kind === "addCli") {
    const t = cliAddConfirm(s.status?.cliStore);
    return (
      <ConfirmDialog
        title={t.title}
        text={t.text}
        ok={t.ok}
        busy={busy}
        onCancel={close}
        onOk={() => {
          close();
          void s.cliAdd();
        }}
      />
    );
  }

  if (d.kind === "restore") {
    const b = s.backups.find((x) => x.name === d.name);
    if (!b) return null;
    const t = restoreConfirm(b);
    return (
      <ConfirmDialog
        title={t.title}
        text={t.text}
        ok={t.ok}
        busy={busy}
        onCancel={close}
        onOk={() => {
          close();
          void s.restore(b);
        }}
      />
    );
  }

  const a = "id" in d ? s.account(d.id) : null;
  if (!a) return null;

  if (d.kind === "rename") {
    const t = renamePrompt(a);
    return (
      <PromptDialog
        title={t.title}
        text={t.text}
        value={t.value}
        placeholder={t.placeholder}
        ok={t.ok}
        onCancel={close}
        onOk={(v) => {
          close();
          void s.rename(a, v);
        }}
      />
    );
  }

  if (d.kind === "signin") {
    const t = signInToSaveConfirm(a);
    return (
      <ConfirmDialog
        title={t.title}
        text={t.text}
        ok={t.ok}
        busy={busy}
        onCancel={close}
        onOk={() => {
          close();
          void s.signInToSave(a);
        }}
      />
    );
  }

  if (d.kind === "cliForget") {
    const t = cliForgetConfirm(a, s.status?.cliStore);
    return (
      <ConfirmDialog
        title={t.title}
        text={t.text}
        ok={t.ok}
        destructive
        busy={busy}
        onCancel={close}
        onOk={() => {
          close();
          void s.cliForget(a);
        }}
      />
    );
  }

  if (d.kind === "forget") {
    const t = forgetConfirm(a);
    return (
      <ConfirmDialog
        title={t.title}
        text={t.text}
        ok={t.ok}
        destructive
        busy={busy}
        onCancel={close}
        onOk={() => {
          close();
          void s.forget(a);
        }}
      />
    );
  }

  const t = removeConfirmation(a);
  return (
    <ConfirmDialog
      title={t.title}
      text={t.text}
      ok={t.ok}
      destructive
      busy={busy}
      onCancel={close}
      onOk={() => {
        close();
        void s.remove(a);
      }}
    />
  );
}

export default function App() {
  const s = useAppStore();
  const ui = useUiStore();
  const showWelcome = !s.welcomeDone || ui.guideOpen;

  return (
    <div className="h-full min-h-[560px] min-w-[860px] bg-canvas text-ink">
      {showWelcome ? (
        <WelcomeView onDone={() => {}} />
      ) : ui.view === "settings" ? (
        <SettingsView />
      ) : prototypeEnabled ? (
        <PrototypeMain />
      ) : (
        <MainView />
      )}
      <Dialogs />
    </div>
  );
}
