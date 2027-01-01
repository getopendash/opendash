// Runs before any App code. CSP can't stop WebRTC (its directive hasn't shipped) or WebKit's preconnects, so the
// runtime removes what an App never needs. A fresh realm can't be borrowed back: the frame's opaque origin makes any
// child frame cross-origin to it (tested in all three engines).
//
// Every built-in the checks below rely on is captured here, before App code exists, and called through those
// captured references. An App can replace Set.prototype.has, String.prototype.toLowerCase, Array.prototype.pop,
// Symbol.hasInstance or an accessor like localName afterwards; the checks never look at the replacements. (A first
// version used the live prototypes, and a <link> got through in WebKit that way.)
const apply = Reflect.apply;
const defineProperty = Object.defineProperty;
const getDescriptor = Object.getOwnPropertyDescriptor;
const Str = String;
const DOMEx = DOMException;
const setHas = Set.prototype.has;
const toLower = String.prototype.toLowerCase;
const lastIndexOf = String.prototype.lastIndexOf;
const strSlice = String.prototype.slice;
const nodeTypeOf = (getDescriptor(Node.prototype, "nodeType") as PropertyDescriptor).get as () => number;
const localNameOf = (getDescriptor(Element.prototype, "localName") as PropertyDescriptor).get as () => string;
const elementQuery = Element.prototype.querySelector;
const fragmentQuery = DocumentFragment.prototype.querySelector;
const trim = String.prototype.trim;
const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const getter = (proto: object, name: string) => (getDescriptor(proto, name) as PropertyDescriptor).get as () => unknown;
const setter = (proto: object, name: string) =>
  (getDescriptor(proto, name) as PropertyDescriptor).set as (v: unknown) => void;
const namespaceOf = getter(Element.prototype, "namespaceURI");
const firstChildOf = getter(Node.prototype, "firstChild");
const nextSiblingOf = getter(Node.prototype, "nextSibling");
const parentElementOf = getter(Node.prototype, "parentElement");
const contentOf = getter(HTMLTemplateElement.prototype, "content");
const setInner = setter(Element.prototype, "innerHTML");
const setText = setter(Node.prototype, "textContent");
const makeFragment = Document.prototype.createDocumentFragment;
const appendChild = Node.prototype.appendChild;
const removeChild = Node.prototype.removeChild;
const attributeNames = Element.prototype.getAttributeNames;
const getAttribute = Element.prototype.getAttribute;
const removeAttribute = Element.prototype.removeAttribute;
const elementReplace = Element.prototype.replaceChildren;
const fragmentReplace = DocumentFragment.prototype.replaceChildren;
const replaceWith = Element.prototype.replaceWith;
const putBefore = Element.prototype.before;
const putAfter = Element.prototype.after;
const putFirst = Element.prototype.prepend;
const putLast = Element.prototype.append;

const refuse = (what: string) => () => {
  throw new DOMEx(`${what} isn't available to Apps`, "SecurityError");
};

/** What stands around a page writing an element's markup again: its frame gives the person their place back (finish). */
let rewrite = (_: Element, write: () => void): void => write();
export const onRewrite = (around: typeof rewrite): void => {
  rewrite = around;
};

