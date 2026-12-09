import { openReleaseNotes } from "@/platform/updater";
import { type UpdateStatus, useUpdatesStore } from "./store";

function describe(status: Exclude<UpdateStatus, { kind: "idle" }>): { text: string; detail?: string } {
  switch (status.kind) {
    case "checking":
      return { text: "Checking for updates…" };
    case "current":
      return { text: "Bakrac is up to date." };
    case "checkFailed":
      return { text: "Could not check for updates.", detail: status.message };
    case "available":
      return { text: `Bakrac ${status.update.version} is available.` };
    case "installing": {
      const percent = status.progress === null ? "" : ` ${Math.round(status.progress * 100)}%`;
      return { text: `Downloading Bakrac ${status.update.version}…${percent}` };
    }
    case "installFailed":
      return { text: `Could not install Bakrac ${status.update.version}.`, detail: status.message };
  }
}

/**
 * Sits in a corner and never takes focus: a request may be running against a cluster, so an update
 * waits to be picked up. `beforeRestart` saves what the restart would otherwise lose.
 */
export function UpdateNotice({ beforeRestart }: { beforeRestart: () => Promise<void> }) {
  const status = useUpdatesStore((s) => s.status);
  if (status.kind === "idle") return null;
  const { text, detail } = describe(status);
  const offered = status.kind === "available" || status.kind === "installFailed";
  const busy = status.kind === "checking" || status.kind === "installing";
  return (
    <div className="update-notice" role="status">
      <div>{text}</div>
      {detail && <div className="update-notice-detail">{detail}</div>}
      {!busy && (
        <div className="update-notice-actions">
          {status.kind === "available" && (
            <button
              type="button"
              className="btn btn-ghost btn-sm update-notice-notes"
              onClick={() => void openReleaseNotes(status.update.version)}
            >
              Release notes
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => useUpdatesStore.getState().dismiss()}>
            {offered ? "Later" : "Close"}
          </button>
          {offered && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void useUpdatesStore.getState().install(beforeRestart)}
            >
              {status.kind === "available" ? "Install and restart" : "Try again"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
