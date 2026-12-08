/**
 * Finds links in an assistant answer: a markdown link ("[LinkedIn](https://…)"), a bare web
 * address or an email address. Only http(s) and mailto targets are recognised.
 */
const LINK =
  /\[[^\]]+\]\((?:https?:\/\/|mailto:)[^)\s]+\)|https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"*]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

export type Link = { href: string; label: string; email: boolean };

function readLink(raw: string): Link {
  const markdown = /^\[([^\]]+)\]\((.+)\)$/.exec(raw);
  const target = markdown?.[2] ?? raw;
  const email = !/^https?:/.test(target);
  const href = email ? `mailto:${target.replace(/^mailto:/, "")}` : target;
  const label =
    markdown?.[1] ??
    (email ? href.slice(7) : target.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""));
  return { href, label, email };
}

/** Splits `text` into plain runs and links, in order. */
export function splitLinks(text: string): (string | Link)[] {
  const parts: (string | Link)[] = [];
  let last = 0;
  for (const match of text.matchAll(LINK)) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push(readLink(match[0]));
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** How a link is read aloud: its label, or the address said as words ("gmail dot com"). */
export function speakLinks(text: string): string {
  return text.replace(LINK, (raw) => {
    const { href, label, email } = readLink(raw);
    if (raw.startsWith("[")) return label;
    const address = email
      ? href.slice(7).replace("@", " at ")
      : href.replace(/^https?:\/\/(www\.)?/, "").split(/[/?#]/)[0];
    return address.replace(/\./g, " dot ");
  });
}
