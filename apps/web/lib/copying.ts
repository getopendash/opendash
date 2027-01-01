/**
 * What an App's copy may put on the clipboard, and what the person is told of it. The text comes from the App's code,
 * so what can't be seen is said: how much more there is, and that it's several lines.
 */
const SHOWN = 70;
// Invisible characters that act on where the text is pasted, such as a terminal's escape codes, or that turn the
// reading direction round. Tabs and line breaks stay.
const UNSEEN = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu;

export function copyable(given: string): { text: string; said: string } {
  const text = given.replace(/\r\n?/g, "\n").replace(UNSEEN, (c) => (c === "\n" || c === "\t" ? c : ""));
  const line = text.replace(/\s+/g, " ").trim();
  const lines = text.trim().split("\n").length;
  const cut = line.length > SHOWN;
  const more = [
    ...(lines > 1 ? [`${lines.toLocaleString("en-US")} lines`] : []),
    ...(cut ? [`${text.length.toLocaleString("en-US")} characters`] : []),
  ].join(", ");
  return { text, said: `“${cut ? `${line.slice(0, SHOWN)}…` : line}”${more ? ` (${more})` : ""}` };
}

/**
 * Whether the person just pressed something in this frame. A press in a frame counts on the page around it too, and so
 * does one on that page alone: the focus says which it was.
 */
export const pressedIn = (frame: Element | null): boolean =>
  frame !== null && document.activeElement === frame && navigator.userActivation?.isActive !== false;
