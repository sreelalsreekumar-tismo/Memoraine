import { useContext } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { PagesContext } from '../pagesContext';

/** Inline link to another page. Stores the page id (plus a title snapshot for export / deleted pages). */
export const PageLink = Node.create({
  name: 'pageLink', group: 'inline', inline: true, atom: true, selectable: true,
  addAttributes() {
    return {
      id: { default: null, parseHTML: el => Number(el.getAttribute('data-page-link')), renderHTML: a => ({ 'data-page-link': a.id }) },
      title: { default: '', parseHTML: el => el.getAttribute('data-title') || el.textContent || '', renderHTML: a => ({ 'data-title': a.title }) },
    };
  },
  parseHTML() { return [{ tag: 'span[data-page-link]' }]; },
  renderHTML({ node, HTMLAttributes }) { return ['span', mergeAttributes({ class: 'plink' }, HTMLAttributes), node.attrs.title || 'Page']; },
  renderText({ node }) { return node.attrs.title || ''; },
  addNodeView() { return ReactNodeViewRenderer(PageLinkView, { as: 'span' }); },
});

function PageLinkView({ node, selected }: NodeViewProps) {
  const { pages, open } = useContext(PagesContext);
  const page = pages.find(p => p.id === node.attrs.id);
  const gone = !page || !!page.trashed;
  const label = page ? (page.title || 'Untitled') : node.attrs.title || 'Deleted page';
  return (
    <NodeViewWrapper as="span" className={'plink' + (gone ? ' gone' : '') + (selected ? ' sel' : '')} contentEditable={false}
      title={gone ? 'This page was deleted' : 'Open page'} onClick={(e: React.MouseEvent) => { e.preventDefault(); if (!gone) open(page!.id); }}>
      <span className="pl-ic">{page?.icon || '↗'}</span>{label}
    </NodeViewWrapper>
  );
}
