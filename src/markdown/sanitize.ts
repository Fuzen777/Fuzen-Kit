import createPurifier, { type DOMPurify, type WindowLike } from "dompurify";

const TAGS = [
  "a", "blockquote", "br", "button", "code", "del", "details", "div", "em", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "img", "input", "kbd",
  "li", "mark", "ol", "p", "pre", "span", "strong", "sub", "summary", "sup", "table", "tbody", "td", "th", "thead", "tr", "u", "ul",
  "svg", "path", "rect", "circle", "line", "polyline",
];
const ATTRIBUTES = [
  "align", "alt", "aria-hidden", "checked", "class", "data-color", "data-diagram", "data-digits", "data-inline", "data-language", "data-line", "data-mention", "data-numbers", "data-task", "data-tone", "data-tooltip",
  "disabled", "href", "open", "src", "start", "style", "type",
  "cx", "cy", "d", "fill", "height", "points", "r", "rx", "ry", "stroke", "stroke-linecap", "stroke-linejoin", "stroke-width", "viewbox", "width", "x", "x1", "x2", "y", "y1", "y2",
];

let purifier: DOMPurify | null = null;

/** An instance of its own, so what an app sets on DOMPurify doesn't change this one, nor the other way round. */
function getPurifier(): DOMPurify | null {
  if (typeof window === "undefined") return null;
  if (!purifier) {
    // Two copies of the browser types, this package's and the app's, never match each other.
    purifier = createPurifier(window as unknown as WindowLike);
    purifier.addHook("uponSanitizeAttribute", (_node, attribute) => {
      if (attribute.attrName === "style" && !/^color: [^;:]+$/.test(attribute.attrValue)) attribute.keepAttr = false;
    });
  }
  return purifier;
}

/** A second check of what the renderer wrote, which already escapes everything it doesn't know. */
export function sanitizeMarkdownHtml(html: string): string {
  return getPurifier()?.sanitize(html, { ALLOWED_TAGS: TAGS, ALLOWED_ATTR: ATTRIBUTES, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false }) ?? html;
}

export function sanitizeDiagram(svg: string): string {
  return getPurifier()?.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true } }) ?? "";
}
