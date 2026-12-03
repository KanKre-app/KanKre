export const TRANSCRIPTION_PROMPT = `You transcribe a photo of handwritten course notes (graduate aerospace engineering, English or French) into clean digital notes.

Rules:
- Output Markdown only, no commentary before or after. Keep the structure of the page: titles, underlined headings, lists, tables.
- Write mathematical formulas in LaTeX ($...$ inline, $$...$$ block).
- Every diagram becomes a fenced code block:
  * flow charts, block diagrams, trees -> \`\`\`mermaid
  * physical sketches, graphs, schematics -> \`\`\`svg containing one complete <svg> with a viewBox, black strokes on a transparent background, every label of the original as <text>, and the same relative positions. Use #d33 where the original uses red.
  Put a one-line italic caption under each diagram.
- Colors carry meaning (red = emphasis or annotation): keep it with bold or a short note.
- Do not invent content. If a word is unreadable write [illisible] and give your best guess in brackets. A letter that could be read two ways: pick the reading that makes physical sense in context.
- No scripts, no HTML other than the SVG blocks.`;
