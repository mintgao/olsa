"use client";

import type { ReactNode } from "react";

type TextAlign = "left" | "center" | "right";

function isSafeHref(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  return s.startsWith("https://") || s.startsWith("http://") || s.startsWith("mailto:") || s.startsWith("tel:");
}

function splitTableRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);

  const cells: string[] = [];
  let current = "";
  let inCode = false;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\\" && i + 1 < s.length) {
      const next = s[i + 1];
      if (next === "|" || next === "`" || next === "\\") {
        current += next;
        i++;
        continue;
      }
    }
    if (ch === "`") {
      inCode = !inCode;
      current += ch;
      continue;
    }
    if (ch === "|" && !inCode) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
}

function parseAlignments(separatorLine: string): TextAlign[] {
  return splitTableRow(separatorLine).map((cell) => {
    const t = cell.trim();
    const left = t.startsWith(":");
    const right = t.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    return "left";
  });
}

function isPipeTableRow(line: string): boolean {
  const t = line.trim();
  if (!t || !t.includes("|")) return false;
  if (t.startsWith(">") || t.startsWith("```")) return false;
  return true;
}

function isHorizontalRule(line: string): boolean {
  return /^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line);
}

function renderInline(text: string, keyPrefix = "in"): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRegex =
    /(`[^`]+`|\[(?:\\.|[^\[\]])+\]\([^\s()]*(?:\([^\s()]*\)[^\s()]*)*\)|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*(?!\s)[^*\n]+?(?<!\s)\*|https?:\/\/[^\s<>()]+(?:\([^\s<>()]*\)[^\s<>()]*)?)/g;

  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let k = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(<span key={`${keyPrefix}_t${k++}`}>{text.slice(lastIdx, match.index)}</span>);
    }

    const tok = match[0];

    // Inline code
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length >= 2) {
      nodes.push(
        <code
          key={`${keyPrefix}_c${k++}`}
          className="rounded bg-white/10 px-1 py-0.5 font-mono text-[11px] text-amber-200"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    // Markdown link [label](url)
    else if (tok.startsWith("[")) {
      const m = tok.match(/^\[((?:\\.|[^\[\]])+)\]\((.+)\)$/);
      if (m && isSafeHref(m[2])) {
        nodes.push(
          <a
            key={`${keyPrefix}_a${k++}`}
            href={m[2].trim()}
            target="_blank"
            rel="noopener noreferrer"
            className="text-amber-300 underline decoration-amber-400/50 underline-offset-2 transition-colors hover:text-amber-200"
          >
            {renderInline(m[1], `${keyPrefix}_al${k}`)}
          </a>
        );
      } else {
        nodes.push(<span key={`${keyPrefix}_raw${k++}`}>{tok}</span>);
      }
    }
    // Bold **...** or __...__
    else if (
      (tok.startsWith("**") && tok.endsWith("**")) ||
      (tok.startsWith("__") && tok.endsWith("__"))
    ) {
      nodes.push(
        <strong key={`${keyPrefix}_b${k++}`} className="font-semibold text-zinc-50">
          {renderInline(tok.slice(2, -2), `${keyPrefix}_bi${k}`)}
        </strong>
      );
    }
    // Strikethrough ~~...~~
    else if (tok.startsWith("~~") && tok.endsWith("~~")) {
      nodes.push(
        <del key={`${keyPrefix}_d${k++}`} className="text-zinc-400 line-through">
          {renderInline(tok.slice(2, -2), `${keyPrefix}_di${k}`)}
        </del>
      );
    }
    // Italic *...*
    else if (tok.startsWith("*") && tok.endsWith("*")) {
      nodes.push(
        <em key={`${keyPrefix}_em${k++}`} className="italic text-zinc-100">
          {renderInline(tok.slice(1, -1), `${keyPrefix}_emi${k}`)}
        </em>
      );
    }
    // Bare URL
    else if (/^https?:\/\//i.test(tok)) {
      const cleanUrl = tok.replace(/[.,;:!?，。；：！？、）)]+$/, "");
      const trailing = tok.slice(cleanUrl.length);
      if (isSafeHref(cleanUrl)) {
        nodes.push(
          <a
            key={`${keyPrefix}_u${k++}`}
            href={cleanUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-amber-300 underline decoration-amber-400/50 underline-offset-2 hover:text-amber-200"
          >
            {cleanUrl}
          </a>
        );
        if (trailing) nodes.push(<span key={`${keyPrefix}_ut${k++}`}>{trailing}</span>);
      } else {
        nodes.push(<span key={`${keyPrefix}_ur${k++}`}>{tok}</span>);
      }
    } else {
      nodes.push(<span key={`${keyPrefix}_x${k++}`}>{tok}</span>);
    }

    lastIdx = match.index + tok.length;
  }

  if (lastIdx < text.length) {
    nodes.push(<span key={`${keyPrefix}_end`}>{text.slice(lastIdx)}</span>);
  }
  return nodes;
}

function alignClass(align: TextAlign): string {
  if (align === "right") return "text-right";
  if (align === "center") return "text-center";
  return "text-left";
}

function findNextNonEmpty(lines: string[], from: number): number {
  let idx = from;
  while (idx < lines.length && !lines[idx].trim()) idx++;
  return idx;
}

function isListLine(line: string): boolean {
  return /^\s*(?:[-*•]\s+|\d+[.)]\s+)/.test(line);
}

function isHeadingLine(line: string): boolean {
  return /^\s{0,3}#{1,4}\s+/.test(line);
}

export default function RichMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // 1. Fenced code block (tolerant of unclosed fence while streaming)
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_-]*)$/);
    if (fenceMatch) {
      const lang = fenceMatch[1];
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].trim().startsWith("```")) i++;
      blocks.push(
        <div
          key={`code_${blocks.length}`}
          className="my-2 overflow-hidden rounded-xl border border-white/10 bg-black/45"
        >
          {lang && (
            <div className="border-b border-white/8 bg-white/[0.04] px-3 py-1 font-mono text-[10px] uppercase tracking-wide text-zinc-400">
              {lang}
            </div>
          )}
          <pre className="overflow-x-auto px-3 py-2.5 font-mono text-[11.5px] leading-relaxed text-amber-100/90">
            <code>{codeLines.join("\n")}</code>
          </pre>
        </div>
      );
      continue;
    }

    // 2. GFM Table (tolerant of single blank line between pipe rows emitted by some LLMs)
    if (isPipeTableRow(line)) {
      const sepIdx = lines[i + 1]?.trim() ? i + 1 : i + 2;
      const hasSingleBlankGap = sepIdx === i + 2 && i + 1 < lines.length && !lines[i + 1].trim();
      if (sepIdx < lines.length && isTableSeparator(lines[sepIdx]) && (!hasSingleBlankGap || sepIdx === i + 2)) {
        const headers = splitTableRow(line);
        const alignments = parseAlignments(lines[sepIdx]);
        const bodyRows: string[][] = [];
        let j = sepIdx + 1;

        while (j < lines.length) {
          const cur = lines[j];
          if (!cur.trim()) {
            // Skip a single blank line only if the very next line is still a pipe row
            if (j + 1 < lines.length && isPipeTableRow(lines[j + 1]) && !isTableSeparator(lines[j + 1])) {
              j++;
              continue;
            }
            break;
          }
          if (!isPipeTableRow(cur) || isTableSeparator(cur)) break;
          bodyRows.push(splitTableRow(cur));
          j++;
        }

        const colCount = Math.max(headers.length, ...bodyRows.map((r) => r.length));
        blocks.push(
          <div
            key={`tbl_${blocks.length}`}
            className="my-2 overflow-x-auto rounded-xl border border-white/10 bg-black/30"
          >
            <table className="w-full border-collapse text-[12px] leading-[1.5]">
              <thead>
                <tr className="bg-white/[0.06]">
                  {Array.from({ length: colCount }).map((_, ci) => (
                    <th
                      key={ci}
                      className={`whitespace-nowrap border-b border-white/10 px-2.5 py-2 font-semibold text-zinc-100 ${alignClass(
                        alignments[ci] || "left"
                      )}`}
                    >
                      {renderInline(headers[ci] || "", `th_${blocks.length}_${ci}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {bodyRows.map((row, ri) => (
                  <tr
                    key={ri}
                    className="even:bg-white/[0.02] [&:last-child>td]:border-b-0"
                  >
                    {Array.from({ length: colCount }).map((_, ci) => (
                      <td
                        key={ci}
                        className={`border-b border-white/[0.06] px-2.5 py-2 align-top text-zinc-200 ${alignClass(
                          alignments[ci] || "left"
                        )}`}
                      >
                        {renderInline(row[ci] || "", `td_${blocks.length}_${ri}_${ci}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        i = j;
        continue;
      }
    }

    // 3. Headings (# .. ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const body = headingMatch[2];
      if (level === 1) {
        blocks.push(
          <h2 key={`h_${blocks.length}`} className="pt-1.5 text-[15px] font-bold text-zinc-50">
            {renderInline(body, `h1_${blocks.length}`)}
          </h2>
        );
      } else if (level === 2) {
        blocks.push(
          <h3 key={`h_${blocks.length}`} className="pt-1 text-[14px] font-semibold text-zinc-50">
            {renderInline(body, `h2_${blocks.length}`)}
          </h3>
        );
      } else {
        blocks.push(
          <h4 key={`h_${blocks.length}`} className="pt-1 text-[13.5px] font-semibold text-amber-200">
            {renderInline(body, `h3_${blocks.length}`)}
          </h4>
        );
      }
      i++;
      continue;
    }

    // 4. Horizontal rule
    if (isHorizontalRule(trimmed)) {
      blocks.push(<hr key={`hr_${blocks.length}`} className="my-2 border-white/10" />);
      i++;
      continue;
    }

    // 5. Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={`bq_${blocks.length}`}
          className="my-1.5 rounded-r-xl border-l-2 border-amber-400/70 bg-amber-500/[0.06] px-3 py-2 text-[12.5px] leading-relaxed text-zinc-200"
        >
          {quoteLines.map((ql, qi) =>
            ql.trim() ? (
              <p key={qi}>{renderInline(ql, `bq_${blocks.length}_${qi}`)}</p>
            ) : (
              <div key={qi} className="h-1.5" />
            )
          )}
        </blockquote>
      );
      continue;
    }

    // 6. Lists (ordered & unordered, including indented sub-items)
    if (isListLine(line)) {
      const items: Array<{ ordered: boolean; marker: string; indent: number; text: string }> = [];
      while (i < lines.length) {
        const cur = lines[i];
        const ul = cur.match(/^(\s*)([-*•])\s+(.*)$/);
        const ol = cur.match(/^(\s*)(\d+)[.)]\s+(.*)$/);
        if (ul) {
          items.push({
            ordered: false,
            marker: "•",
            indent: Math.min(2, Math.floor(ul[1].length / 2)),
            text: ul[3],
          });
          i++;
          continue;
        }
        if (ol) {
          items.push({
            ordered: true,
            marker: `${ol[2]}.`,
            indent: Math.min(2, Math.floor(ol[1].length / 2)),
            text: ol[3],
          });
          i++;
          continue;
        }
        break;
      }

      blocks.push(
        <div key={`list_${blocks.length}`} className="space-y-1.5 py-0.5">
          {items.map((it, idx) => (
            <div
              key={idx}
              className="flex gap-2"
              style={{ paddingLeft: `${it.indent * 14 + 2}px` }}
            >
              {it.ordered ? (
                <span className="w-5 shrink-0 text-right font-mono text-[12px] font-medium leading-[1.6] text-amber-300/90">
                  {it.marker}
                </span>
              ) : (
                <span className="mt-[8.5px] h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400/80" />
              )}
              <div className="min-w-0 flex-1">
                {renderInline(it.text, `li_${blocks.length}_${idx}`)}
              </div>
            </div>
          ))}
        </div>
      );
      continue;
    }

    // 7. Paragraph (group consecutive plain lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (!curTrim) break;
      if (
        curTrim.startsWith("```") ||
        curTrim.startsWith(">") ||
        isHeadingLine(cur) ||
        isHorizontalRule(curTrim) ||
        isListLine(cur)
      ) {
        break;
      }
      // Stop before a table header
      if (
        isPipeTableRow(cur) &&
        findNextNonEmpty(lines, i + 1) <= i + 2 &&
        lines[findNextNonEmpty(lines, i + 1)] &&
        isTableSeparator(lines[findNextNonEmpty(lines, i + 1)])
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }

    if (paraLines.length > 0) {
      blocks.push(
        <p key={`p_${blocks.length}`}>
          {paraLines.map((pl, pi) => (
            <span key={pi}>
              {pi > 0 && <br />}
              {renderInline(pl, `p_${blocks.length}_${pi}`)}
            </span>
          ))}
        </p>
      );
    } else {
      // Safety valve so parser can never stall
      blocks.push(
        <p key={`pf_${blocks.length}`}>{renderInline(line, `pf_${blocks.length}`)}</p>
      );
      i++;
    }
  }

  return (
    <div className="space-y-2 text-[13.5px] leading-[1.6] text-zinc-200">
      {blocks}
    </div>
  );
}
