/**
 * What makes a page's plain HTML behave like a finished app. The analyst writes the page in any design, with the
 * elements HTML has (`<select>`, `<input type="date">`, `<dialog>`, `data-hint`); what the browser draws for those
 * looks like the computer, comes late or isn't there, and a hand-made one is left half done. The frame finishes them
 * here, in the App's own type and colours, the same way in every App.
 */

import { onRewrite } from "../lockdown";
import { finishCopy } from "./copy";
import { finishDates } from "./dates";
import { finishHints } from "./hint";
import { finger } from "./layer";
import { finishSelects } from "./menu";
import { finishPlaces, keepPlace } from "./place";

declare const __OD_FINISH__: string;

export function finishPage() {
  const sheet = new CSSStyleSheet();
  // Over Tailwind's reset, under whatever the App says itself.
  sheet.replaceSync(`@layer components{${__OD_FINISH__}}`);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  window.addEventListener(
    "pointerdown",
    (e) => {
      finger.last = e.pointerType === "touch";
    },
    true,
  );
  // The ring round what the keyboard is on, where the App draws none of its own: the colour of the words beside it, which
  // shows on the ground it stands on. Its own colour wouldn't: a filled button's is its ground's.
  window.addEventListener(
    "focusin",
    (e) => {
      const beside = (e.target as Element | null)?.parentElement;
      if (beside) document.documentElement.style.setProperty("--od-ring", getComputedStyle(beside).color);
    },
    true,
  );
  finishSelects();
  finishDates();
  finishHints();
  finishPlaces();
  finishCopy();
  onRewrite(keepPlace);
  // A side panel closes with a press beside it, as Escape and its own button close it. The whole press: one that began
  // inside (words being selected) and ended outside isn't, and the focus goes back only once the press is over.
  let began = false;
  const besidePanel = (e: MouseEvent): HTMLDialogElement | null => {
    const at = e.target;
    if (!(at instanceof HTMLDialogElement) || at.dataset.side === undefined || !at.open) return null;
    const box = at.getBoundingClientRect();
    const inside = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
    return inside ? null : at;
  };
  window.addEventListener(
    "pointerdown",
    (e) => {
      began = besidePanel(e) !== null;
    },
    true,
  );
  window.addEventListener("click", (e) => began && besidePanel(e)?.close(), true);
}
