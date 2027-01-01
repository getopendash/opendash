/**
 * The page as it looks, as a picture the analyst sees (the render check): it wrote the code, and until it looks it
 * knows only what the measurements say. The frame has no network and no way to photograph a screen, so the page draws
 * itself: its own markup and styles inside an SVG, painted on a canvas. Nothing leaves the frame but the picture, sent
 * to the page around it like the findings are. A browser that won't paint one (Safari keeps such a canvas unreadable)
 * gives none, and the check goes on without it.
 *
 * What it reads with is taken before any of the App's code runs. The picture is still the App's own word (its code
 * draws the page), so the server checks it's a small JPEG and the analyst is told it's data.
 */
const Serializer = XMLSerializer;
const Img = Image;
const encode = encodeURIComponent;
const clock = setTimeout.bind(window);

/** How much of a long page is drawn, in screens: what people see first says how it looks. */
const SCREENS = 1.6;
/** The most pixels it holds: what a model reads as one picture, about 1,600 tokens (harness/window.ts counts that). */
const MAX_PIXELS = 1_150_000;
/** Past this the browser is stuck on it: no picture. */
const PAINT_MS = 4_000;

const cssText = (): string =>
  [...document.adoptedStyleSheets, ...document.styleSheets]
    .map((sheet) => {
      try {
        return [...sheet.cssRules].map((r) => r.cssText).join("\n");
      } catch {
        return "";
      }
    })
    .join("\n")
    // It's put between CDATA marks.
    .replaceAll("]]>", "]] >");

const attr = (v: string) => v.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
const attrsOf = (el: Element) => [...el.attributes].map((a) => ` ${a.name}="${attr(a.value)}"`).join("");

/** The page's markup with what only the live one holds: drawings on a canvas, what's typed, what's picked. */
function markup(root: HTMLElement): string {
  const copy = root.cloneNode(true) as HTMLElement;
  const drawn = [...root.querySelectorAll("canvas")];
  [...copy.querySelectorAll("canvas")].forEach((c, i) => {
    const from = drawn[i];
    if (!from) return;
    const img = document.createElement("img");
    img.setAttribute(
      "style",
      `${from.getAttribute("style") ?? ""};width:${from.clientWidth}px;height:${from.clientHeight}px`,
    );
    try {
      img.setAttribute("src", from.toDataURL());
    } catch {
      /* one it can't read stays an empty box */
    }
    c.replaceWith(img);
  });
  const fields = [
    ...root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input,textarea,select"),
  ];
  [...copy.querySelectorAll<HTMLElement>("input,textarea,select")].forEach((f, i) => {
    const from = fields[i];
    if (!from) return;
    if (from instanceof HTMLSelectElement) {
      [...f.querySelectorAll("option")].forEach((o, k) => {
        if (k === from.selectedIndex) o.setAttribute("selected", "");
        else o.removeAttribute("selected");
      });
    } else if (from instanceof HTMLTextAreaElement) f.textContent = from.value;
    else {
      f.setAttribute("value", from.value);
      if (from.checked) f.setAttribute("checked", "");
    }
  });
  return new Serializer().serializeToString(copy);
}

/** The page as a JPEG data URL, or null when this browser won't paint one. */
export async function picture(root: HTMLElement): Promise<string | null> {
  try {
    const width = window.innerWidth;
    const height = Math.round(
      Math.min(Math.max(document.documentElement.scrollHeight, window.innerHeight), window.innerHeight * SCREENS),
    );
    // Whatever moves is drawn where it ends: a page that fades in would be a picture of nothing.
    const still =
      "*,*::before,*::after{animation-delay:-600s!important;animation-play-state:paused!important;transition:none!important}";
    const page =
      `<html xmlns="http://www.w3.org/1999/xhtml"${attrsOf(document.documentElement)}><head><style><![CDATA[${cssText()}\n${still}]]></style></head>` +
      `<body${attrsOf(document.body)}>${markup(root)}</body></html>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${page}</foreignObject></svg>`;
    const img = new Img();
    img.src = `data:image/svg+xml;charset=utf-8,${encode(svg)}`;
    const painted = await Promise.race([
      img.decode().then(() => true),
      new Promise<false>((r) => clock(() => r(false), PAINT_MS)),
    ]);
    if (!painted) return null;
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (width * height)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const on = canvas.getContext("2d");
    if (!on) return null;
    on.fillStyle = getComputedStyle(document.body).backgroundColor || "#fff";
    on.fillRect(0, 0, canvas.width, canvas.height);
    on.drawImage(img, 0, 0, canvas.width, canvas.height);
    const jpeg = canvas.toDataURL("image/jpeg", 0.8);
    return jpeg.startsWith("data:image/jpeg;base64,") ? jpeg : null;
  } catch {
    return null;
  }
}
