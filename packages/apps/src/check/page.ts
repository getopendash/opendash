/**
 * An App written as a web page is: /index.html, its stylesheets, its scripts, in any layout and look. This reads the
 * page apart: its markup (put in the frame through the lockdown's cleaner), its styles and its scripts (bundled, since
 * the frame runs no inline script). What a page can't hold is said here, with its line and what to write instead; the
 * frame's lockdown and policy are what hold.
 */
import { parse, serialize, type DefaultTreeAdapterTypes as Tree, defaultTreeAdapter as tree } from "parse5";
import ts from "typescript";
import { CONDITION_OPS } from "../dashboard/bind";
import type { Definition } from "../dashboard/definition";
import { SOURCE_ATTRIBUTE } from "../select";
import { stylesProblems } from "./css";
import { PAGE } from "./limits";
import { BANNED_TAGS, FIGURE, type Finding } from "./rules";

export interface PageParts {
  /** What stands in its body, each element marked with its line (select to edit). */
  html: string;
  /** Its own <style> blocks, in order. */
  css: string;
  /** Its body's class and style, put on the frame's. */
  body: { className: string; style: string };
  /** Its scripts in order: files of its own, or the ones written in the page (as files of the build alone). */
  scripts: string[];
  inline: Record<string, string>;
  problems: { file: string; line?: number; message: string }[];
  figures: Finding[];
}

const INSTEAD: Record<string, string> = {
  a: "An App has no links: use a <button>, and show or hide your own sections.",
  form: "Nothing is posted from an App: use a <div>, and what its button's click does.",
  iframe: "An App holds no other page.",
  video: "An App plays no media.",
  audio: "An App plays no media.",
};
const FONTS =
  "Geist and Geist Mono are in the App already (font-family: Geist, or 'Geist Mono'); no other font or stylesheet loads from outside.";
/** Tags that say something of a document of its own: nothing here needs them, so they're left out quietly. */
const LEFT_OUT = new Set(["title", "meta"]);
const LOADS = new Set(["src", "srcset", "poster", "background", "data"]);

const attr = (el: Tree.Element, name: string) => el.attrs.find((a) => a.name === name)?.value;
const isOutside = (url: string) => /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(url.trim());
/** "./app.js", "app.js" and "/app.js" are one file. */
const ownPath = (url: string) => `/${url.trim().replace(/^\.?\//, "")}`;

