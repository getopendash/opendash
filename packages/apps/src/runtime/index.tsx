// The frame's runtime: one bundle (React, ECharts, the kit, the bridge) every App's frame loads by hash. The page
// around the frame sends the App to draw (its revision, definition and starting state), again for a new revision (a
// preview as the analyst builds it). The App's own bundle loads after this one and registers its page; it imports
// React and `@opendash/app` as externals that resolve to this runtime's global. The lockdown runs before any of the
// App's code exists.
import { lockdown } from "./lockdown";

declare const __OD_GROUND__: string;
declare const __OD_PIECES__: string;
const ground = new CSSStyleSheet();
ground.replaceSync(__OD_GROUND__);
{
  const pieces = new CSSStyleSheet();
  pieces.replaceSync(__OD_PIECES__);
  document.adoptedStyleSheets = [ground, pieces];
}
lockdown();

import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { createRoot, type Root } from "react-dom/client";
import { type DrawDashboard, FRAME_METHODS, HOST_METHODS, MAX_PRESSES, PICTURE_WIDTHS, TRIED_WIDTH } from "../protocol";
import { mark, notify } from "./bridge";
import {
  AppFilter,
  AppFilters,
  AppSearch,
  AppSelect,
  AppTabs,
  appFailed,
  currentSpeed,
  currentStates,
  Dashboard,
  DataGrid,
  Picker,
  Chart as QueryChart,
  registerApp,
  Segmented,
  Source,
  Summary,
  TracedValue,
  useFilter,
  useQuery,
  useRecord,
  useWork,
} from "./dashboard";
import { finishPage } from "./finish";
import { Fragment as DevFragment, jsxDEV } from "./jsx-dev";
import { unopened } from "./opens";
import { registerPage, shownNow } from "./page";
import { BLOCKED_EVENTS, createPicker } from "./pick";
import { picture } from "./picture";
import { buttonSaying, type ProbeFinding, probe, speedFindings } from "./probe";
import { tryOut } from "./trial";
import { AssumptionProvider, derive, format, useAssumption } from "./values";

mark("runtime");

// This script and the App's bundle after it are `defer`: they run once the document is parsed, in that order, and the
// browser may handle a message between the two. So a draw that comes before DOMContentLoaded (when both have run, and
// the App has registered its page) waits for it, and then the page hears the frame is loaded (it sends the draw then
// too, in case it came up after the frame).
let root: Root | null = null;
let loaded = false;
let waiting: DrawDashboard | null = null;
let drawn: string | null = null;
/** How many queries the App drawn declares. */
let drawnQueries = 0;
const draw = (d: DrawDashboard) => {
  // The page sends a draw at mount and again when it hears the frame loaded: the same revision once is enough.
  if (d.revision === drawn) return;
  drawn = d.revision;
  drawnQueries = Object.keys((d.definition as { queries?: object }).queries ?? {}).length;
  root ??= createRoot(document.getElementById("root") as HTMLElement);
  root.render(
    <AssumptionProvider>
      <Dashboard key={d.revision} draw={d} />
    </AssumptionProvider>,
  );
  mark("drawn");
};
/** An App with no query to wait for is measured as it is, once it has had this long to draw. */
const NO_QUERIES_MS = 2_500;
/** Whether the App drawn is a page of its own HTML: what the frame finishes, and tries. */
let aPage = false;
/** What the pieces of the App drawn here said; an earlier revision's say nothing of it. */
const said = () => (currentStates().revision === drawn ? currentStates().states : {});
/** Until the drawn revision's answers have settled (none loading, for a moment) or twelve seconds pass. */
async function settled() {
  const started = Date.now();
  let quiet = 0;
  for (;;) {
    const states = said();
    const loading = Object.values(states).some((s) => s.state === "loading");
    // One that has queries may ask them late (a loading screen first): it's waited for, up to the twelve seconds.
    const heard = Object.keys(states).length > 0 || (!drawnQueries && Date.now() - started > NO_QUERIES_MS);
    quiet = !loading && heard ? quiet + 1 : 0;
    if (quiet >= 3 || Date.now() - started > 12_000) return;
    await new Promise((r) => setTimeout(r, 300));
  }
}
/** The presses already made in this frame: measured again (its answers were loading), it isn't pressed again. */
let pressed: string | null = null;
/**
 * The render check: once its answers are in, what's wrong at this width goes to the page. With `press`, the screen those
 * buttons open instead of the one the App opens on: only the page's hidden copy is asked to, and it can only read.
 */
async function runProbe(press: string[] = []) {
  await settled();
  const missing: ProbeFinding[] = [];
  const presses = JSON.stringify([drawn, press]);
  if (press.length && pressed !== presses) {
    pressed = presses;
    for (const words of press) {
      const button = buttonSaying(document.getElementById("root") as HTMLElement, words);
      if (!button) {
        missing.push({ kind: "error", message: `No button or tab on the page says "${words}": nothing was opened.` });
        break;
      }
      button.click();
      await settled();
    }
  }
  const states = said();
  // The one drawn here, whatever its pieces said: an App that reads nothing has said nothing.
  const revision = drawn ?? "";
  const root = document.getElementById("root");
  // What's wrong with how it looks at this width, then with how fast its numbers come (the same at every width).
  const shown = shownNow();
  const findings = root
    ? [
        ...missing,
        ...probe(root, states, window.innerWidth),
        ...(shown ? unopened(root, shown) : []),
        ...speedFindings(currentSpeed()),
      ]
    : [];
  const unsettled = Object.values(states).some((s) => s.state === "loading");
  const width = window.innerWidth;
  // Once its answers are in: a picture of loading states shows nothing of the design.
  const shot = root && !unsettled && PICTURE_WIDTHS.includes(width) ? await picture(root) : null;
  // A page is also used, once it has been measured and pictured as it opens (this copy goes after).
  // What was measured and pictured is told whatever comes of it.
  if (root && aPage && !unsettled && width === TRIED_WIDTH)
    findings.push(
      ...(await tryOut(root, said).catch((e: unknown) => {
        console.error(e);
        return [];
      })),
    );
  notify(FRAME_METHODS.probed, {
    revision,
    width,
    findings,
    ...(unsettled ? { unsettled } : {}),
    ...(shot ? { picture: shot } : {}),
  });
}

