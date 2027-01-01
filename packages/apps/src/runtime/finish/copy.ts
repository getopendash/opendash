/**
 * `navigator.clipboard.writeText` from a press, as a page writes it anywhere. The sealed frame has no clipboard of its
 * own, so OpenDash's page does the copying and says what was copied: an App can't put something there unseen, nor read
 * what's there.
 */
import { DASHBOARD_TOOLS } from "../../protocol";
import { callTool, pressedNow } from "../bridge";

let tries = 0;
/** How often the page asked to copy: a button that copies did something, even where it may not. */
export const triedToCopy = () => tries;

const refuse = (why: string) => Promise.reject(new DOMException(why, "NotAllowedError"));

export function finishCopy() {
  const clipboard = Object.freeze({
    writeText(text: unknown): Promise<void> {
      tries += 1;
      if (!pressedNow()) return refuse("Copying waits for a press.");
      return callTool<void>(DASHBOARD_TOOLS.copy, { text: String(text) });
    },
    write: () => refuse("An App copies text only: writeText."),
    read: () => refuse("An App can't read the clipboard."),
    readText: () => refuse("An App can't read the clipboard."),
  });
  Object.defineProperty(Navigator.prototype, "clipboard", { configurable: false, get: () => clipboard });
}