export function readPage(files: Record<string, string>): PageParts {
  const out: PageParts = {
    html: "",
    css: "",
    body: { className: "", style: "" },
    scripts: [],
    inline: {},
    problems: [],
    figures: [],
  };
  const css: string[] = [];
  const document = parse(files[PAGE] ?? "", { sourceCodeLocationInfo: true });
  const line = (n: Tree.ChildNode) => n.sourceCodeLocation?.startLine;
  const problem = (n: Tree.ChildNode, message: string) => {
    const at = line(n);
    out.problems.push({ file: PAGE, ...(at ? { line: at } : {}), message });
  };
  const styled = (n: Tree.ChildNode, text: string) => {
    for (const said of stylesProblems(text)) problem(n, said.replace(/^styles\.css/, "Its style"));
  };
  const textOf = (el: Tree.Element) => el.childNodes.map((c) => (tree.isTextNode(c) ? c.value : "")).join("");

  const script = (el: Tree.Element) => {
    const src = attr(el, "src");
    const type = attr(el, "type") ?? "";
    if (type && !/^(?:module|text\/javascript|application\/javascript)$/i.test(type))
      return problem(el, `A <script type="${type}"> holds no code: read data with opendash.query.`);
    if (src === undefined) {
      const code = textOf(el);
      if (!code.trim()) return;
      const name = `/index.html.${out.scripts.length + 1}.js`;
      // Its own lines, so a mistake is said where it stands in the page.
      const first = el.childNodes[0]?.sourceCodeLocation?.startLine ?? 1;
      out.inline[name] = "\n".repeat(first - 1) + code;
      out.scripts.push(name);
    } else if (isOutside(src)) {
      problem(
        el,
        `No script loads from outside (${src.slice(0, 80)}). Charts are here already: opendash.chart(element, option) takes any ECharts option, opendash.draw(element, "Chart", { … }) draws a query.`,
      );
    } else if (!Object.hasOwn(files, ownPath(src))) {
      problem(el, `There's no file ${ownPath(src)} among the App's files: save it with this page.`);
    } else if (!out.scripts.includes(ownPath(src))) out.scripts.push(ownPath(src));
  };

  const visit = (parent: Tree.ParentNode) => {
    for (const node of [...parent.childNodes]) {
      if (tree.isCommentNode(node)) {
        tree.detachNode(node);
        continue;
      }
      if (tree.isTextNode(node)) {
        if (FIGURE.test(node.value))
          out.figures.push({
            rule: "typed-figure",
            file: PAGE,
            line: line(node) ?? 1,
            message: `A figure in fixed text (“${node.value.trim().slice(0, 40)}”). Put numbers in from a query's answer.`,
          });
        continue;
      }
      if (!tree.isElementNode(node)) continue;
      const name = node.tagName.toLowerCase();
      // A drawing's own <title> is what a shape of it says, not the page's name.
      const named = name === "title" && node.namespaceURI !== "http://www.w3.org/1999/xhtml";
      if (name === "script" || name === "style" || name === "link" || (LEFT_OUT.has(name) && !named)) {
        if (name === "script") script(node);
        if (name === "style") {
          css.push(textOf(node));
          styled(node, textOf(node));
        }
        if (name === "link") {
          const href = attr(node, "href") ?? "";
          if (/icon|manifest|canonical/i.test(attr(node, "rel") ?? "")) {
            // Nothing an App shows.
          } else if (isOutside(href)) problem(node, `${href.slice(0, 80)} won't load. ${FONTS}`);
          else if (!Object.hasOwn(files, ownPath(href)))
            problem(node, `There's no file ${ownPath(href)} among the App's files: save it with this page.`);
          // One of its own stylesheets: all of them are in the App already.
        }
        tree.detachNode(node);
        continue;
      }
      if (BANNED_TAGS.has(name)) problem(node, `<${name}> isn't available in an App. ${INSTEAD[name] ?? ""}`.trim());
      for (const a of node.attrs) {
        const key = a.name.toLowerCase();
        if (key.startsWith("on"))
          problem(node, `${key}="…" doesn't run in an App: add the listener in its script (addEventListener).`);
        else if (key === "style") styled(node, a.value);
        else if (LOADS.has(key) && !/^\s*(?:data:|blob:)/i.test(a.value))
          problem(node, `${key}="${a.value.slice(0, 80)}" won't load: draw it as SVG here, or use a data: image.`);
      }
      const at = node.sourceCodeLocation;
      if (at && node.tagName !== "body" && node.tagName !== "html" && node.tagName !== "head")
        node.attrs.push({ name: SOURCE_ATTRIBUTE, value: `${PAGE}:${at.startLine}:${at.startCol}` });
      if (name === "template") visit((node as Tree.Template).content);
      visit(node);
    }
  };
  visit(document);
  // Forgotten, the page would open and nothing on it would ever come to life.
  const forgotten = Object.hasOwn(files, "/app.js") ? "/app.js" : Object.keys(files).find((f) => /\.(js|ts)$/.test(f));
  if (forgotten && !out.scripts.length && !out.problems.length)
    out.problems.push({
      file: PAGE,
      message: `The page runs none of its scripts: <script src="${forgotten.slice(1)}"></script> goes at the end of its <body>.`,
    });

  const root = document.childNodes.find((n): n is Tree.Element => tree.isElementNode(n) && n.tagName === "html");
  const body = root?.childNodes.find((n): n is Tree.Element => tree.isElementNode(n) && n.tagName === "body");
  if (body) {
    out.html = serialize(body);
    out.body = { className: attr(body, "class") ?? "", style: attr(body, "style") ?? "" };
  }
  out.css = css.join("\n");
  return out;
}

/** An operator a condition doesn't take, by the one that was meant. */
const MEANT: Record<string, string> = {
  "==": "=",
  "===": "=",
  eq: "=",
  is: "=",
  like: "contains",
  ilike: "contains",
  "=<": "<=",
};

/**
 * What a page's scripts ask `opendash` for, held to the manifest: a query or filter it doesn't have, the team's work
 * read from a query that declares none (a panel once said so only after someone had taken a ticket), and a condition
 * with an operator the server doesn't take (a month pressed once changed a list's heading and never its rows).
 */