/**
 * Select to edit: the outline is the runtime's own box over the App (made the first time pick mode is on, once the
 * body exists), moved to the box of what the pointer is over.
 */
let outlineBox: HTMLDivElement | null = null;
const picker = createPicker({
  post: notify,
  revision: () => drawn,
  outline: (box) => {
    if (!box) {
      if (outlineBox) outlineBox.hidden = true;
      return;
    }
    if (!outlineBox) {
      outlineBox = document.createElement("div");
      outlineBox.className = "od-pick-outline";
      outlineBox.setAttribute("aria-hidden", "true");
      document.body.appendChild(outlineBox);
    }
    outlineBox.hidden = false;
    outlineBox.style.transform = `translate(${box.left}px, ${box.top}px)`;
    outlineBox.style.width = `${box.width}px`;
    outlineBox.style.height = `${box.height}px`;
  },
  shown: (on) => document.documentElement.classList.toggle("od-picking", on),
});
// On the window, in the capture phase, added before any App code exists: these run before the App's own listeners
// (React's sit on its root, further down), so a click while picking never reaches the App.
window.addEventListener("pointermove", (e) => picker.move(e.target), { capture: true, passive: true });
window.addEventListener("pointerover", (e) => picker.move(e.target), { capture: true, passive: true });
for (const type of BLOCKED_EVENTS) {
  window.addEventListener(type, (e) => picker.press(type, e), { capture: true, passive: false });
}
window.addEventListener("keydown", (e) => picker.key(e.key, e), { capture: true });
window.addEventListener("scroll", () => picker.reflow(), { capture: true, passive: true });
window.addEventListener("resize", () => picker.reflow(), { passive: true });

document.addEventListener("DOMContentLoaded", () => {
  loaded = true;
  // Both scripts have run by now. With the App's own there and no page registered, it didn't start (a bundle built
  // before it could say why itself).
  if (document.scripts.length > 1) appFailed();
  if (waiting) draw(waiting);
  waiting = null;
  mark("loaded");
});
const parentWindow = window.parent;
window.addEventListener("message", (e) => {
  if (e.source !== parentWindow) return;
  const m = e.data as { jsonrpc?: string; method?: string; params?: { mode?: string } & Partial<DrawDashboard> };
  if (m?.jsonrpc !== "2.0") return;
  if (m.method === HOST_METHODS.theme && (m.params?.mode === "light" || m.params?.mode === "dark")) {
    document.documentElement.dataset.theme = m.params.mode;
  }
  if (m.method === HOST_METHODS.probe) {
    const press = (m.params as { press?: unknown } | undefined)?.press;
    void runProbe(Array.isArray(press) ? press.map(String).slice(0, MAX_PRESSES) : []);
  }
  if (m.method === HOST_METHODS.pick) picker.set((m.params as { on?: unknown } | undefined)?.on === true);
  if (m.method === HOST_METHODS.dashboard && typeof m.params?.revision === "string" && m.params.definition) {
    if (!loaded) waiting = m.params as DrawDashboard;
    else draw(m.params as DrawDashboard);
  }
});

/**
 * What an App imports as `@opendash/app`: React, its data (named queries, filters, the record shown,
 * what-ifs), traced values, and the primitives worth reusing (a chart, a data grid, a written summary). Everything
 * else on its page is its own code.
 */
const appRuntime = {
  React,
  jsxRuntime,
  // What an App's JSX compiles to since select to edit (check.ts builds with jsxDev): marks each DOM element with where
  // it was written. Bundles built before keep `jsxRuntime`.
  jsxDevRuntime: { jsxDEV, Fragment: DevFragment },
  registerApp,
  // A free page: its ground goes under its own CSS (Tailwind's lowest layer), so a plain `body { … }` of its own holds.
  registerPage: (...page: Parameters<typeof registerPage>) => {
    ground.replaceSync(`@layer theme{${__OD_GROUND__}}`);
    finishPage();
    aPage = true;
    registerPage(...page);
  },
  appFailed,
  useQuery,
  useFilter,
  useRecord,
  // Who has a record and where it stands, from the App's own pieces.
  useWork,
  useAssumption,
  derive,
  // A figure says where it comes from on hover.
  Value: TracedValue,
  format,
  Chart: QueryChart,
  DataGrid,
  Source,
  Summary,
  mark,
  // The kit's controls: never hand-rolled in an App.
  Filter: AppFilter,
  Filters: AppFilters,
  Tabs: AppTabs,
  Segmented,
  Picker,
  Select: AppSelect,
  Search: AppSearch,
};
(window as unknown as { __OD_APP__: typeof appRuntime }).__OD_APP__ = appRuntime;
// Apps bundled by an older runtime find React here: their stored bundles are what the frame runs, so it stays as long
// as any of them does (removing it once left every such App drawing nothing).
(window as unknown as { __OD_RUNTIME__: { React: typeof React; jsxRuntime: typeof jsxRuntime } }).__OD_RUNTIME__ = {
  React,
  jsxRuntime,
};
