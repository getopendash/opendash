/**
 * What a person meets on an App's page before they touch it, counted in the page itself. Each count is a fault someone
 * named on a real App: words cut short, a form's controls on every row, the same source said again and again. They say
 * nothing of whether a page is good to look at or right for the job: a person judges that.
 */
export interface PageCounts {
  /** Pieces of text cut short with "…", and how many pieces of text there are. */
  cut: number;
  texts: number;
  /** Native controls (a select, a date box, a text box) showing in rows nobody picked. */
  controls: number;
  /** Lines saying where numbers come from. */
  sources: number;
  /** Rows drawn by OpenDash's own table. */
  tableRows: number;
}

/** Run inside the App's frame (it uses nothing from outside itself). */
export function countPage(): PageCounts {
  const shown = (e: Element) => {
    const r = e.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== "hidden";
  };
  const all = [...document.querySelectorAll<HTMLElement>("#root *")].filter(shown);
  const texts = all.filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? "").trim()));
  const cut = texts.filter((e) => {
    // The text itself, or the box around it that ends in "…".
    for (let box: HTMLElement | null = e, up = 0; box && up < 3; box = box.parentElement, up++) {
      const s = getComputedStyle(box);
      const clamped = s.webkitLineClamp !== "none" && box.scrollHeight > box.clientHeight + 2;
      if (clamped || (s.textOverflow === "ellipsis" && box.scrollWidth > box.clientWidth + 1)) return true;
    }
    return false;
  });
  const inRow = (e: Element) => e.closest('[role="row"], tr, li, .od-tr');
  const controls = all.filter(
    (e) => e.matches("select, input:not([type=checkbox]):not([type=radio]), textarea") && inRow(e),
  );
  return {
    cut: cut.length,
    texts: texts.length,
    controls: controls.length,
    sources: all.filter((e) => e.matches(".od-source")).length,
    tableRows: all.filter((e) => e.matches(".od-tr")).length,
  };
}
