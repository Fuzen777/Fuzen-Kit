import { Children, type ReactNode } from "react";

/**
 * Wraps each run of plain text in `.fui-truncate`, so it can end with "…" beside icons and badges.
 * Elements stay as they are.
 */
export function truncateText(children: ReactNode): ReactNode {
  const parts: ReactNode[] = [];
  let run = "";
  const closeRun = () => {
    const text = run.trim();
    if (text) {
      // The spaces around it stay outside, or a screen reader would join it to what follows.
      const [before, after] = run.split(text, 2);
      parts.push(before, <span key={`text-${parts.length}`} className="fui-truncate">{text}</span>, after);
    }
    run = "";
  };
  for (const child of Children.toArray(children)) {
    if (typeof child === "string" || typeof child === "number") {
      run += child;
    } else {
      closeRun();
      parts.push(child);
    }
  }
  closeRun();
  return parts;
}
