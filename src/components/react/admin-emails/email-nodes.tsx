/** The two blocks an email has that a note doesn't: a button, and something from Discover. */
import { mergeAttributes, Node } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { useEffect, useRef } from 'react';
import { emailLink } from '@/utils/email-blocks';

/** Typing in a block's own boxes must not reach the editor, which would type over the block. */
const ownKeys = { stopEvent: ({ event }: { event: Event }) => event.target instanceof HTMLInputElement || event.target instanceof HTMLButtonElement };

function ButtonView({ node, updateAttributes, selected, deleteNode, editor, getPos }: NodeViewProps) {
  const { label, href } = node.attrs as { label: string; href: string };
  const words = useRef<HTMLInputElement>(null);
  const fresh = useRef(!label && !href);
  useEffect(() => {
    if (fresh.current) setTimeout(() => words.current?.focus(), 0);
  }, []);
  const missing = Boolean(href) && !emailLink(href);

  return (
    <NodeViewWrapper className="email-sheet__button" data-open={selected || !label || !emailLink(href) ? 'true' : undefined}>
      <button type="button" className="email-sheet__cta proto-ink-on-accent" contentEditable={false} onClick={() => editor.commands.setNodeSelection(getPos() as number)}>
        {label || 'Button'}
      </button>
      <div className="email-sheet__fields" contentEditable={false}>
        <input ref={words} aria-label="Words on the button" placeholder="Words, like Open note" value={label} maxLength={60} onChange={(e) => updateAttributes({ label: e.target.value })} />
        <input aria-label="Where the button goes" placeholder="Link, like app.harvous.com" value={href} aria-invalid={missing} onChange={(e) => updateAttributes({ href: e.target.value })} />
        <button type="button" onClick={deleteNode}>Remove</button>
      </div>
    </NodeViewWrapper>
  );
}

export const EmailButton = Node.create({
  name: 'emailButton',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({ label: { default: '' }, href: { default: '' } }),
  parseHTML: () => [{ tag: 'div[data-email-button]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-email-button': '' })],
  addNodeView: () => ReactNodeViewRenderer(ButtonView, ownKeys),
});

function DiscoverView({ node, selected, deleteNode }: NodeViewProps) {
  const { title, line } = node.attrs as { title: string; line: string };
  return (
    <NodeViewWrapper className="email-sheet__gray email-sheet__discover" data-open={selected ? 'true' : undefined}>
      <p>{title}</p>
      {line ? <p className="email-sheet__soft">{line}</p> : null}
      <p><span className="email-sheet__link">Open in Discover</span></p>
      <button type="button" className="email-sheet__remove" onClick={deleteNode}>Remove</button>
    </NodeViewWrapper>
  );
}

export const EmailDiscover = Node.create({
  name: 'emailDiscover',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({ slug: { default: '' }, title: { default: '' }, line: { default: '' } }),
  parseHTML: () => [{ tag: 'div[data-email-discover]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-email-discover': '' })],
  addNodeView: () => ReactNodeViewRenderer(DiscoverView, ownKeys),
});
