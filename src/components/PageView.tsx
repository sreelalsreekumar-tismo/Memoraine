import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import Highlight from '@tiptap/extension-highlight';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import { db, Page } from '../api';
import type { View } from '../App';

type Cmd = { label: string; run: (e: any) => void };
const CMDS: Cmd[] = [
  { label: 'Heading 1', run: e => e.chain().focus().toggleHeading({ level: 1 }).run() },
  { label: 'Heading 2', run: e => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { label: 'Heading 3', run: e => e.chain().focus().toggleHeading({ level: 3 }).run() },
  { label: 'To-do list', run: e => e.chain().focus().toggleTaskList().run() },
  { label: 'Bulleted list', run: e => e.chain().focus().toggleBulletList().run() },
  { label: 'Numbered list', run: e => e.chain().focus().toggleOrderedList().run() },
  { label: 'Quote', run: e => e.chain().focus().toggleBlockquote().run() },
  { label: 'Code block', run: e => e.chain().focus().toggleCodeBlock().run() },
  { label: 'Divider', run: e => e.chain().focus().setHorizontalRule().run() },
  { label: 'Table', run: e => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
];

export default function PageView({ id, pages, reload, setView, newPage }: { id: number; pages: Page[]; reload: () => void; setView: (v: View) => void; newPage: (p: number | null) => void }) {
  const [page, setPage] = useState<Page | null>(null);
  const [title, setTitle] = useState('');
  const [icon, setIcon] = useState('');
  const [menu, setMenu] = useState<{ q: string } | null>(null);
  const timer = useRef<any>(null);
  const titleRef = useRef(''); const iconRef = useRef('');

  const editor = useEditor({
    extensions: [StarterKit, TaskList, TaskItem.configure({ nested: true }), Highlight,
      Table.configure({ resizable: true }), TableRow, TableCell, TableHeader,
      Placeholder.configure({ placeholder: "Write something, or type '/' for commands…" })],
    content: '',
    onUpdate: ({ editor }) => {
      // slash menu: detect "/query" at end of current text block
      const { $from } = editor.state.selection;
      const m = /(?:^|\s)\/(\w*)$/.exec($from.parent.textBetween(0, $from.parentOffset, undefined, '￼'));
      setMenu(m ? { q: m[1].toLowerCase() } : null);
      schedule();
    },
  });

  useEffect(() => {
    db.all('SELECT * FROM pages WHERE id=?', [id]).then(r => {
      const p = r[0] as Page | undefined; if (!p) return;
      setPage(p); setTitle(p.title); setIcon(p.icon); titleRef.current = p.title; iconRef.current = p.icon;
      editor?.commands.setContent(p.content || '', { emitUpdate: false });
    });
    return () => { clearTimeout(timer.current); };
  }, [id, editor]);

  function schedule() { clearTimeout(timer.current); timer.current = setTimeout(save, 500); }
  async function save() {
    if (!editor) return;
    await db.run('UPDATE pages SET title=?, icon=?, content=?, text=?, updated_at=CURRENT_TIMESTAMP WHERE id=?',
      [titleRef.current, iconRef.current, editor.getHTML(), editor.getText(), id]);
    reload();
  }
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); save(); } }, [editor]); // flush on leave

  function pick(c: Cmd) {
    if (!editor) return;
    const { $from } = editor.state.selection;
    const txt = $from.parent.textBetween(0, $from.parentOffset);
    const idx = txt.lastIndexOf('/');
    editor.chain().focus().deleteRange({ from: $from.pos - (txt.length - idx), to: $from.pos }).run();
    c.run(editor); setMenu(null);
  }
  const filtered = menu ? CMDS.filter(c => c.label.toLowerCase().replace(/[^a-z0-9]/g, '').includes(menu.q)) : [];
  if (!page) return <div className="doc muted">Loading…</div>;
  const me = pages.find(p => p.id === id);
  const children = pages.filter(p => p.parent_id === id && !p.trashed);
  const crumbs: Page[] = []; let cur = me;
  while (cur && cur.parent_id) { cur = pages.find(p => p.id === cur!.parent_id); if (cur) crumbs.unshift(cur); }

  const exportMd = async () => {
    const h = editor!.getHTML()
      .replace(/<h([1-3])>(.*?)<\/h\1>/g, (_, n, t) => '#'.repeat(+n) + ' ' + t + '\n\n')
      .replace(/<li data-checked="(true|false)"[^>]*>.*?<p>(.*?)<\/p>.*?<\/li>/g, (_, c, t) => `- [${c === 'true' ? 'x' : ' '}] ${t}\n`)
      .replace(/<li><p>(.*?)<\/p><\/li>/g, '- $1\n').replace(/<p>(.*?)<\/p>/g, '$1\n\n')
      .replace(/<strong>(.*?)<\/strong>/g, '**$1**').replace(/<em>(.*?)<\/em>/g, '*$1*').replace(/<code>(.*?)<\/code>/g, '`$1`')
      .replace(/<[^>]+>/g, '');
    await db.save(`${title || 'Untitled'}.md`, `# ${title}\n\n${h}`);
  };

  return (
    <div className="doc">
      <div className="crumbs muted">{crumbs.map(c => <span key={c.id} className="link" onClick={() => setView({ kind: 'page', id: c.id })}>{c.title || 'Untitled'} / </span>)}</div>
      <div className="toolbar">
        <button className="btn" onClick={async () => { await db.run('UPDATE pages SET favorite=? WHERE id=?', [me?.favorite ? 0 : 1, id]); reload(); }}>{me?.favorite ? '★ Favorited' : '☆ Favorite'}</button>
        <button className="btn" onClick={exportMd}>Export .md</button>
        <button className="btn danger" onClick={async () => { await db.run('UPDATE pages SET trashed=1 WHERE id=?', [id]); await reload(); setView({ kind: 'home' }); }}>Move to trash</button>
      </div>
      <input className="icon" value={icon} maxLength={2} placeholder="😀" onChange={e => { setIcon(e.target.value); iconRef.current = e.target.value; schedule(); }} />
      <input className="title" value={title} placeholder="Untitled" onChange={e => { setTitle(e.target.value); titleRef.current = e.target.value; schedule(); }} />
      <div className="editor-wrap">
        {editor && <div className="fmt">
          <button onClick={() => editor.chain().focus().toggleBold().run()}><b>B</b></button>
          <button onClick={() => editor.chain().focus().toggleItalic().run()}><i>I</i></button>
          <button onClick={() => editor.chain().focus().toggleStrike().run()}><s>S</s></button>
          <button onClick={() => editor.chain().focus().toggleCode().run()}>{'</>'}</button>
          <button onClick={() => editor.chain().focus().toggleHighlight().run()}>🖍</button>
        </div>}
        <EditorContent editor={editor} />
        {menu && filtered.length > 0 && <div className="slash">
          {filtered.map(c => <div key={c.label} className="item" onMouseDown={e => { e.preventDefault(); pick(c); }}>{c.label}</div>)}
        </div>}
      </div>
      <div className="subpages">
        {children.map(c => <div key={c.id} className="row link" onClick={() => setView({ kind: 'page', id: c.id })}>{c.icon || '📄'} {c.title || 'Untitled'}</div>)}
        <button className="btn" onClick={() => newPage(id)}>+ Add subpage</button>
      </div>
    </div>
  );
}