export function pageCalls(
  files: Record<string, string>,
  d: Definition,
): { file: string; line: number; message: string }[] {
  const out: { file: string; line: number; message: string }[] = [];
  const named = (ids: object) => Object.keys(ids).join(", ") || "none";
  for (const [file, text] of Object.entries(files)) {
    if (!/\.(js|ts)$/.test(file)) continue;
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
    const say = (n: ts.Node, message: string) =>
      out.push({ file, line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, message });
    const functions = new Map<string, ts.SignatureDeclaration>();
    const collect = (n: ts.Node) => {
      if (ts.isFunctionDeclaration(n) && n.name) functions.set(n.name.text, n);
      if (
        ts.isVariableDeclaration(n) &&
        ts.isIdentifier(n.name) &&
        n.initializer &&
        (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))
      )
        functions.set(n.name.text, n.initializer);
      ts.forEachChild(n, collect);
    };
    collect(sf);
    const queryIn = (o: ts.Node | undefined) =>
      o && ts.isObjectLiteralExpression(o)
        ? o.properties.flatMap((p) =>
            ts.isPropertyAssignment(p) && p.name.getText(sf) === "query" && ts.isStringLiteralLike(p.initializer)
              ? [p.initializer]
              : [],
          )[0]
        : undefined;
    const readsWork = (fn: ts.Node | undefined): ts.Node | null => {
      const f = fn && ts.isIdentifier(fn) ? functions.get(fn.text) : (fn as ts.SignatureDeclaration | undefined);
      const answer = f?.parameters?.[0]?.name;
      if (!f || !answer) return null;
      if (ts.isObjectBindingPattern(answer))
        return answer.elements.find((e) => (e.propertyName ?? e.name).getText(sf) === "work") ?? null;
      let found: ts.Node | null = null;
      const look = (n: ts.Node) => {
        if (
          ts.isPropertyAccessExpression(n) &&
          n.name.text === "work" &&
          n.expression.getText(sf) === answer.getText(sf)
        )
          found ??= n;
        ts.forEachChild(n, look);
      };
      look(f);
      return found;
    };
    /** Whether it stands in what a query is asked: a page's own data may have a "where" too. */
    const asked = (n: ts.Node): boolean => {
      for (let p = n.parent; p; p = p.parent)
        if (ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression))
          return /^(?:query|ask|draw)$/.test(p.expression.name.text);
      return false;
    };
    const visit = (n: ts.Node) => {
      if (ts.isPropertyAssignment(n) && n.name.getText(sf) === "where") {
        const surely = asked(n);
        const look = (c: ts.Node) => {
          const [column, op] = ts.isArrayLiteralExpression(c) ? c.elements : [];
          if (op && ts.isStringLiteralLike(op) && column && !ts.isArrayLiteralExpression(column)) {
            if (
              !(CONDITION_OPS as readonly string[]).includes(op.text) &&
              (surely || op.text in MEANT || !/\w/.test(op.text))
            )
              say(
                op,
                `"${op.text}" isn't a condition a query takes: ${MEANT[op.text] ? `write "${MEANT[op.text]}"` : `it's one of ${CONDITION_OPS.map((o) => `"${o}"`).join(", ")}`}.`,
              );
            return;
          }
          ts.forEachChild(c, look);
        };
        look(n.initializer);
      }
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        n.expression.expression.getText(sf) === "opendash"
      ) {
        const call = n.expression.name.text;
        const [first, second, third] = n.arguments;
        const id = call === "query" ? first : call === "draw" ? queryIn(third) : undefined;
        if (id && ts.isStringLiteralLike(id)) {
          const q = Object.hasOwn(d.queries, id.text) ? d.queries[id.text] : undefined;
          if (!q) say(id, `There's no query ${id.text} in the manifest. It has: ${named(d.queries)}.`);
          else if (call === "query" && !q.work) {
            const at = readsWork(second);
            if (at)
              say(
                at,
                `It reads the team's work from ${id.text}, which declares none: add "work" ({ "statuses": [...] }) and a "key" to that query in the manifest.`,
              );
          }
        }
        if (call === "filter" && first && ts.isStringLiteralLike(first) && !Object.hasOwn(d.filters, first.text))
          say(first, `There's no filter ${first.text} in the manifest. It has: ${named(d.filters)}.`);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}
