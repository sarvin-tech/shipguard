/** Small helpers for turning a string index into line/column and pulling out a line. */

export function lineStarts(content: string): number[] {
  const starts = [0];
  for (let i = 0; i < content.length; i++) if (content[i] === "\n") starts.push(i + 1);
  return starts;
}

export function position(content: string, index: number): { line: number; column: number } {
  let line = 1;
  let lastBreak = -1;
  for (let i = 0; i < index && i < content.length; i++) {
    if (content[i] === "\n") {
      line++;
      lastBreak = i;
    }
  }
  return { line, column: index - lastBreak };
}

export function lineAt(content: string, line: number): string {
  return content.split(/\r?\n/)[line - 1] ?? "";
}

export function trimSnippet(s: string, max = 160): string {
  const t = s.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Remove // and /* *\/ comments while keeping offsets (comment chars become spaces). */
export function blankComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\/|(^|[^:\\])\/\/[^\n]*/g, (m, pre: string | undefined) => {
    const keep = pre ?? "";
    return keep + m.slice(keep.length).replace(/[^\n]/g, " ");
  });
}
