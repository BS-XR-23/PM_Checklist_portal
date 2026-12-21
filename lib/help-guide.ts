// Reads docs/USER_GUIDE.md: its headings, one section of it, and its HTML.
// Pure (the text is passed in), so the tests can check the real guide.
import { Marked } from "marked";

export type GuideHeading = { level: 2 | 3; title: string; slug: string; /** 21 for "21. My Work". */ number: number | null };
type GuideSection = GuideHeading & { start: number; end: number };

/** The anchor GitHub gives a heading, so links work there and in the portal. */
export const headingSlug = (title: string) =>
  title
    .trim()
    .toLowerCase()
    .replace(new RegExp("[^\\p{L}\\p{N}_\\- ]", "gu"), "")
    .replace(/ /g, "-");

/** The guide without its opening and its table of contents: the portal shows its own. */
function guideBody(markdown: string): string {
  const first = markdown.search(/^## 1\. /m);
  return first === -1 ? markdown : markdown.slice(first);
}

function sections(body: string): GuideSection[] {
  const found: GuideSection[] = [];
  const heading = /^(##|###) (.+)$/gm;
  for (let m = heading.exec(body); m; m = heading.exec(body)) {
    const number = /^(\d+)\. /.exec(m[2]);
    found.push({ level: m[1].length as 2 | 3, title: m[2].trim(), slug: headingSlug(m[2]), number: number ? Number(number[1]) : null, start: m.index, end: body.length });
  }
  // A section runs to the next heading of its own level or above.
  found.forEach((s, i) => {
    const next = found.slice(i + 1).find((x) => x.level <= s.level);
    if (next) s.end = next.start;
  });
  return found;
}

export const guideHeadings = (markdown: string): GuideHeading[] => sections(guideBody(markdown)).map(({ level, title, slug, number }) => ({ level, title, slug, number }));

/** Guide markdown to HTML. "§21" becomes a link named after section 21: "My Work". */
function toHtml(markdown: string, headings: GuideHeading[]): string {
  const byNumber = new Map(headings.map((h) => [h.number, h]));
  const marked = new Marked({
    extensions: [
      {
        name: "sectionRef",
        level: "inline",
        start: (src: string) => src.indexOf("§"),
        tokenizer(src: string) {
          const m = /^§(\d+)/.exec(src);
          const to = m && byNumber.get(Number(m[1]));
          return m && to ? { type: "sectionRef", raw: m[0], slug: to.slug, label: to.title.replace(/^\d+\. /, "") } : undefined;
        },
        renderer: (t) => `<a href="/help#${t.slug}">${escapeHtml(t.label)}</a>`,
      },
    ],
    renderer: {
      heading({ tokens, depth, text }) {
        return `<h${depth} id="${headingSlug(text)}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
      // The guide has no HTML of its own: show any as text.
      html: ({ text }) => escapeHtml(text),
    },
  });
  const html = marked.parse(markdown, { async: false });
  // Wide tables scroll by themselves instead of widening the panel or the phone page.
  return html.replace(/<table>/g, '<div class="guide-table"><table>').replace(/<\/table>/g, "</table></div>");
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The whole guide, for /help. */
export function renderGuide(markdown: string): string {
  const body = guideBody(markdown);
  return toHtml(body, sections(body));
}

/** One section without its own heading, plus the section it's part of. Null when there's no such heading. */
export function renderTopic(markdown: string, slug: string) {
  const body = guideBody(markdown);
  const all = sections(body);
  const i = all.findIndex((s) => s.slug === slug);
  if (i === -1) return null;
  const s = all[i];
  const parent = s.level === 3 ? all.slice(0, i).reverse().find((x) => x.level === 2) : undefined;
  const text = body.slice(s.start, s.end).replace(/^.*\n/, "");
  return { topic: s.slug, title: s.title, html: toHtml(text, all), parent: parent ? { topic: parent.slug, title: parent.title } : null };
}
