import { DASHBOARD_TOOLS } from "@opendash/apps/protocol";

/** What an App's frame asks this page to do for it. */
export interface FrameCall {
  name?: string;
  arguments?: { revision?: string; requests?: unknown[]; retry?: boolean } & Record<string, unknown>;
}

/**
 * The same call from a hidden copy, one that only measures the layout (render-check.tsx): it reads, whatever the App's
 * code asks. No person pressed anything in it (the check may press a tab, to look at another screen), so a note, a status, a paid summary or a failed query run again is never
 * its to ask for. Decided by which frame sent the call, never by what the call says. Null when nothing's left to read.
 */
export function readOnly(call: FrameCall): FrameCall | null {
  const { set, write: _w, again: _a, angle: _g, retry: _r, ...reads } = call.arguments ?? {};
  if (call.name === DASHBOARD_TOOLS.work && set !== undefined) return null;
  if (call.name === DASHBOARD_TOOLS.copy) return null;
  return { ...call, arguments: reads };
}
