import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { Extension } from '@tiptap/core';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { findUrls, urlAt } from '../links';
import LinkDialog from './LinkDialog';
import FindBar, { FindExtension } from './FindInPage';
import { Cover, TagBar } from './PageExtras';
import { Callout, CALLOUTS, DateMention, EmojiShortcodes } from './editorExtras';
import { parseQuickTask } from '../nlp';
import { DragHandle } from '@tiptap/extension-drag-handle-react';
import { moveBlock } from '../moveBlock';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import Highlight from '@tiptap/extension-highlight';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import { Focus } from '@tiptap/extensions';
import { listsToMarkdown } from '../markdown';
import { db, emitData, restorePage, Page, Section, movePageToSection, Ev, Task, graphemes, trashPage, onPageChanged, onData, toggleTask, eventColor, eventTime, openDailyNote, dayLabel, iso, addDays, occurs, ANY_PAGE } from '../api';
import { mergeBlocks } from '../mergeBlocks';
import Confirm from './Confirm';
import { Select } from './Pickers';
import { imageToDataUrl } from '../images';
import type { View } from '../App';
import { Icon } from './Icons';
import { DayDate } from './DayDate';
import { PageLink } from './PageLink';
import { Toggle } from './Toggle';
import { meetingBody } from '../templates';
import ActionItemsDialog, { ActionItem } from './ActionItems';
import { DatabaseNode, newDb, parseDb, dbToMarkdown } from './Database';

/** Web addresses that are just typed text get the link look and open with Ctrl+click, like real links. */
const PlainUrls = Extension.create({
  name: 'plainUrls',
  addProseMirrorPlugins() {
    return [new Plugin({ props: { decorations: ({ doc }) => {
      const out: Decoration[] = [];
      doc.descendants((node, pos) => {
        if (!node.isText || node.marks.some(m => m.type.name === 'link' || m.type.name === 'code')) return;
        for (const u of findUrls(node.text || '')) out.push(Decoration.inline(pos + u.from, pos + u.to, { class: 'plain-url', title: 'Ctrl+click to open' }));
      });
      return DecorationSet.create(doc, out);
    } } })];
  },
});
/** Put the drag handle level with the middle of the block's first line of text (list items and to-dos have space above their text, headings are taller). */
function alignHandle(el: any) {
  const h = document.querySelector<HTMLElement>('.block-handle'); if (!h) return;
  const blk: HTMLElement | null = el?.matches?.('p,h1,h2,h3,h4,h5,h6') ? el : el?.querySelector?.('p,h1,h2,h3,h4,h5,h6') ?? null;
  if (!el || !blk) { h.style.marginTop = ''; return; }
  const r = blk.getBoundingClientRect(), lh = parseFloat(getComputedStyle(blk).lineHeight) || r.height;
  h.style.marginTop = `${r.top + lh / 2 - el.getBoundingClientRect().top - h.offsetHeight / 2}px`;
}
/** Open a web address in the browser (the main process only lets http(s) through). */
const openUrl = (u: string) => { window.open(/^www\./i.test(u) ? 'https://' + u : u, '_blank'); };

