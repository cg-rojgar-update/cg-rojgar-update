// Lekh (plain text) ko saaf HTML me badalta hai: heading, bullets, paragraph.
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function isHeadingLine(line) {
  const t = line.trim();
  return t.length > 0 && t.length <= 80 && !/^[•\-\*\d]+[\.\)]?\s/.test(t) && !/[।.,;:!]$/.test(t) && !t.includes("  ");
}

export function articleToHtml(text) {
  const blocks = String(text || "").replace(/\r/g, "").split(/\n{2,}/);
  const out = [];
  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    let i = 0;
    while (i < lines.length) {
      const l = lines[i];
      if (/^•\s*/.test(l)) {
        const items = [];
        while (i < lines.length && /^•\s*/.test(lines[i])) items.push(lines[i++].replace(/^•\s*/, ""));
        out.push(`<ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
      } else if (isHeadingLine(l) && (i < lines.length - 1 || blocks.length > 1)) {
        out.push(`<h2>${esc(l)}</h2>`);
        i++;
      } else {
        out.push(`<p>${esc(l)}</p>`);
        i++;
      }
    }
  }
  return out.join("\n");
}
