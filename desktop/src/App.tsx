import { useEffect } from "react";
import { useAppStore } from "~/store";
import { useUiStore } from "~/store/ui";
import {
  cliForgetConfirm,
  forgetConfirm,
  installUpdateConfirm,
  removeConfirmation,
  renamePrompt,
  restoreConfirm,
  syncPreviewLines,
  uninstallConfirm,
} from "~/core/copy";
import { ConfirmDialog, PromptDialog } from "~/components/Dialog";
import { MainView } from "./views/MainView";
import { SettingsView } from "./views/SettingsView";
import { SignInSheet } from "./views/SignInSheet";
import { WelcomeView } from "./views/WelcomeView";

/** All modal dialogs, driven by store state. Only one shows at a time. */
function Dialogs() {
  const s = useAppStore();
  const ui = useUiStore();
  const d = ui.dialog;
  const close = ui.closeDialog;
  const busy = s.busy !== null;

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
  // The switch lives under the table of the main view: go there when one starts elsewhere (the shortcut,
  // or "go back" in a sign-in that was opened from Settings).
  const { choice } = s;
  const running = s.flow?.kind === "run";
  const { setView } = ui;
  useEffect(() => {
    if (running || choice.desktop !== undefined || choice.cli !== undefined) setView("main");
  }, [running, choice, setView]);
  const switching = s.flow !== null || choice.desktop !== undefined || choice.cli !== undefined;

  return (
    <div className="h-full min-h-[560px] min-w-[860px] bg-canvas text-ink">
      <div className="h-full" inert={s.signIn !== null}>
        <div className="h-full" inert={showWelcome && !switching}>{ui.view === "settings" ? <SettingsView /> : <MainView />}</div>
        {/* The guide steps aside for a switch, for example "go back" in a sign-in started from the guide. */}
        {showWelcome && <div hidden={switching}><WelcomeView onDone={() => {}} /></div>}
      </div>
      {s.signIn && <SignInSheet flow={s.signIn} />}
      <Dialogs />
    </div>
  );
}
