/**
 * A page's own `<select>`, opened as part of the page: the browser's menu is the computer's, in its font and its
 * colours, over whatever the App looks like. The select stays what it is (its value, its `change`, its label, its
 * place in the tab order); only what opens is ours. On a touch screen the phone's own picker is the better one, and
 * stays. A long list is searched as you type; `data-note` on an option says something beside it ("4 in hand").
 */
import { beside, choose, closes, finger, type Layer, layer, over, piece } from "./layer";

const SEARCHED = 9;
const CSS = `
.menu { display: flex; flex-direction: column; min-width: var(--od-wide); max-width: min(360px, calc(100vw - 16px)); max-height: min(340px, max(120px, var(--od-room, 100vh))); border: 1px solid var(--od-line); border-radius: var(--od-corner); background: var(--od-ground); color: var(--od-ink); box-shadow: 0 10px 30px -8px rgb(0 0 0 / .32), 0 2px 6px rgb(0 0 0 / .1); overflow: hidden; animation: od-in .13s ease-out; }
.search { flex: none; height: 40px; margin: 0; padding: 0 calc(var(--od-pad) + 4px); border: 0; border-bottom: 1px solid color-mix(in srgb, var(--od-ink) 14%, transparent); background: none; outline: 0; min-width: 0; }
.search::placeholder { color: inherit; opacity: .55; }
.list { overflow-y: auto; padding: 4px; outline: 0; overscroll-behavior: contain; }
.option { display: flex; align-items: center; gap: 10px; min-height: 34px; padding: 6px 10px 6px var(--od-pad); border-radius: min(8px, var(--od-corner)); cursor: pointer; }
.option[aria-disabled=true] { opacity: .45; cursor: default; }
.at { background: color-mix(in srgb, var(--od-ink) 11%, transparent); }
.tick { flex: none; width: 14px; height: 14px; margin-inline-start: auto; visibility: hidden; }
.option[aria-selected=true] .tick { visibility: visible; }
.option[aria-selected=true] .word { font-weight: 600; }
.word { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.note { flex: none; opacity: .62; font-size: .92em; }
.group { padding: 10px var(--od-pad) 4px; opacity: .62; font-size: .88em; }
.none { padding: 12px var(--od-pad); opacity: .62; }
`;
const SVG = "http://www.w3.org/2000/svg";
const tick = () => {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 14 14");
  svg.setAttribute("class", "tick");
  svg.setAttribute("aria-hidden", "true");
  const line = document.createElementNS(SVG, "path");
  for (const [k, v] of Object.entries({
    d: "M2.5 7.5 5.6 10.5 11.5 3.8",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.8",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  }))
    line.setAttribute(k, v);
  svg.append(line);
  return svg;
};

const labelOf = (s: HTMLSelectElement) =>
  s.getAttribute("aria-label") ??
  (s
    .getAttribute("aria-labelledby")
    ?.split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent?.trim())
    .filter(Boolean)
    .join(" ") ||
    s.labels?.[0]?.textContent?.trim() ||
    "Choose");

/** `words` are those already typed in its search, when it's opened over again. */
export function openMenu(select: HTMLSelectElement, words = "", again = false) {
  over.open?.close(false);
  const l: Layer = layer("od-menu", select, CSS);
  const box = select.getBoundingClientRect();
  l.host.style.setProperty("--od-wide", `${Math.max(Math.round(box.width), 168)}px`);
  // Its words start where the select's own do.
  const s = getComputedStyle(select);
  const starts = Number.parseFloat(s.paddingInlineStart) + Number.parseFloat(s.borderInlineStartWidth);
  l.host.style.setProperty("--od-pad", `${Math.max(8, Math.round(starts) - 5)}px`);
  const menu = piece("div", "menu");
  if (again) menu.style.animation = "none";
  const list = piece("div", "list", "", { role: "listbox", tabindex: "-1", "aria-label": labelOf(select), id: "list" });
  const all = [...select.options].filter((o) => !o.hidden && !o.parentElement?.hidden);
  const searched = select.dataset.search !== undefined ? select.dataset.search !== "false" : all.length >= SEARCHED;
  const search = searched
    ? piece("input", "search", "", {
        type: "text",
        role: "combobox",
        placeholder: "Search",
        "aria-label": `Search ${labelOf(select)}`,
        "aria-controls": "list",
        "aria-expanded": "true",
        autocomplete: "off",
        spellcheck: "false",
      })
    : null;
  if (search) menu.append(search);
  menu.append(list);
  l.root.append(menu);

  let rows: { option: HTMLOptionElement; el: HTMLElement }[] = [];
  let at = -1;
  const off = (o: HTMLOptionElement) => o.matches(":disabled");
  const move = (to: number, see = true) => {
    rows[at]?.el.classList.remove("at");
    at = to;
    const row = rows[at];
    row?.el.classList.add("at");
    (search ?? list).setAttribute("aria-activedescendant", row?.el.id ?? "");
    if (see) row?.el.scrollIntoView({ block: "nearest" });
  };
  /** The next one that can be chosen, from one end to the other. */
  const step = (by: number, from = at) => {
    for (let i = from + by; i >= 0 && i < rows.length; i += by)
      if (!off((rows[i] as (typeof rows)[number]).option)) return move(i);
  };
  const fill = (words = "") => {
    const wanted = words.trim().toLowerCase();
    const found = all.filter((o) => o.label.toLowerCase().includes(wanted));
    list.textContent = "";
    rows = [];
    let group: Element | null = null;
    let under: HTMLElement = list;
    for (const [i, option] of found.entries()) {
      const inGroup = option.parentElement instanceof HTMLOptGroupElement ? option.parentElement : null;
      if (inGroup !== group) under = list;
      if (inGroup && inGroup !== group) {
        under = piece("div", "", "", { role: "group", "aria-label": inGroup.label });
        under.append(piece("div", "group", inGroup.label, { "aria-hidden": "true" }));
        list.append(under);
      }
      group = inGroup;
      const el = piece("div", "option", "", {
        role: "option",
        id: `o${i}`,
        "aria-selected": String(option.selected),
        "aria-disabled": String(off(option)),
      });
      el.append(piece("span", "word", option.label.trim() || "None"));
      if (option.dataset.note) el.append(piece("span", "note", option.dataset.note));
      el.append(tick());
      el.addEventListener("pointermove", () => !off(option) && at !== i && move(i, false));
      el.addEventListener("click", () => take(i));
      rows.push({ option, el });
      under.append(el);
    }
    if (!found.length) list.append(piece("div", "none", "Nothing by that name"));
    at = -1;
    const now = wanted ? -1 : rows.findIndex((r) => r.option.selected && !off(r.option));
    if (now >= 0) move(now);
    else step(1);
  };
  const stop = closes(l, select, (back) => close(back));
  const close = (back: boolean) => {
    if (over.open !== me) return;
    over.open = null;
    stop();
    l.remove();
    select.removeAttribute("data-open");
    if (back && select.isConnected) select.focus({ preventScroll: true });
  };
  const take = (i: number) => {
    const seen = rows[i]?.option;
    if (!seen || off(seen)) return;
    // The page may have put its choices in again since it opened: the same one, where it stands now.
    const option =
      seen.parentElement && seen.isConnected
        ? seen
        : [...select.options].find((o) => o.value === seen.value && o.label === seen.label);
    if (!option) return openMenu(select, search?.value, true);
    // The focus is the select's again first: a page that writes itself again on a change gives it back to the new one.
    close(true);
    if (select.isConnected && select.selectedIndex !== option.index)
      choose(select, () => {
        select.selectedIndex = option.index;
      });
  };
  const keys = new Map<string, () => void>([
    ["ArrowDown", () => step(1)],
    ["ArrowUp", () => step(-1)],
    ["Home", () => step(1, -1)],
    ["End", () => step(-1, rows.length)],
    ["PageDown", () => (at + 8 < rows.length ? step(1, at + 7) : step(-1, rows.length))],
    ["PageUp", () => (at - 8 >= 0 ? step(-1, at - 7) : step(1, -1))],
    ["Enter", () => take(at)],
    ["Tab", () => close(true)],
  ]);
  let typed = "";
  let typedAt = 0;
  menu.addEventListener("keydown", (e) => {
    // Enter and the arrows are the keyboard's own while it puts a letter together.
    if (e.isComposing) return e.stopPropagation();
    if (search && (e.key === "Home" || e.key === "End")) return;
    const go = keys.get(e.key) ?? (e.key === " " && !search ? keys.get("Enter") : undefined);
    if (go) {
      if (e.key !== "Tab") e.preventDefault();
      // What's pressed in the menu is the menu's, not a shortcut of the page under it.
      e.stopPropagation();
      go();
    } else if (!search && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      typed = (e.timeStamp - typedAt < 700 ? typed : "") + e.key.toLowerCase();
      typedAt = e.timeStamp;
      // The same letter again is the next one that begins with it.
      const one = [...typed].every((c) => c === typed[0]) ? (typed[0] as string) : typed;
      const hits = rows.flatMap((r, i) =>
        r.option.label.trim().toLowerCase().startsWith(one) && !off(r.option) ? [i] : [],
      );
      const hit = (one.length < typed.length || typed.length === 1 ? hits.find((i) => i > at) : undefined) ?? hits[0];
      if (hit !== undefined) move(hit);
      e.preventDefault();
    }
    // Nor is what's typed in its search.
    e.stopPropagation();
  });
  search?.addEventListener("input", () => {
    fill(search.value);
    place();
  });
  // Pressing in the menu never takes the focus from its search.
  menu.addEventListener("mousedown", (e) => e.target !== search && e.preventDefault());

  const me = {
    of: select,
    close,
    again: (at: HTMLElement) => at instanceof HTMLSelectElement && openMenu(at, search?.value, true),
  };
  over.open = me;
  select.setAttribute("data-open", "");
  if (search) search.value = words;
  fill(words);
  const place = beside(l, select, menu, 200);
  if (at >= 0) rows[at]?.el.scrollIntoView({ block: "nearest" });
  (search ?? list).focus({ preventScroll: true });
}

/** A select with one choice, as a page writes it: a list box and several choices at once stay the browser's. */
const ours = (target: EventTarget | null): HTMLSelectElement | null =>
  target instanceof HTMLSelectElement &&
  !target.multiple &&
  target.size < 2 &&
  !target.disabled &&
  !target.matches(":disabled")
    ? target
    : null;

/** The select whose label was pressed, unless the press was on something in the label with a use of its own. */
const labelled = (target: EventTarget | null): HTMLSelectElement | null => {
  const label = target instanceof Element ? target.closest("label") : null;
  const own = (target as Element | null)?.closest("a[href],button,input,select,textarea,summary");
  return label && !(own && label.contains(own)) ? ours(label.control) : null;
};

export function finishSelects() {
  const press = (select: HTMLSelectElement) => {
    if (over.open?.of === select) return over.open.close(true);
    select.focus({ preventScroll: true });
    openMenu(select);
  };
  let answered: EventTarget | null = null;
  window.addEventListener(
    "mousedown",
    (e) => {
      const select = e.button === 0 && !finger.last ? ours(e.target) : null;
      answered = select;
      if (!select || e.defaultPrevented) return;
      e.preventDefault();
      press(select);
    },
    true,
  );
  // A select is also opened with no press on it: by its label, which the browser passes on as a click, and by a screen
  // reader or a script, which send only the click. Left alone, those open the browser's own menu.
  window.addEventListener(
    "click",
    (e) => {
      const pressed = answered;
      answered = null;
      if (finger.last || e.defaultPrevented) return;
      const select = labelled(e.target) ?? (e.target === pressed ? null : ours(e.target));
      if (!select) return;
      e.preventDefault();
      press(select);
    },
    true,
  );
  const native = HTMLSelectElement.prototype.showPicker;
  HTMLSelectElement.prototype.showPicker = function () {
    if (ours(this) && !finger.last) openMenu(this);
    else native?.call(this);
  };
  window.addEventListener(
    "keydown",
    (e) => {
      const select = ours(e.target);
      if (!select || e.metaKey || e.ctrlKey || e.defaultPrevented) return;
      if (e.key === " " || e.key === "Enter" || e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "F4") {
        e.preventDefault();
        openMenu(select);
      }
    },
    true,
  );
}
