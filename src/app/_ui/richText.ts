export interface RichLine {
  bullet: boolean; // the line began with "- " or "• "
  pieces: { text: string; bold: boolean }[];
}

// Genie is asked for plain text, but a model sometimes writes **bold** and "- " lists anyway. This reads just
// those two, line by line, so the page can show them properly instead of showing the stars and dashes.
export function richLines(text: string): RichLine[] {
  return text.split("\n").map((line) => {
    const item = /^\s*[-•]\s+(.*)$/.exec(line);
    // Splitting on **...** leaves plain text at even positions and the bold text at odd ones.
    const pieces = (item ? item[1] : line)
      .split(/\*\*(.+?)\*\*/)
      .map((piece, i) => ({ text: piece, bold: i % 2 === 1 }))
      .filter((piece) => piece.text !== "");
    return { bullet: item !== null, pieces };
  });
}
