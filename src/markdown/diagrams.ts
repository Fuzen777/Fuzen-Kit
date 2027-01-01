import { sanitizeDiagram } from "./sanitize.js";

/** The parts of Mermaid that are used, so this package doesn't depend on it. */
export interface MermaidLibrary {
  initialize: (config: { startOnLoad: boolean; securityLevel: "strict"; theme: "dark" | "default"; htmlLabels: boolean; flowchart: { htmlLabels: boolean } }) => void;
  render: (id: string, source: string) => Promise<{ svg: string }>;
}

/** Such as `() => import("mermaid")`, so it is only downloaded for a text that holds a diagram. */
export type LoadMermaid = () => Promise<{ default: MermaidLibrary }>;

export type DiagramResult = { svg: string } | { problem: string };

let diagramCount = 0;
/** Mermaid has one theme at a time and can't draw two diagrams at once, so they wait for each other. */
let queue: Promise<unknown> = Promise.resolve();

export function drawDiagram(loadMermaid: LoadMermaid, source: string, isDark: boolean): Promise<DiagramResult> {
  const drawing = queue.then(async (): Promise<DiagramResult> => {
    diagramCount += 1;
    const id = `fui-diagram-${diagramCount}`;
    try {
      const { default: mermaid } = await loadMermaid();
      // Labels made of HTML are dropped by the check that keeps diagrams safe, so they are drawn as text.
      mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: isDark ? "dark" : "default", htmlLabels: false, flowchart: { htmlLabels: false } });
      const { svg } = await mermaid.render(id, source);
      return { svg: sanitizeDiagram(svg) };
    } catch (error) {
      // Mermaid leaves its own error drawing at the end of the page.
      document.getElementById(`d${id}`)?.remove();
      return { problem: error instanceof Error ? error.message : String(error) };
    }
  });
  queue = drawing;
  return drawing;
}