export function lockdown(): void {
  const w = window as unknown as Record<string, unknown>;
  for (const k of [
    "RTCPeerConnection",
    "webkitRTCPeerConnection",
    "RTCDataChannel",
    "WebTransport",
    "SharedWorker",
    "Worker",
    "WebSocket",
    "EventSource",
    "XMLHttpRequest",
    "fetch",
    "DOMParser",
    "XSLTProcessor",
    "BroadcastChannel",
  ]) {
    try {
      defineProperty(window, k, { value: undefined, configurable: false, writable: false });
    } catch {
      w[k] = undefined;
    }
  }
  try {
    defineProperty(Navigator.prototype, "sendBeacon", { value: refuse("sendBeacon"), configurable: false });
  } catch {
    /* ignore */
  }

  // Elements an App never renders: anything that fetches, navigates or embeds. The kit draws links through the host.
  const blocked = new Set([
    "link",
    "meta",
    "base",
    "iframe",
    "frame",
    "object",
    "embed",
    "script",
    "form",
    "a",
    "area",
    "portal",
    "audio",
    "video",
    "source",
    "track",
    "image",
    "use",
    "foreignobject",
  ]);
  const isBlocked = (name: string) => apply(setHas, blocked, [apply(toLower, name, [])]) as boolean;
  const localPart = (name: string) => apply(strSlice, name, [apply(lastIndexOf, name, [":"]) + 1]) as string;
  const sel = "link,meta,base,iframe,frame,object,embed,script,form,a,area,portal,audio,video,source,track";

  const create = Document.prototype.createElement;
  defineProperty(Document.prototype, "createElement", {
    configurable: false,
    writable: false,
    value: function (this: Document, tag: unknown, opts?: ElementCreationOptions) {
      const name = Str(tag); // converted once: the same string is checked and created
      if (isBlocked(name)) throw new DOMEx(`<${name}> isn't available to Apps`, "SecurityError");
      return apply(create, this, [name, opts]);
    },
  });
  const createNS = Document.prototype.createElementNS;
  defineProperty(Document.prototype, "createElementNS", {
    configurable: false,
    writable: false,
    value: function (this: Document, ns: unknown, tag: unknown, opts?: ElementCreationOptions) {
      const name = Str(tag);
      if (isBlocked(localPart(name))) throw new DOMEx(`<${name}> isn't available to Apps`, "SecurityError");
      return apply(createNS, this, [ns == null ? null : Str(ns), name, opts]);
    },
  });

  // Cloning or importing one of them, or a tree holding one.
  const guard = <T extends Node>(n: T): T => {
    const type = apply(nodeTypeOf, n, []) as number;
    if (type === 1 && (isBlocked(apply(localNameOf, n, []) as string) || apply(elementQuery, n, [sel])))
      throw new DOMEx("That element can't be copied in an App", "SecurityError");
    if (type === 11 && apply(fragmentQuery, n, [sel]))
      throw new DOMEx("That fragment can't be copied in an App", "SecurityError");
    return n;
  };
  const clone = Node.prototype.cloneNode;
  defineProperty(Node.prototype, "cloneNode", {
    configurable: false,
    writable: false,
    value: function (this: Node, deep?: boolean) {
      return guard(apply(clone, this, [deep]) as Node);
    },
  });
  const imp = Document.prototype.importNode;
  defineProperty(Document.prototype, "importNode", {
    configurable: false,
    writable: false,
    value: function (this: Document, n: Node, deep?: boolean) {
      return guard(apply(imp, this, [guard(n), deep]) as Node);
    },
  });
  const adopt = Document.prototype.adoptNode;
  defineProperty(Document.prototype, "adoptNode", {
    configurable: false,
    writable: false,
    value: function (this: Document, n: Node) {
      return apply(adopt, this, [guard(n)]);
    },
  });

  // A string turned into DOM: a free page's script writes its markup this way. It's read in a template first, whose
  // document runs and loads nothing; what an App never renders is taken out there, node by node; and the nodes that
  // are left go in as nodes, never read as text again.
  const clean = (markup: unknown, context: Element | null): DocumentFragment => {
    const text = Str(markup); // converted once: the same string is read and put in
    const holder = apply(create, document, ["template"]) as HTMLTemplateElement;
    const content = () => apply(contentOf, holder, []) as DocumentFragment;
    // Shapes written into a drawing are read as a drawing's.
    if (context && apply(namespaceOf, context, []) === SVG) {
      apply(setInner, holder, [`<svg>${text}</svg>`]);
      const drawing = apply(firstChildOf, content(), []) as Element | null;
      if (!drawing) return content();
      sweep(content());
      const out = apply(makeFragment, document, []) as DocumentFragment;
      for (let n = apply(firstChildOf, drawing, []); n; n = apply(firstChildOf, drawing, []))
        apply(appendChild, out, [n]);
      return out;
    }
    apply(setInner, holder, [text]);
    sweep(content());
    return content();
  };
  const loads = new Set(["src", "srcset", "poster", "background", "data", "srcdoc", "action", "formaction", "ping"]);
  const goes = new Set(["href", "xlink:href"]);
  const sweep = (parent: Node): void => {
    let n = apply(firstChildOf, parent, []) as Node | null;
    while (n) {
      const next = apply(nextSiblingOf, n, []) as Node | null;
      const type = apply(nodeTypeOf, n, []) as number;
      if (type === 1) {
        const el = n as Element;
        const name = apply(toLower, apply(localNameOf, el, []) as string, []) as string;
        const space = apply(namespaceOf, el, []);
        // A stylesheet in a string is as often a customer's words as the page's: the page has /styles.css.
        if ((space !== HTML && space !== SVG) || name === "style" || isBlocked(name)) {
          apply(removeChild, parent, [el]);
        } else {
          const names = apply(attributeNames, el, []) as string[];
          for (let i = 0; i < names.length; i += 1) {
            const key = names[i] as string;
            const k = apply(toLower, key, []) as string;
            const value = apply(trim, apply(getAttribute, el, [key]) as string, []) as string;
            const bad =
              apply(strSlice, k, [0, 2]) === "on" ||
              (apply(setHas, goes, [k]) && apply(strSlice, value, [0, 1]) !== "#") ||
              (apply(setHas, loads, [k]) && apply(toLower, apply(strSlice, value, [0, 5]), []) !== "data:");
            if (bad) apply(removeAttribute, el, [key]);
          }
          if (name === "template" && space === HTML) sweep(apply(contentOf, el, []) as DocumentFragment);
          sweep(el);
        }
      } else if (type !== 3) apply(removeChild, parent, [n]);
      n = next;
    }
  };
  /** Elements that hold text alone: what's put in one is its text. */
  const textOnly = new Set(["style", "textarea", "title"]);
  const fill = (target: Element | ShadowRoot, v: unknown): void => {
    const isElement = (apply(nodeTypeOf, target, []) as number) === 1;
    const name = isElement ? (apply(toLower, apply(localNameOf, target, []) as string, []) as string) : "";
    if (apply(setHas, textOnly, [name])) return void apply(setText, target, [Str(v)]);
    const into = name === "template" ? (apply(contentOf, target, []) as DocumentFragment) : target;
    const nodes = clean(v, isElement ? (target as Element) : null);
    const write = () =>
      apply((apply(nodeTypeOf, into, []) as number) === 1 ? elementReplace : fragmentReplace, into, [nodes]);
    if (isElement) rewrite(target as Element, write);
    else write();
  };
  for (const proto of [Element.prototype, ShadowRoot.prototype]) {
    const d = getDescriptor(proto, "innerHTML");
    if (d)
      defineProperty(proto, "innerHTML", {
        configurable: false,
        get: d.get,
        set(this: Element | ShadowRoot, v: unknown) {
          fill(this, v === null ? "" : v);
        },
      });
  }
  const outer = getDescriptor(Element.prototype, "outerHTML");
  if (outer)
    defineProperty(Element.prototype, "outerHTML", {
      configurable: false,
      get: outer.get,
      set(this: Element, v: unknown) {
        apply(replaceWith, this, [clean(v, apply(parentElementOf, this, []) as Element | null)]);
      },
    });
  defineProperty(Element.prototype, "insertAdjacentHTML", {
    configurable: false,
    writable: false,
    value: function (this: Element, where: unknown, v: unknown) {
      const at = apply(toLower, Str(where), []) as string;
      const inside = at === "afterbegin" || at === "beforeend";
      const nodes = clean(v, inside ? this : (apply(parentElementOf, this, []) as Element | null));
      if (at === "beforebegin") apply(putBefore, this, [nodes]);
      else if (at === "afterend") apply(putAfter, this, [nodes]);
      else if (at === "afterbegin") apply(putFirst, this, [nodes]);
      else if (at === "beforeend") apply(putLast, this, [nodes]);
      else throw new DOMEx(`insertAdjacentHTML takes beforebegin, afterbegin, beforeend or afterend`, "SyntaxError");
    },
  });
  // The other ways stay refused.
  for (const [proto, prop] of [
    [Element.prototype, "setHTMLUnsafe"],
    [ShadowRoot.prototype, "setHTMLUnsafe"],
    [Range.prototype, "createContextualFragment"],
    [Document.prototype, "write"],
    [Document.prototype, "writeln"],
    [Document.prototype, "open"],
    [Document.prototype, "execCommand"],
    [DOMImplementation.prototype, "createHTMLDocument"],
    [DOMImplementation.prototype, "createDocument"],
  ] as const) {
    if (prop in proto) defineProperty(proto, prop, { configurable: false, writable: false, value: refuse(prop) });
  }
  if ("parseHTMLUnsafe" in Document)
    defineProperty(Document, "parseHTMLUnsafe", {
      configurable: false,
      writable: false,
      value: refuse("parseHTMLUnsafe"),
    });
  for (const k of ["open", "print"])
    defineProperty(window, k, { configurable: false, writable: false, value: refuse(k) });
}
