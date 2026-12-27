// Enough Markdown for a plan or a report: headings, lists, tables, code,
// paragraphs, bold and links as text. Anything else is shown as it was written.
const inline = text => text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^\s*][^*]*\*)/).map((s, i) =>
  s.startsWith("**") && s.length > 4 ? <b key={i}>{inline(s.slice(2, -2))}</b>
  : s.startsWith("`") && s.length > 2 ? <code key={i}>{s.slice(1, -1)}</code>
  : s.startsWith("*") && s.endsWith("*") && s.length > 2 ? <em key={i}>{s.slice(1, -1)}</em> : s);
const cells = line => line.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());

export function blocksOf(text) {
  const out = [];
  let open = null;    // the block that the next line may belong to
  for (const line of text.split(/\r?\n/)) {
    const fence = /^\s*```/.test(line);
    if (open && open.kind === "code") {
      if (fence) open = null; else open.lines.push(line);
      continue;
    }
    const head = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    const item = line.match(/^\s*(?:([-*+])|\d+[.)])\s+(.*)$/);
    if (fence) out.push(open = { kind: "code", lines: [] });
    else if (!line.trim()) open = null;
    else if (head) { out.push({ kind: "h", level: head[1].length, text: head[2] }); open = null; }
    else if (/^\s*\|/.test(line)) {
      if (!open || open.kind !== "table") out.push(open = { kind: "table", rows: [] });
      if (!/^[\s|:-]+$/.test(line)) open.rows.push(cells(line));
    } else if (item) {
      const kind = item[1] ? "ul" : "ol";
      if (!open || open.kind !== kind) out.push(open = { kind, items: [] });
      open.items.push(item[2]);
    } else if (open && open.items) open.items[open.items.length - 1] += " " + line.trim();
    else if (open && open.kind === "p") open.text += " " + line.trim();
    else out.push(open = { kind: "p", text: line.trim() });
  }
  return out;
}

function Block({ b }) {
  if (b.kind === "h") return b.level === 1 ? <h4 className="first">{inline(b.text)}</h4> : <h4>{inline(b.text)}</h4>;
  if (b.kind === "p") return <p>{inline(b.text)}</p>;
  if (b.kind === "code") return <div className="log">{b.lines.join("\n")}</div>;
  if (b.kind === "table") {
    const [head = [], ...rows] = b.rows;
    return (
      <div className="tablewrap"><table>
        <thead><tr>{head.map((c, i) => <th key={i}>{inline(c)}</th>)}</tr></thead>
        <tbody>{rows.map((r, n) => <tr key={n}>{r.map((c, i) => <td key={i}>{inline(c)}</td>)}</tr>)}</tbody>
      </table></div>
    );
  }
  return <b.kind>{b.items.map((t, n) => <li key={n}>{inline(t)}</li>)}</b.kind>;
}

export default function Markdown({ text }) {
  return <div className="md">{blocksOf(text).map((b, i) => <Block key={i} b={b} />)}</div>;
}
