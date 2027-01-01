const FENCE = /^(?:\s|>)*(?:[-*+]\s+|\d+[.)]\s+)?(`{3,}|~{3,})/;
const TASK = /^((?:\s|>)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(?=\][ \t]+\S)/;

/** Checks or unchecks a checklist item, counted from 0 in the order they show. The rest of the text stays as it is. */
export function toggleMarkdownTask(markdown: string, index: number): string {
  const lines = markdown.split("\n");
  let fence = "";
  let count = 0;
  for (const [at, line] of lines.entries()) {
    const marker = FENCE.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = "";
      continue;
    }
    if (fence || !TASK.test(line)) continue;
    if (count === index) {
      lines[at] = line.replace(TASK, (_, start: string, mark: string) => `${start}${mark === " " ? "x" : " "}`);
      return lines.join("\n");
    }
    count += 1;
  }
  return markdown;
}
