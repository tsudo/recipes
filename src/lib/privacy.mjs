// Turns the text of privacy-text.js into the parts of the page: the day, the first sentence and the rest.
// It knows only what that text uses: headings, paragraphs, **bold**, [links](https://…) and "- **Name.** words".
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Typeset quotes. An opening one stands at the start or after a space or bracket. */
const quotes = (s) => s.replace(/(^|[\s([])"/g, '$1“').replace(/"/g, '”').replace(/'/g, '’');

/** `source` is the site's short name; the form notes which site somebody came from. */
export function privacyPage(text, source) {
  const inline = (s) => escape(quotes(s)).replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g,
    (_, words, href) => `<a href="${href}${href.startsWith('https://tally.so/') ? `?source=${source}` : ''}">${words}</a>`);
  const [title, day, lead, ...rest] = text.trim().split(/\n{2,}/);
  const html = rest.map((block) => {
    if (block.startsWith('## ')) return `<h2>${inline(block.slice(3))}</h2>`;
    if (!block.startsWith('- ')) return `<p>${inline(block)}</p>`;
    const facts = block.split('\n').map((line) => line.match(/^- \*\*(.+?)\.\*\* (.+)$/).slice(1).map(inline));
    return `<dl class="facts">${facts.map(([name, words]) => `<div><dt>${name}</dt><dd>${words}</dd></div>`).join('')}</dl>`;
  }).join('\n');
  const first = lead.replace(/^\*\*|\*\*$/g, '');
  // `summary` is the first sentence as plain text, for link previews.
  return { title: title.replace(/^# /, ''), day, lead: inline(first), summary: quotes(first), html };
}

/** True once the day stands in the text. The tests ask, so the page can't go live without it. */
export const hasDay = (text) => /^In effect from (January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, 20\d\d$/m.test(text);
