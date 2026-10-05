// Messages exchanged between the extension host and the chat webview.
import type { PermissionOption, SessionMode, SessionUpdate, StopReason, ToolCallFields } from "./acpTypes";

/** A file reference the user attached to the next message. Lines are 1-based and inclusive. */
export interface FileMention {
  path: string;
  label: string;
  range?: { start: number; end: number };
}

export interface ImageAttachment {
  mimeType: string;
  data: string;
}

export type ConnectionState =
  | { kind: "starting" }
  | { kind: "ready" }
  /** `fix` names the recovery to offer: point at the launcher, or run Hermes' own setup. */
  | { kind: "failed"; message: string; fix: "settings" | "setup" | null };

export type HostMessage =
  | { type: "connection"; state: ConnectionState }
  | { type: "session"; sessionId: string; title: string; modes: SessionMode[]; modeId: string; model: string }
  | { type: "reset" }
  | { type: "update"; update: SessionUpdate }
  | { type: "turn"; running: true }
  | { type: "turn"; running: false; stopReason: StopReason | "error" }
  | { type: "notice"; level: "error" | "info"; text: string }
  | { type: "permission"; requestId: number; toolCall: ToolCallFields; options: PermissionOption[] }
  | { type: "permissionResolved"; requestId: number }
  | { type: "activeEditor"; mention: FileMention | null }
  | { type: "files"; files: FileMention[] }
  | { type: "mention"; mention: FileMention }
  | { type: "model"; model: string }
  | { type: "focus" };

export type WebviewMessage =
  | { type: "ready" }
  | { type: "send"; text: string; mentions: FileMention[]; images: ImageAttachment[] }
  | { type: "cancel" }
  | { type: "permission"; requestId: number; optionId: string | null }
  | { type: "setMode"; modeId: string }
  | { type: "pickModel" }
  | { type: "newChat" }
  | { type: "history" }
  | { type: "openFile"; path: string; line?: number }
  | { type: "openDiff"; path: string; oldText: string | null; newText: string; title: string }
  | { type: "reviewPermission"; requestId: number }
  | { type: "listFiles" }
  | { type: "restart" }
  | { type: "setup" }
  | { type: "showLogs" }
  | { type: "openSettings" }
  | { type: "focusChanged"; focused: boolean };