type Cmd = { label: string; desc: string; glyph: string; icon?: string; /* a drawn icon instead of the glyph */ run: (e: any) => void };
const CMDS: Cmd[] = [
  { label: 'Heading 1', desc: 'Big section title', glyph: 'H1', run: e => e.chain().focus().toggleHeading({ level: 1 }).run() },
  { label: 'Heading 2', desc: 'Medium section title', glyph: 'H2', run: e => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { label: 'Heading 3', desc: 'Small section title', glyph: 'H3', run: e => e.chain().focus().toggleHeading({ level: 3 }).run() },
  { label: 'To-do list', desc: 'Track tasks with checkboxes', glyph: '☑', icon: 'tasks', run: e => e.chain().focus().toggleTaskList().run() },
  { label: 'Bulleted list', desc: 'Simple bulleted list', glyph: '•', icon: 'list', run: e => e.chain().focus().toggleBulletList().run() },
  { label: 'Numbered list', desc: 'List with numbering', glyph: '1.', run: e => e.chain().focus().toggleOrderedList().run() },
  { label: 'Quote', desc: 'Capture a quote', glyph: '❝', icon: 'quote', run: e => e.chain().focus().toggleBlockquote().run() },
  { label: 'Code block', desc: 'Code with monospace font', glyph: '</>', run: e => e.chain().focus().toggleCodeBlock().run() },
  { label: 'Image', desc: 'Upload a picture (or just paste one)', glyph: '▣', icon: 'image', run: () => document.getElementById('img-pick')?.click() },
  { label: 'Meeting note', desc: 'Insert attendees, agenda, notes and action items here', glyph: '✎', icon: 'edit', run: e => e.chain().focus().insertContent(meetingBody()).run() },
  { label: 'Make a task', desc: 'Turn this line into a task (Ctrl+Shift+T). Words like tomorrow 5pm !high set the date.', glyph: '✅', icon: 'tasks', run: () => window.dispatchEvent(new Event('memoraine:maketask')) },
  { label: 'Link', desc: 'Web link with the words you want to show (Ctrl+L)', glyph: '🔗', icon: 'link', run: () => window.dispatchEvent(new Event('memoraine:addlink')) },
  ...Object.entries({ info: ['Callout', 'A tinted box for a tip or note'], warning: ['Warning callout', 'A box that stands out, for cautions'], success: ['Success callout', 'A green box for good news or done'], danger: ['Danger callout', 'A red box for things not to do'] })
    .map(([kind, [label, desc]]): Cmd => ({ label, desc, glyph: CALLOUTS[kind], run: e => e.chain().focus().toggleCallout(kind).run() })),
  { label: "Today's date", desc: 'A date you can click to open in the Calendar (or type @today)', glyph: '📅', icon: 'calendar', run: e => e.chain().focus().insertDate(iso(new Date())).run() },
  { label: "Tomorrow's date", desc: 'A clickable date for tomorrow (or type @tomorrow)', glyph: '📆', icon: 'calendar', run: e => e.chain().focus().insertDate(iso(addDays(new Date(), 1))).run() },
  { label: 'Link to page', desc: 'Connect to another page (or type [[)', glyph: '↗', run: e => e.chain().focus().insertContent('[[').run() },
  { label: 'Toggle list', desc: 'Collapsible heading with hidden content', glyph: '▸', run: e => e.chain().focus().toggleToggle().run() },
  ...[1, 2, 3].map((n): Cmd => ({ label: `Toggle heading ${n}`, desc: 'Collapsible heading, fold sections away', glyph: 'H' + n + '▸', run: e => e.chain().focus().setNode('heading', { level: n }).wrapIn('toggle', { open: true }).run() })),
  { label: 'Divider', desc: 'Visually separate sections', glyph: '—', run: e => e.chain().focus().setHorizontalRule().run() },
  { label: 'Database', desc: 'Table with typed columns (text, select, date…)', glyph: '▤', icon: 'table', run: e => e.chain().focus().insertContent({ type: 'database', attrs: { data: JSON.stringify(newDb()) } }).run() },
  { label: 'Simple table', desc: 'Plain 3×3 table with header row', glyph: '▦', run: e => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
];
const EMOJIS = graphemes('😀😃😄😁😊🙂😉😍🤩🤔😎🥳😴🤯🧠💡📝📄📚📖📌📎📅🗓️⏰⏳✅☑️⭐🌟🔥🚀🎯🏆💼🗂️📁📊📈📉💻🖥️⌨️📱🔧🛠️⚙️🔒🔑📧📞🧾💰🏠🏢🌍🌱🌳☀️🌙☕🍎🍕🎵🎨🎬🧩❤️💙💚💛🟢🔵🟣🟠🔴⚠️❓❗🔖🏷️✏️🖊️📋🗒️👥🤝🙌👍');
/** Open (unticked, not yet turned into a task) checklist items under an "Action items" heading. */
function findActionItems(ed: any): ActionItem[] {
  const out: ActionItem[] = []; let heading = '';
  ed.state.doc.descendants((node: any, pos: number) => {
    if (node.type.name === 'heading') heading = node.textContent;
    else if (node.type.name === 'taskItem' && /actions*items?/i.test(heading) && !node.attrs.taskId && !node.attrs.checked && node.textContent.trim()) out.push({ pos, text: node.textContent.trim() });
  });
  return out;
}
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Other words people type in the / menu for the same thing ("/todo", "/checkbox", "/h1", "/hr"…). */
const SYNONYMS: Record<string, string> = { 'Heading 1': 'h1 title', 'Heading 2': 'h2 subtitle', 'Heading 3': 'h3', 'To-do list': 'todo checkbox check checklist task', 'Bulleted list': 'bullets ul unordered', 'Numbered list': 'ol ordered', Quote: 'blockquote', 'Code block': 'pre snippet', Image: 'picture photo', Divider: 'hr line rule separator', 'Simple table': 'grid', Callout: 'note tip box', 'Toggle list': 'collapse accordion', 'Make a task': 'todo' };
const cmdText = (c: { label: string }) => norm(c.label + ' ' + (SYNONYMS[c.label] ?? ''));

export default function PageView({ id, pages, sections, reload, setView, newPage, notify }: { notify: (text: string, undo?: () => void) => void; id: number; pages: Page[]; sections: Section[]; reload: () => void; setView: (v: View) => void; newPage: (p: number | null) => void }) {
  const [page, setPage] = useState<Page | null>(null);
  const [title, setTitle] = useState('');
  const [icon, setIcon] = useState('');
  const [menu, setMenu] = useState<{ kind: 'slash' | 'link'; q: string; raw: string; sel: number; x: number; top: number; bottom: number } | null>(null);
  const [backlinks, setBacklinks] = useState<Page[]>([]);
  const [showActions, setShowActions] = useState(false);
  const [picker, setPicker] = useState(false);
  const titleEl = useRef<HTMLInputElement>(null);
  useEffect(() => { if (page && !page.title && !page.content && !page.day) setTimeout(() => titleEl.current?.focus(), 50); }, [page?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- a brand-new page: start typing the title
  useEffect(() => { if (!picker) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setPicker(false); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [picker]);
  const [strip, setStrip] = useState<{ ev: Ev[]; tasks: Task[] }>({ ev: [], tasks: [] }); // a daily note shows that day's schedule
  const [confirmDel, setConfirmDel] = useState(false);
  const [finding, setFinding] = useState(false);
  const [cover, setCoverState] = useState(''), [tags, setTagsState] = useState('');
  const setCover = async (c: string) => { setCoverState(c); await db.run('UPDATE pages SET cover=? WHERE id=?', [c, id]); };
  const setTags = async (t: string) => { setTagsState(t); await db.run('UPDATE pages SET tags=? WHERE id=?', [t, id]); reload(); };
  const saveAsTemplate = async () => {
    const names = (await db.all('SELECT name FROM templates')).map((r: any) => r.name as string); let name = titleRef.current.trim() || 'Untitled', n = 2; const base = name;
    while (names.includes(name)) name = `${base} (${n++})`;
    if (dirty.current) await save();
    await db.run('INSERT INTO templates(name,icon,content) VALUES(?,?,?)', [name, iconRef.current, (editor?.getHTML() ?? '').replace(/ data-task-id="[^"]*"/g, '')]);
    db.toast({ title: 'Saved as a template', sub: `“${name}” is in New page from template`, icon: '📋' });
  };
  const linked = useRef(new Map<string, boolean>()); // to-do items that are tasks: task id -> ticked, as last seen in the page
  const [linkDlg, setLinkDlg] = useState<{ text: string; href: string; editing: boolean; from: number; to: number } | null>(null);
  const day = page?.kind === 'daily' ? page.day ?? null : null; // set when this page is a daily note
  const [, tick] = useState(0); // re-render when the cursor moves, so the table toolbar can appear
  const timer = useRef<any>(null), dirty = useRef(false); // dirty: typed but not saved yet (timer stays set after it fires, so it cannot tell)
  const known = useRef(''); // the content stored in the database as this editor last saw it, to notice changes made elsewhere (quick capture, Claude Code)
  const titleRef = useRef(''); const iconRef = useRef('');
  const menuRef = useRef<{ items: Cmd[]; sel: number } | null>(null);
  const pickRef = useRef<(c: Cmd) => void>(() => {});
  const editorRef = useRef<any>(null);
  const setViewRef = useRef(setView); setViewRef.current = setView;
  const addImages = async (files: File[]) => {
    for (const f of files) {
      try {
        const src = await imageToDataUrl(f);
        if (!src) { db.toast({ title: 'Image is too large', sub: 'Please use a picture under 6 MB', icon: '🖼️' }); continue; }
        editorRef.current?.chain().focus().setImage({ src }).run();
      } catch { db.toast({ title: 'Could not add image', sub: f.name || 'Unsupported file', icon: '🖼️' }); }
    }
  };
  const imagesIn = (list?: FileList | null) => Array.from(list ?? []).filter(f => f.type.startsWith('image/'));

  const editor = useEditor({
    extensions: [StarterKit.configure({ dropcursor: { color: 'var(--accent)', width: 3 }, link: { openOnClick: false, autolink: true, linkOnPaste: true, HTMLAttributes: { rel: 'noopener noreferrer', title: 'Ctrl+click to open' } } }), PlainUrls, FindExtension, Callout, DateMention, EmojiShortcodes, Focus.configure({ className: 'has-focus', mode: 'shallowest' }), TaskList, TaskItem.extend({ addAttributes() { return { ...this.parent?.(), taskId: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute('data-task-id'), renderHTML: (a: any) => (a.taskId ? { 'data-task-id': a.taskId } : {}) } }; } }).configure({ nested: true }), Highlight,
      Table.configure({ resizable: true }), TableRow, TableCell, TableHeader, DatabaseNode, PageLink, Toggle, Image.configure({ allowBase64: true }),
      Placeholder.configure({ placeholder: "Write something, or type '/' for commands…" })],
    content: '',
    editorProps: {
      attributes: { spellcheck: 'false' }, // no red squiggles under names, code and mixed-language notes
      handlePaste: (_v, e) => { const f = imagesIn(e.clipboardData?.files); if (!f.length) return false; e.preventDefault(); addImages(f); return true; },
      handleDrop: (_v, e) => { const f = imagesIn((e as DragEvent).dataTransfer?.files); if (!f.length) return false; e.preventDefault(); addImages(f); return true; },
      handleClick: (view, pos, e) => {
        const dm = (e.target as HTMLElement).closest?.('[data-date]') as HTMLElement | null; // a date in the text opens that day in the Calendar
        if (dm?.getAttribute('data-date')) { e.preventDefault(); setViewRef.current({ kind: 'calendar', day: dm.getAttribute('data-date')! }); return true; } // Ctrl+click (Cmd+click on a Mac) opens a link, or a web address typed as plain text
        if (!(e.ctrlKey || e.metaKey)) return false;
        const a = (e.target as HTMLElement).closest?.('a[href]') as HTMLAnchorElement | null;
        let url = a?.getAttribute('href') || null;
        if (!url) { const $p = view.state.doc.resolve(pos); url = urlAt($p.parent.textBetween(0, $p.parent.content.size, undefined, '\u0001'), $p.parentOffset); }
        if (!url) return false;
        e.preventDefault(); openUrl(url); return true;
      },
      handleKeyDown: (_v, e) => {
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { // Notion's Ctrl+Shift+Up/Down: move the block you are in
          e.preventDefault(); if (editorRef.current) moveBlock(editorRef.current, e.key === 'ArrowUp' ? -1 : 1); return true;
        }
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 't') { e.preventDefault(); window.dispatchEvent(new Event('memoraine:maketask')); return true; }
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'l') { e.preventDefault(); window.dispatchEvent(new Event('memoraine:addlink')); return true; }
        const m = menuRef.current; if (!m || !m.items.length) return false;
        if (e.key === 'ArrowDown') { setMenu(s => s && { ...s, sel: (s.sel + 1) % m.items.length }); return true; }
        if (e.key === 'ArrowUp') { setMenu(s => s && { ...s, sel: (s.sel - 1 + m.items.length) % m.items.length }); return true; }
        if (e.key === 'Enter') { pickRef.current(m.items[m.sel]); return true; }
        if (e.key === 'Escape') { setMenu(null); return true; }
        return false;
      },
    },
    onSelectionUpdate: () => tick(t => t + 1),
    onUpdate: ({ editor }) => {
      tick(t => t + 1); // keeps the action-items button in step with the text
      const { $from } = editor.state.selection;
      const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼');
      const sl = /(?:^|\s)\/(\w*)$/.exec(before), ln = /\[\[([^\[\]]*)$/.exec(before); // '/' commands, or '[[' page links
      const hit = ln ? { kind: 'link' as const, raw: ln[1] } : sl ? { kind: 'slash' as const, raw: sl[1] } : null;
      const c = hit ? editor.view.coordsAtPos(editor.state.selection.from) : null; // caret position on screen
      setMenu(hit && c ? { kind: hit.kind, raw: hit.raw, q: norm(hit.raw), sel: 0, x: c.left, top: c.top, bottom: c.bottom } : null);
      schedule();
    },
  });

  editorRef.current = editor;
  useEffect(() => {
    if (!day) return;
    const d = new Date(day + 'T00:00:00');
    Promise.all([db.all('SELECT * FROM events'), db.all('SELECT * FROM tasks WHERE substr(due,1,10)=? ORDER BY status=\'done\', due', [day])]).then(([evs, ts]) =>
      setStrip({ ev: (evs as Ev[]).filter(e => occurs(e, d)).sort((a, b) => (a.all_day ? '' : a.start.slice(11)).localeCompare(b.all_day ? '' : b.start.slice(11))), tasks: ts as Task[] }));
  }, [day]);
  useEffect(() => { // pages that link here (debounced: `pages` changes on every autosave and the query scans page content)
    const t = setTimeout(() => db.all("SELECT id,title,icon FROM pages WHERE trashed=0 AND COALESCE(kind,'')='' AND id!=? AND content LIKE ?", [id, `%data-page-link="${id}"%`]).then(r => setBacklinks(r as Page[])), 800);
    return () => clearTimeout(t);
  }, [id, pages]);
  useEffect(() => { // this page was changed outside the editor (quick capture): reload so autosave cannot overwrite it
    if (!editor) return;
    return onPageChanged(changed => {
      if (changed !== id && changed !== ANY_PAGE) return;
      absorb(); // merges text added elsewhere with what is being typed, instead of dropping the unsaved typing
    });
  }, [id, editor]);
  /** If the stored page changed behind the editor's back, take that change in. Without unsaved typing it simply replaces the editor's copy. With unsaved typing, which always wins, a change in another part of the page is merged in; when both changed the same part, the other version is kept as a separate page. */
  async function absorb() {
    if (!editor) return;
    const r = await db.all('SELECT content,parent_id,section_id,kind,day FROM pages WHERE id=?', [id]);
    const now: string = r[0]?.content ?? '';
    if (!r[0] || now === known.current) return;
    const base = known.current, added = now.startsWith(base) ? now.slice(base.length) : null;
    const pending = dirty.current;
    known.current = now;
    if (added !== null && pending) editor.commands.insertContentAt(editor.state.doc.content.size, added);
    else if (pending) { // changed in another way while you are typing: never throw the typing away, and never drop the other change either
      if (mergeBlocks(editor, base, now)) return;
      const name = `${titleRef.current || r[0].day || 'Untitled'} (other version)`;
      await db.run('INSERT INTO pages(parent_id,section_id,title,icon,content,text) VALUES(?,?,?,?,?,?)', [r[0].parent_id, r[0].section_id, name, iconRef.current, now, now.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()]);
      notify(`This page was also changed somewhere else. That version is kept as “${name}”.`);
    }
    else { clearTimeout(timer.current); timer.current = null; editor.commands.setContent(now, { emitUpdate: false }); }
  }
  useEffect(() => { window.addEventListener('focus', absorb); return () => window.removeEventListener('focus', absorb); }); // runs again each render so it uses the current editor
  useEffect(() => {
    db.all('SELECT * FROM pages WHERE id=?', [id]).then(r => {
      const p = r[0] as Page | undefined; if (!p) return;
      setPage(p); setCoverState(p.cover || ''); setTagsState(p.tags || ''); setTitle(p.title); setIcon(p.icon); titleRef.current = p.title; iconRef.current = p.icon; known.current = p.content || '';
      editor?.commands.setContent(p.content || '', { emitUpdate: false });
    });
    return () => { clearTimeout(timer.current); };
  }, [id, editor]);

  function setIconNow(v: string) { setIcon(v); iconRef.current = v; schedule(); }
  function schedule() { dirty.current = true; clearTimeout(timer.current); timer.current = setTimeout(save, 500); }
  async function save() {
    if (!editor) return;
    try {
      await absorb(); // never write over a change made elsewhere
      dirty.current = false;
      const html = editor.getHTML();
      syncToTasks(editor);
      await db.run('UPDATE pages SET title=?, icon=?, content=?, text=?, updated_at=CURRENT_TIMESTAMP WHERE id=?',
        [titleRef.current, iconRef.current, html, editor.getText(), id]);
      known.current = html;
    } catch (e) { // the data folder is not reachable at the moment: keep the typing and try again
      console.error('saving the page failed', e);
      if (!editor.isDestroyed) { dirty.current = true; clearTimeout(timer.current); timer.current = setTimeout(save, 3000); }
      return;
    }
    reload();
  }
  useEffect(() => () => { if (dirty.current) { clearTimeout(timer.current); save(); } }, [editor]); // flush on leave

  useEffect(() => { // open the link dialog (Ctrl+L, the Link command or the bubble button); fill it from the selection or the link under the cursor
    if (!editor) return;
    const open = () => {
      const { state } = editor; let { from, to } = state.selection; const link = editor.isActive('link');
      if (link) { editor.commands.extendMarkRange('link'); ({ from, to } = editor.state.selection); }
      const href = link ? (editor.getAttributes('link').href as string) : '';
      const text = from === to ? '' : editor.state.doc.textBetween(from, to, ' ');
      setLinkDlg({ text, href: href || (/^(https?:\/\/|www\.)\S+$/i.test(text) ? text : ''), editing: link, from, to });
    };
    window.addEventListener('memoraine:addlink', open); return () => window.removeEventListener('memoraine:addlink', open);
  }, [editor]);
  /** To-do items that are tasks follow the task: ticked in Tasks (or by Claude) means ticked here. */
  const syncFromTasks = async () => {
    const ed = editorRef.current; if (!ed) return;
    const items: { pos: number; node: any }[] = []; ed.state.doc.descendants((n: any, pos: number) => { if (n.type.name === 'taskItem' && n.attrs.taskId) items.push({ pos, node: n }); });
    linked.current = new Map(items.map(i => [String(i.node.attrs.taskId), !!i.node.attrs.checked]));
    if (!items.length) return;
    const rows = await db.all(`SELECT id,status FROM tasks WHERE id IN (${items.map(i => Number(i.node.attrs.taskId) || 0).join(',')})`);
    const status = new Map(rows.map((r: any) => [String(r.id), r.status === 'done']));
    const tr = ed.state.tr; let changed = false;
    for (const it of items) {
      const done = status.get(String(it.node.attrs.taskId)); if (done === undefined || done === !!it.node.attrs.checked) continue;
      tr.setNodeMarkup(it.pos, undefined, { ...it.node.attrs, checked: done }); linked.current.set(String(it.node.attrs.taskId), done); changed = true;
    }
    if (changed) { tr.setMeta('addToHistory', false); ed.view.dispatch(tr); }
  };
  /** Ticking a to-do that is a task ticks the task. */
  const syncToTasks = async (ed: any) => {
    const seen: [string, boolean][] = []; ed.state.doc.descendants((n: any) => { if (n.type.name === 'taskItem' && n.attrs.taskId) seen.push([String(n.attrs.taskId), !!n.attrs.checked]); });
    for (const [tid, checked] of seen) {
      if (linked.current.get(tid) === checked) continue; linked.current.set(tid, checked);
      const t = (await db.all('SELECT * FROM tasks WHERE id=?', [Number(tid)]))[0] as Task | undefined;
      if (t && (t.status === 'done') !== checked) await toggleTask(t);
    }
  };
  useEffect(() => { if (!editor) return; syncFromTasks(); return onData(syncFromTasks); }, [editor, id, page]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Turn the line you are on (or each selected line) into a task, understanding words like "tomorrow 5pm !high". The line becomes a to-do linked to it. */
  const makeTask = async () => {
    const ed = editorRef.current; if (!ed) return;
    const { from, to } = ed.state.selection, blocks: { pos: number; node: any }[] = [];
    ed.state.doc.nodesBetween(from, to, (n: any, pos: number) => { if (n.isTextblock && n.type.name !== 'codeBlock' && n.textContent.trim() && !(ed.state.doc.resolve(pos).parent.type.name === 'taskItem' && ed.state.doc.resolve(pos).parent.attrs.taskId)) blocks.push({ pos, node: n }); return true; });
    if (!blocks.length) { db.toast({ title: 'Nothing to turn into a task', sub: 'Put the cursor on a line with some text (lines that are already tasks are skipped)', icon: '☑️' }); return; }
    const made: { text: string; id: number }[] = [];
    for (const b of blocks.slice(0, 20)) {
      const text = b.node.textContent.trim(), q = parseQuickTask(text);
      const r = await db.run('INSERT INTO tasks(title,notes,due,priority,repeat) VALUES(?,?,?,?,?)', [q.title || text, `From: ${titleRef.current || 'Untitled'}`, q.due ? q.due + (q.time ? 'T' + q.time : '') : null, q.priority, q.repeat]);
      made.push({ text, id: r.id });
    }
    // find the lines again (the page may have changed while the tasks were saved)
    const used = new Set<number>();
    for (const m of made) {
      let target: { pos: number; node: any } | null = null;
      ed.state.doc.descendants((n: any, pos: number) => { if (!target && !used.has(pos) && n.isTextblock && n.textContent.trim() === m.text) { target = { pos, node: n }; used.add(pos); } return !target; });
      if (!target) continue;
      const t = target as { pos: number; node: any };
      const $p = ed.state.doc.resolve(t.pos), parent = $p.parent;
      if (parent.type.name === 'taskItem') { const itemPos = $p.before(); ed.view.dispatch(ed.state.tr.setNodeMarkup(itemPos, undefined, { ...parent.attrs, taskId: String(m.id) })); }
      else if (t.node.type.name === 'paragraph') {
        ed.chain().setTextSelection(t.pos + 1).toggleTaskList().run();
        const $q = ed.state.selection.$from; for (let d = $q.depth; d > 0; d--) if ($q.node(d).type.name === 'taskItem') { ed.view.dispatch(ed.state.tr.setNodeMarkup($q.before(d), undefined, { ...$q.node(d).attrs, taskId: String(m.id) })); break; }
      } else { ed.view.dispatch(ed.state.tr); db.toast({ title: 'Task created', sub: 'Headings stay as they are; find it in Tasks', icon: '✅' }); continue; }
    }
    linked.current = new Map(); syncFromTasks(); schedule(); emitData();
    db.toast({ title: `${made.length} ${made.length === 1 ? 'task' : 'tasks'} created`, sub: 'Find ' + (made.length === 1 ? 'it' : 'them') + ' in Tasks', icon: '✅' });
  };
  useEffect(() => { window.addEventListener('memoraine:maketask', makeTask); return () => window.removeEventListener('memoraine:maketask', makeTask); }); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // Ctrl+F finds text in this page
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); setFinding(true); } };
    const open = () => setFinding(true); window.addEventListener('keydown', h); window.addEventListener('memoraine:find', open);
    return () => { window.removeEventListener('keydown', h); window.removeEventListener('memoraine:find', open); };
  }, []);
  useEffect(() => { // show the pointing hand over links only while Ctrl is held
    const set = (e: KeyboardEvent) => document.body.classList.toggle('mod-down', e.ctrlKey || e.metaKey), off = () => document.body.classList.remove('mod-down');
    window.addEventListener('keydown', set); window.addEventListener('keyup', set); window.addEventListener('blur', off);
    return () => { window.removeEventListener('keydown', set); window.removeEventListener('keyup', set); window.removeEventListener('blur', off); off(); };
  }, []);
  const saveLink = (text: string, href: string) => {
    if (!editor || !linkDlg) return;
    editor.chain().focus().insertContentAt({ from: linkDlg.from, to: linkDlg.to }, { type: 'text', text, marks: [{ type: 'link', attrs: { href } }] }).run();
    setLinkDlg(null);
  };
  const removeLink = () => { if (!editor || !linkDlg) return; editor.chain().focus().setTextSelection({ from: linkDlg.from, to: linkDlg.to }).unsetLink().run(); setLinkDlg(null); };

  pickRef.current = (c: Cmd) => {
    if (!editor) return;
    const { $from } = editor.state.selection;
    const txt = $from.parent.textBetween(0, $from.parentOffset);
    const idx = menu?.kind === 'link' ? txt.lastIndexOf('[[') : txt.lastIndexOf('/'); // remove what was typed to open the menu
    editor.chain().focus().deleteRange({ from: $from.pos - (txt.length - idx), to: $from.pos }).run();
    c.run(editor); setMenu(null);
  };
  const linkCmd = (pg: Page): Cmd => ({ label: pg.title || 'Untitled', desc: 'Link to this page', glyph: pg.icon || '↗',
    run: e => e.chain().focus().insertContent([{ type: 'pageLink', attrs: { id: pg.id, title: pg.title || 'Untitled' } }, { type: 'text', text: ' ' }]).run() });
  const typed = menu?.raw.trim() ?? '';
  const menuItems: Cmd[] = !menu ? [] : menu.kind === 'slash' ? CMDS.filter(c => cmdText(c).includes(menu.q)) : [
    ...pages.filter(pg => !pg.trashed && pg.id !== id && norm(pg.title || 'Untitled').includes(menu.q)).slice(0, 7).map(linkCmd),
    ...(typed && !pages.some(pg => !pg.trashed && (pg.title || '').trim().toLowerCase() === typed.toLowerCase()) ? [{
      label: `Create “${typed}”`, desc: 'New page, then link to it', glyph: '＋',
      run: async (e: any) => { const r = await db.run('INSERT INTO pages(parent_id,title) VALUES(NULL,?)', [typed]); await reload(); e.chain().focus().insertContent([{ type: 'pageLink', attrs: { id: r.id, title: typed } }, { type: 'text', text: ' ' }]).run(); },
    } as Cmd] : []),
  ];
  const filtered = menuItems;
  menuRef.current = menu ? { items: filtered, sel: menu.sel } : null;
  useEffect(() => { document.querySelector('.slash .opt.sel')?.scrollIntoView({ block: 'nearest' }); }, [menu?.sel]);
  // open under the caret, or above it when there is more room there; never over the top bar, whose buttons belong to Windows, or over the line you are typing
  const topEdge = (document.querySelector('.titlebar')?.getBoundingClientRect().bottom ?? 0) + 8;
  const roomBelow = window.innerHeight - 14 - (menu?.bottom ?? 0), roomAbove = (menu?.top ?? 0) - 6 - topEdge, wanted = Math.min(320, filtered.length * 52 + 12);
  const menuUp = wanted > roomBelow && roomAbove > roomBelow, menuH = Math.max(120, Math.min(wanted, menuUp ? roomAbove : roomBelow));
  const menuPos = menu ? {
    left: Math.max(8, Math.min(menu.x, window.innerWidth - 290)),
    top: menuUp ? Math.max(topEdge, menu.top - 6 - menuH) : menu.bottom + 6, maxHeight: menuH,
  } : undefined;

  if (!page) return <div className="doc muted">Loading…</div>;
  const me = pages.find(p => p.id === id);
  const actionItems = editor ? findActionItems(editor) : [];
  const createTasks = async (picked: { pos: number; text: string; due: string }[]) => {
    const ed = editorRef.current; if (!ed) return;
    const ids: number[] = [];
    for (const it of picked) ids.push((await db.run('INSERT INTO tasks(title,notes,due) VALUES(?,?,?)', [it.text, `From: ${titleRef.current || 'Untitled'}`, it.due || null])).id);
    // the document may have changed while inserting: find the items again by text instead of trusting old positions
    const fresh = findActionItems(ed), used = new Set<number>(), tr = ed.state.tr;
    picked.forEach((it, i) => {
      const f = fresh.find(x => x.text === it.text && !used.has(x.pos)); if (!f) return; used.add(f.pos);
      const n = ed.state.doc.nodeAt(f.pos); if (n?.type.name === 'taskItem') tr.setNodeMarkup(f.pos, undefined, { ...n.attrs, taskId: String(ids[i]) });
    });
    ed.view.dispatch(tr);
    setShowActions(false);
    db.toast({ title: `${ids.length} ${ids.length === 1 ? 'task' : 'tasks'} created`, sub: 'Find them in Tasks', icon: '✅' });
  };
  const words = editor ? (editor.getText().match(/\S+/g) ?? []).length : 0;
  const stamp = me?.updated_at ?? page.updated_at; // a daily note is not in the page list, so use its own row
  const edited = stamp ? new Date(stamp.replace(' ', 'T') + 'Z') : null;
  const goDay = async (n: number | 'today') => setView({ kind: 'page', id: await openDailyNote(n === 'today' ? iso(new Date()) : iso(addDays(new Date(day! + 'T00:00:00'), n))) });
  const children = pages.filter(p => p.parent_id === id && !p.trashed);
  const crumbs: Page[] = []; let cur = me;
  while (cur && cur.parent_id) { cur = pages.find(p => p.id === cur!.parent_id); if (cur) crumbs.unshift(cur); }

  const exportMd = async () => {
    const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    let h = editor!.getHTML()
      .replace(/<div data-toggle[^>]*><p>(.*?)<\/p>/g, '**▸ $1**\n\n')
      .replace(/<span[^>]*data-page-link[^>]*>(.*?)<\/span>/g, '[[$1]]')
      .replace(/<img[^>]*>/g, '[image]\n\n')
      .replace(/<div[^>]*data-db="([^"]*)"[^>]*><\/div>/g, (_, j) => dbToMarkdown(parseDb(unesc(j))))
      .replace(/<h([1-3])>(.*?)<\/h\1>/g, (_, n, t) => '#'.repeat(+n) + ' ' + t + '\n\n')
      .replace(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g, '[$2]($1)').replace(/<strong>(.*?)<\/strong>/g, '**$1**').replace(/<em>(.*?)<\/em>/g, '*$1*').replace(/<code>(.*?)<\/code>/g, '`$1`'); // before the lists, so bold stays bold inside list items
    h = listsToMarkdown(h).replace(/<p>(.*?)<\/p>/g, '$1\n\n').replace(/<[^>]+>/g, '');
    h = unesc(h); // text had &amp; &lt; &gt; from the HTML
    await db.save(`${title || 'Untitled'}.md`, `# ${title}\n\n${h}`);
  };
  const fmt = (label: string, active: string, run: () => void, node: React.ReactNode) => (
    <button key={label} title={label} className={editor?.isActive(active) ? 'on' : ''} onMouseDown={e => { e.preventDefault(); run(); }}>{node}</button>);

  const secSelect = sections.length > 0 && <Select className="secsel" value={me?.parent_id == null ? me?.section_id ?? 0 : -1} placeholder="Section"
    options={[...(me?.parent_id == null ? [] : [{ value: -1, label: 'Subpage' }]), { value: 0, label: 'No section' }, ...sections.map(s => ({ value: s.id, label: s.name }))]}
    onChange={async v => { if (v < 0) return; await movePageToSection(id, v || null); reload(); }} />;
  return (
    <div className="page">
      {finding && editor && <FindBar editor={editor} close={() => { setFinding(false); editor.commands.focus(); }} />}
      <input id="img-pick" type="file" accept="image/*" multiple hidden onChange={e => { addImages(imagesIn(e.target.files)); e.target.value = ''; }} />
      <div className="toolbar">
        {day ? <div className="grow dnav">
          <button className="btn ghost" onClick={() => setView({ kind: 'calendar', day })}><Icon name="left" size={15} />Calendar</button>
          <button className="iconbtn" title="Previous day" onClick={() => goDay(-1)}><Icon name="left" /></button>
          <button className="btn" onClick={() => goDay('today')}>Today</button>
          <button className="iconbtn" title="Next day" onClick={() => goDay(1)}><Icon name="right" /></button>
        </div> : <>{secSelect}<div className="crumbs muted grow">{crumbs.map(c => <span key={c.id} className="link" onClick={() => setView({ kind: 'page', id: c.id })}>{c.title || 'Untitled'} /</span>)}</div></>}
        {!day && <button className="btn ghost" onClick={async () => { await db.run('UPDATE pages SET favorite=? WHERE id=?', [me?.favorite ? 0 : 1, id]); reload(); }}>
          <Icon name="star" size={15} />{me?.favorite ? 'Favorited' : 'Favorite'}</button>}
        {actionItems.length > 0 && <button className="btn ghost accent" onClick={() => setShowActions(true)}><Icon name="tasks" size={15} />Action items to Tasks ({actionItems.length})</button>}
        {!day && <button className="btn ghost" onClick={saveAsTemplate} title="Keep this page as a layout for new pages"><Icon name="file" size={15} />Save as template</button>}
        <button className="btn ghost" onClick={exportMd}><Icon name="download" size={15} />Export</button>
        {day ? <button className="btn ghost danger" onClick={() => setConfirmDel(true)}><Icon name="trash" size={15} />Delete note</button>
          : <button className="btn ghost danger" onClick={async () => { await trashPage(id); await reload(); setView({ kind: 'home' }); notify('Moved to Trash', async () => { await restorePage(id); await reload(); setView({ kind: 'page', id }); }); }}><Icon name="trash" size={15} />Trash</button>}
      </div>
      {!day && <Cover cover={cover} onChange={setCover} />}
      {!day && <div className="icon-wrap">
        <button className={'icon-btn' + (icon ? '' : ' empty')} title="Change icon" onClick={() => setPicker(p => !p)}>{icon || <span className="ph">☺ Add icon</span>}</button>
        {picker && <>
          <div className="emoji-back" onClick={() => setPicker(false)} />
          <div className="emoji-pop">
            <div className="emoji-grid">{EMOJIS.map(e => <button key={e} onClick={() => { setIconNow(e); setPicker(false); }}>{e}</button>)}</div>
            <div className="emoji-foot">
              <input placeholder="Type or paste an emoji (Win + .)" onKeyDown={e => {
                if (e.key === 'Enter') { const v = (e.target as HTMLInputElement).value.trim(); if (v) { setIconNow(graphemes(v)[0]); setPicker(false); } }
                if (e.key === 'Escape') setPicker(false); }} />
              {icon && <button className="btn ghost danger" onClick={() => { setIconNow(''); setPicker(false); }}>Remove</button>}
            </div>
          </div>
        </>}
      </div>}
      {day ? <h1 className="daydate daily-title"><DayDate day={day} /></h1> : <input className="title" ref={titleEl} value={title} placeholder="Untitled" onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); editorRef.current?.commands.focus('start'); } }} onChange={e => { setTitle(e.target.value); titleRef.current = e.target.value; schedule(); }} />}
      <div className="title-meta">{day && <span>Daily note</span>}{edited && <span>{`Edited ${edited.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${edited.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`}</span>}<span>{words} {words === 1 ? 'word' : 'words'}</span></div>
      {!day && <TagBar tags={tags} onChange={setTags} />}
      {day && (strip.ev.length > 0 || strip.tasks.length > 0) && <div className="daystrip">
        {strip.ev.map(e => <span key={'e' + e.id} className="dchip" style={{ ['--c' as any]: eventColor(e) }}><time>{eventTime(e, day)}</time> {e.title}</span>)}
        {strip.tasks.map(t => <span key={'t' + t.id} className={'dchip task' + (t.status === 'done' ? ' done' : '')}>{t.title}</span>)}
      </div>}
      <div className="title-rule" />
      <div className="editor-wrap">
        {editor && <BubbleMenu editor={editor} shouldShow={({ editor: ed, state, view }) => state.selection instanceof TextSelection && !state.selection.empty && view.hasFocus() && ed.isEditable}>
          <div className="bubble">
            {fmt('Bold', 'bold', () => editor.chain().focus().toggleBold().run(), <b>B</b>)}
            {fmt('Italic', 'italic', () => editor.chain().focus().toggleItalic().run(), <i>I</i>)}
            {fmt('Strikethrough', 'strike', () => editor.chain().focus().toggleStrike().run(), <s>S</s>)}
            {fmt('Code', 'code', () => editor.chain().focus().toggleCode().run(), <span>{'</>'}</span>)}
            {fmt('Toggle', 'toggle', () => editor.chain().focus().toggleToggle().run(), <span>▸</span>)}
            {fmt('Make a task (Ctrl+Shift+T)', 'maketask', () => window.dispatchEvent(new Event('memoraine:maketask')), <Icon name="tasks" size={15} />)}
            {fmt('Link (Ctrl+L)', 'link', () => window.dispatchEvent(new Event('memoraine:addlink')), <Icon name="link" size={15} />)}
            {fmt('Highlight', 'highlight', () => editor.chain().focus().toggleHighlight().run(), <Icon name="marker" size={15} />)}
          </div>
        </BubbleMenu>}
        {editor?.isActive('table') && (
          <div className="tbl-bar" onMouseDown={e => e.preventDefault()}>
            <span className="tb-label">Table</span>
            <button onClick={() => editor.chain().focus().addRowBefore().run()}><Icon name="plus" size={13} />Row above</button>
            <button onClick={() => editor.chain().focus().addRowAfter().run()}><Icon name="plus" size={13} />Row below</button>
            <button onClick={() => editor.chain().focus().addColumnBefore().run()}><Icon name="plus" size={13} />Column left</button>
            <button onClick={() => editor.chain().focus().addColumnAfter().run()}><Icon name="plus" size={13} />Column right</button>
            <span className="tb-sep" />
            <button onClick={() => editor.chain().focus().toggleHeaderRow().run()}>Header row</button>
            <button className="del" onClick={() => editor.chain().focus().deleteRow().run()}>Delete row</button>
            <button className="del" onClick={() => editor.chain().focus().deleteColumn().run()}>Delete column</button>
            <button className="del" onClick={() => editor.chain().focus().deleteTable().run()}><Icon name="trash" size={13} />Delete table</button>
          </div>
        )}
        {editor && <DragHandle editor={editor} className="block-handle" onNodeChange={({ node, pos }) => alignHandle(node ? editor.view.nodeDOM(pos) : null)} nested={{ edgeDetection: 'none', rules: [{ id: 'toggleTitle', evaluate: ({ parent, isFirst }) => (parent?.type.name === 'toggle' && isFirst ? 1000 : 0) }] }}>
          <span className="grip" title="Drag to move" aria-label="Drag to move this block"><svg width="14" height="18" viewBox="0 0 14 18" fill="currentColor">{[3, 9, 15].map(y => [4, 10].map(x => <circle key={x + '-' + y} cx={x} cy={y} r="1.5" />))}</svg></span>
        </DragHandle>}
        <EditorContent editor={editor} />
        {menu && filtered.length > 0 && <div className="slash" style={menuPos}>
          {filtered.map((c, i) => (
            <div key={c.label + i} className={'opt' + (i === menu.sel ? ' sel' : '')} onMouseMove={() => i !== menu.sel && setMenu({ ...menu, sel: i })}
              onMouseDown={e => { e.preventDefault(); pickRef.current(c); }}>
              <div className="g">{c.icon ? <Icon name={c.icon} /> : c.glyph}</div><div><div className="n">{c.label}</div><div className="d">{c.desc}</div></div>
            </div>))}
        </div>}
      </div>
      {backlinks.length > 0 && <div className="backlinks">
        <h3>Linked from</h3>
        {backlinks.map(b => <div key={b.id} className="row link" onClick={() => setView({ kind: 'page', id: b.id })}>
          {b.icon ? <span className="emoji">{b.icon}</span> : <Icon name="file" />}{b.title || 'Untitled'}</div>)}
      </div>}
      {showActions && <ActionItemsDialog items={actionItems} onClose={() => setShowActions(false)} onCreate={createTasks} />}
      {linkDlg && <LinkDialog text={linkDlg.text} href={linkDlg.href} editing={linkDlg.editing} onSave={saveLink} onRemove={removeLink} onCancel={() => { setLinkDlg(null); editor?.commands.focus(); }} />}
      {confirmDel && <Confirm title="Delete this daily note?" message={`The note for ${dayLabel(day!)} will be removed for good.`} confirmLabel="Delete" onCancel={() => setConfirmDel(false)}
        onConfirm={async () => { clearTimeout(timer.current); timer.current = null; await db.run('DELETE FROM pages WHERE id=?', [id]); setView({ kind: 'calendar', day: day! }); }} />}
      {!day && <div className="subpages">
        {children.map(c => <div key={c.id} className="row link" onClick={() => setView({ kind: 'page', id: c.id })}>
          {c.icon ? <span className="emoji">{c.icon}</span> : <Icon name="file" />}{c.title || 'Untitled'}</div>)}
        <button className="btn" onClick={() => newPage(id)}><Icon name="plus" size={15} />Add subpage</button>
      </div>}
    </div>
  );
}
