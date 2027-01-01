/**
 * The runtime every App frame loads, built once per process: React, ECharts, the kit and the bridge as one bundle,
 * with the kit's styles and OpenDash's tokens for light and dark inside it. Its hash names its path, so a frame always
 * asks for the runtime it was given, and a new one never reaches a page cached with the old.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tokens } from "@opendash/tokens";
import * as esbuild from "esbuild";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_DIR = path.join(HERE, "../runtime");

export interface BuiltRuntime {
  js: string;
  hash: string;
  bytes: number;
}

const vars = (t: Record<string, string>) =>
  Object.entries(t)
    .map(([k, v]) => `--${k}:${v};`)
    .join("");

/**
 * The kit's quieter colours, worked out from the few an App sets. Each was a colour of its own per theme: an App with a
 * light page of its own got black filters and search boxes from someone's dark theme.
 */
const worked = (at: { second: number; behind: number; line: number; soft: number; ink: number }) =>
  vars({
    "field-background": "var(--surface)",
    "field-foreground": "var(--foreground)",
    "field-border": "var(--border)",
    "surface-secondary": `color-mix(in srgb,var(--foreground) ${at.second}%,var(--surface))`,
    "background-secondary": `color-mix(in srgb,var(--foreground) ${at.behind}%,var(--background))`,
    separator: `color-mix(in srgb,var(--foreground) ${at.line}%,var(--surface))`,
    "accent-soft": `color-mix(in srgb,var(--accent) ${at.soft}%,transparent)`,
    "accent-soft-foreground": `color-mix(in srgb,var(--accent) ${at.ink}%,var(--foreground))`,
  });

/** Geist, as OpenDash itself is set: inside the runtime, since the frame loads nothing (SIL OFL, fonts/OFL.txt). */
const face = (family: string, file: string) =>
  `@font-face{font-family:"${family}";font-weight:100 900;font-display:block;src:url(data:font/woff2;base64,${readFileSync(path.join(RUNTIME_DIR, "fonts", file)).toString("base64")}) format("woff2")}`;

const PIECES = "/* ---- pieces ---- ";
/**
 * The frame's styles in two sheets. The ground: the typefaces, the theme (OpenDash's choice wins, data-theme, the
 * system's otherwise) and the document's own look, which a free page replaces with its own. Then the kit's pieces.
 */
export function runtimeCss(): { ground: string; pieces: string } {
  const light = vars(tokens.light) + worked({ second: 6, behind: 4.5, line: 10, soft: 15, ink: 67 });
  const dark = vars(tokens.dark) + worked({ second: 3.3, behind: 3, line: 3.6, soft: 12, ink: 59 });
  const kit = readFileSync(path.join(RUNTIME_DIR, "kit.css"), "utf8");
  const cut = kit.indexOf(PIECES);
  if (cut < 0) throw new Error("kit.css says where its pieces begin");
  return {
    ground: [
      face("Geist", "Geist-Variable.woff2"),
      face("Geist Mono", "GeistMono-Variable.woff2"),
      `:root{--font-sans:Geist,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;--font-mono:"Geist Mono",ui-monospace,"SF Mono",Menlo,monospace}`,
      `:root{color-scheme:light;${light}}`,
      `:root[data-theme="dark"]{color-scheme:dark;${dark}}`,
      `@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){color-scheme:dark;${dark}}}`,
      kit.slice(0, cut),
    ].join("\n"),
    pieces: kit.slice(cut),
  };
}

let built: Promise<BuiltRuntime> | null = null;

/** The runtime, built on first use and kept for the life of the process. */
export function runtime(): Promise<BuiltRuntime> {
  built ??= buildRuntime().catch((error) => {
    built = null;
    throw error;
  });
  return built;
}

export async function buildRuntime(): Promise<BuiltRuntime> {
  const { ground, pieces } = runtimeCss();
  const finish = readFileSync(path.join(RUNTIME_DIR, "finish/finish.css"), "utf8");
  const res = await esbuild.build({
    entryPoints: [path.join(RUNTIME_DIR, "index.tsx")],
    bundle: true,
    write: false,
    format: "iife",
    minify: true,
    jsx: "automatic",
    target: "es2022",
    charset: "utf8",
    legalComments: "none",
    define: {
      "process.env.NODE_ENV": '"production"',
      __OD_GROUND__: JSON.stringify(ground),
      __OD_PIECES__: JSON.stringify(pieces),
      __OD_FINISH__: JSON.stringify(finish),
    },
    logLevel: "silent",
  });
  const js = res.outputFiles[0]?.text ?? "";
  return { js, hash: createHash("sha256").update(js).digest("hex").slice(0, 32), bytes: Buffer.byteLength(js) };
}
