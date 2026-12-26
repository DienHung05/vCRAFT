import type { ReactNode } from 'react';
import type { GuideBlock } from '@/lib/help/guides';

/** `**bold**` and `[label](/path)` inside a line of a guide. The files are ours, so links are used as written. */
function inline(text: string): ReactNode[] {
  return text.split(/(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*)/).map((part, index) => {
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link)
      return (
        <a
          // biome-ignore lint/suspicious/noArrayIndexKey: static text, never reordered.
          key={index}
          href={link[2]}
          className="text-clay underline decoration-clay/40 underline-offset-4 hover:decoration-clay"
        >
          {link[1]}
        </a>
      );
    if (part.startsWith('**'))
      return (
        // biome-ignore lint/suspicious/noArrayIndexKey: static text, never reordered.
        <strong key={index} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    return part;
  });
}

/** The body of a guide; its `##` becomes an `h3`, since the page gives each guide an `h2`. */
export function GuideText({ blocks }: { blocks: readonly GuideBlock[] }) {
  return blocks.map((block, index) => {
    const key = `${index}-${block.type}`;
    if (block.type === 'heading')
      return (
        <h3 key={key} className="mt-4 font-sans text-body font-semibold text-ink">
          {block.text}
        </h3>
      );
    if (block.type === 'paragraph') return <p key={key}>{inline(block.text)}</p>;
    const List = block.ordered ? 'ol' : 'ul';
    return (
      <List
        key={key}
        className={`flex flex-col gap-1.5 pl-5 marker:text-ash ${block.ordered ? 'list-decimal' : 'list-disc'}`}
      >
        {block.items.map((item) => (
          <li key={item} className="pl-1">
            {inline(item)}
          </li>
        ))}
      </List>
    );
  });
}
