import { useEffect, useRef, useState } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { DatePicker, Popover } from './Pickers';
import { Icon } from './Icons';

/* ---------- data model (stored as JSON in the node's `data` attribute) ---------- */
export type ColType = 'text' | 'number' | 'select' | 'multiselect' | 'date' | 'checkbox' | 'url';
type Choice = { id: string; label: string; color: number };
type Col = { id: string; name: string; type: ColType; options?: Choice[] };
type Row = { id: string; cells: Record<string, any>; struck?: boolean };
export type DbData = { columns: Col[]; rows: Row[] };

const TYPES: { value: ColType; label: string; glyph: string }[] = [
  { value: 'text', label: 'Text', glyph: 'Aa' }, { value: 'number', label: 'Number', glyph: '#' },
  { value: 'select', label: 'Select', glyph: '◉' }, { value: 'multiselect', label: 'Multi-select', glyph: '☰' },
  { value: 'date', label: 'Date', glyph: '▦' }, { value: 'checkbox', label: 'Checkbox', glyph: '☑' }, { value: 'url', label: 'URL', glyph: '↗' },
];
const glyph = (t: ColType) => TYPES.find(x => x.value === t)!.glyph;
const uid = () => Math.random().toString(36).slice(2, 9);
const STRINGY: ColType[] = ['text', 'number', 'url'];

/** A fresh database: every column starts as Text, like Notion. */
export const newDb = (): DbData => ({
  columns: ['Name', 'Column 2', 'Column 3'].map(name => ({ id: uid(), name, type: 'text' as ColType })),
  rows: [0, 1, 2].map(() => ({ id: uid(), cells: {} })),
});
export const parseDb = (s: string): DbData => {
  try { const d = JSON.parse(s); if (Array.isArray(d.columns) && Array.isArray(d.rows)) return d; } catch { /* fall through */ }
  return { columns: [], rows: [] };
};

/** Cell value as plain text (for search, export and type conversion). */
export function cellText(value: any, col: Col): string {
  const label = (id: string) => col.options?.find(o => o.id === id)?.label ?? '';
  if (col.type === 'select') return label(value);
  if (col.type === 'multiselect') return (Array.isArray(value) ? value : []).map(label).filter(Boolean).join(', ');
  if (col.type === 'checkbox') return value ? '✓' : '';
  return value == null ? '' : String(value);
}
export function dbToMarkdown(d: DbData): string {
  if (!d.columns.length) return '';
  const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
  return `| ${d.columns.map(c => esc(c.name)).join(' | ')} |\n| ${d.columns.map(() => '---').join(' | ')} |\n` +
    d.rows.map(r => `| ${d.columns.map(c => { const t = esc(cellText(r.cells[c.id], c)); return r.struck && t ? `~~${t}~~` : t; }).join(' | ')} |`).join('\n') + '\n\n';
}
function convert(value: any, from: Col, to: ColType): any {
  if (STRINGY.includes(from.type) && STRINGY.includes(to)) return value;
  if (from.type === 'select' && to === 'multiselect') return value ? [value] : [];
  if (from.type === 'multiselect' && to === 'select') return Array.isArray(value) ? value[0] ?? '' : '';
  if (to === 'text' || to === 'url') return cellText(value, from);
  return to === 'checkbox' ? false : to === 'multiselect' ? [] : '';
}

/* ---------- TipTap node ---------- */
export const DatabaseNode = Node.create({
  name: 'database', group: 'block', atom: true, draggable: true, selectable: true,
  addAttributes() {
    return { data: { default: '{"columns":[],"rows":[]}', parseHTML: el => el.getAttribute('data-db'), renderHTML: a => ({ 'data-db': a.data }) } };
  },
  parseHTML() { return [{ tag: 'div[data-database]' }]; },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes({ 'data-database': '' }, HTMLAttributes)]; },
  renderText({ node }) { // lets page search find text inside databases
    const d = parseDb(node.attrs.data);
    return d.rows.map(r => d.columns.map(c => cellText(r.cells[c.id], c)).join(' ')).join('\n');
  },
  addNodeView() { return ReactNodeViewRenderer(DatabaseView); },
});

/* ---------- view ---------- */
function DatabaseView(props: NodeViewProps) {
  const data = parseDb(props.node.attrs.data);
  const ref = useRef(data); ref.current = data;
  const [menu, setMenu] = useState<{ id: string; el: HTMLElement } | null>(null);
  // every edit goes through here; `ref` keeps rapid consecutive edits from overwriting each other
  const commit = (fn: (d: DbData) => DbData) => { const next = fn(ref.current); ref.current = next; props.updateAttributes({ data: JSON.stringify(next) }); };
  const setCell = (rowId: string, col: Col, value: any, options?: Choice[]) => commit(d => ({
    columns: options ? d.columns.map(c => c.id === col.id ? { ...c, options } : c) : d.columns,
    rows: d.rows.map(r => r.id === rowId ? { ...r, cells: { ...r.cells, [col.id]: value } } : r),
  }));
  const menuCol = menu ? data.columns.find(c => c.id === menu.id) : undefined;

  return (
    <NodeViewWrapper className={'db' + (props.selected ? ' selected' : '')}>
      <div className="db-scroll">
        <table className="dbt">
          <thead><tr>
            <th className="rowctl" />
            {data.columns.map(c => (
              <th key={c.id} onClick={e => setMenu({ id: c.id, el: e.currentTarget })} title="Edit column">
                <span className="th"><span className="ti">{glyph(c.type)}</span><span className="grow ell">{c.name || 'Untitled'}</span></span>
              </th>))}
            <th className="addcol"><button className="iconbtn" title="Add column" onClick={() => commit(d => ({ ...d, columns: [...d.columns, { id: uid(), name: `Column ${d.columns.length + 1}`, type: 'text' }] }))}><Icon name="plus" size={16} /></button></th>
          </tr></thead>
          <tbody>
            {data.rows.map(r => (
              <tr key={r.id} className={r.struck ? 'struck' : ''}>
                <td className="rowctl"><div className="rc">
                  <button className={'x s' + (r.struck ? ' on' : '')} title={r.struck ? 'Remove strikethrough' : 'Strike through row'} onClick={() => commit(d => ({ ...d, rows: d.rows.map(x => x.id === r.id ? { ...x, struck: !x.struck } : x) }))}><s>S</s></button>
                  <button className="x" title="Delete row" onClick={() => commit(d => ({ ...d, rows: d.rows.filter(x => x.id !== r.id) }))}><Icon name="x" size={14} /></button>
                </div></td>
                {data.columns.map(c => (
                  <td key={c.id} className={'cell-' + c.type}>
                    <Cell col={c} value={r.cells[c.id]} onChange={(v, opts) => setCell(r.id, c, v, opts)} />
                  </td>))}
                <td />
              </tr>))}
          </tbody>
        </table>
      </div>
      <div className="dbfoot">
        <button className="btn ghost" onClick={() => commit(d => ({ ...d, rows: [...d.rows, { id: uid(), cells: {} }] }))}><Icon name="plus" size={15} />New row</button>
        <span className="spacer" />
        <button className="btn ghost danger" onClick={() => props.deleteNode()}><Icon name="trash" size={15} />Delete database</button>
      </div>
      {menu && menuCol && <Popover anchor={menu.el} onClose={() => setMenu(null)}>
        <ColumnMenu col={menuCol} canDelete={data.columns.length > 1}
          rename={name => commit(d => ({ ...d, columns: d.columns.map(c => c.id === menuCol.id ? { ...c, name } : c) }))}
          retype={type => commit(d => ({
            columns: d.columns.map(c => c.id === menuCol.id ? { ...c, type, options: type === 'select' || type === 'multiselect' ? c.options ?? [] : c.options } : c),
            rows: d.rows.map(r => ({ ...r, cells: { ...r.cells, [menuCol.id]: convert(r.cells[menuCol.id], menuCol, type) } })),
          }))}
          remove={() => { setMenu(null); commit(d => ({ columns: d.columns.filter(c => c.id !== menuCol.id), rows: d.rows.map(r => { const cells = { ...r.cells }; delete cells[menuCol.id]; return { ...r, cells }; }) })); }} />
      </Popover>}
    </NodeViewWrapper>
  );
}

function ColumnMenu({ col, canDelete, rename, retype, remove }: { col: Col; canDelete: boolean; rename: (n: string) => void; retype: (t: ColType) => void; remove: () => void }) {
  const [name, setName] = useState(col.name);
  return (
    <div className="colmenu">
      <input autoFocus value={name} placeholder="Column name" onChange={e => setName(e.target.value)} onBlur={() => name !== col.name && rename(name)}
        onKeyDown={e => { if (e.key === 'Enter') { rename(name); (e.target as HTMLInputElement).blur(); } }} />
      <div className="cm-label">Property type</div>
      {TYPES.map(t => (
        <div key={t.value} className={'mopt' + (col.type === t.value ? ' on' : '')} onClick={() => { if (name !== col.name) rename(name); retype(t.value); }}>
          <span className="ti">{t.glyph}</span><span className="grow">{t.label}</span>{col.type === t.value && <span className="tick">✓</span>}
        </div>))}
      <div className="hr" />
      <div className={'mopt danger' + (canDelete ? '' : ' off')} onClick={() => canDelete && remove()}><Icon name="trash" size={15} /><span className="grow">Delete column</span></div>
    </div>
  );
}

/* ---------- cells ---------- */
function Cell({ col, value, onChange }: { col: Col; value: any; onChange: (v: any, options?: Choice[]) => void }) {
  if (col.type === 'checkbox') return <input type="checkbox" className="chk" checked={!!value} onChange={e => onChange(e.target.checked)} />;
  if (col.type === 'date') return <div className="datecell"><DatePicker value={value || ''} onChange={onChange} placeholder="" /></div>;
  if (col.type === 'select' || col.type === 'multiselect') return <ChoiceCell col={col} value={value} onChange={onChange} />;
  return <TextCell kind={col.type} value={value ?? ''} onChange={onChange} />;
}

/** Text-like cell. Keeps typing local and saves shortly after, so the caret never jumps. */
function TextCell({ kind, value, onChange }: { kind: ColType; value: string; onChange: (v: string) => void }) {
  const [v, setV] = useState(value);
  const dirty = useRef(false), timer = useRef<any>(null), focused = useRef(false);
  const latest = useRef({ v, onChange }); latest.current = { v, onChange };
  useEffect(() => { if (!focused.current) setV(value); }, [value]);
  const flush = () => { clearTimeout(timer.current); if (dirty.current) { dirty.current = false; latest.current.onChange(latest.current.v); } };
  useEffect(() => flush, []); // save on unmount
  return (
    <input className={kind === 'url' ? 'url' : ''} value={v} inputMode={kind === 'number' ? 'decimal' : undefined} placeholder=""
      onFocus={() => { focused.current = true; }} onBlur={() => { focused.current = false; flush(); }}
      onChange={e => { const nv = kind === 'number' ? e.target.value.replace(/[^\d.,\-]/g, '') : e.target.value; setV(nv); latest.current.v = nv; dirty.current = true; clearTimeout(timer.current); timer.current = setTimeout(flush, 400); }}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
  );
}

function ChoiceCell({ col, value, onChange }: { col: Col; value: any; onChange: (v: any, options?: Choice[]) => void }) {
  const multi = col.type === 'multiselect';
  const options = col.options ?? [];
  const selected: string[] = multi ? (Array.isArray(value) ? value : []) : value ? [value] : [];
  const [open, setOpen] = useState<HTMLElement | null>(null);
  const [q, setQ] = useState('');
  const shown = options.filter(o => o.label.toLowerCase().includes(q.trim().toLowerCase()));
  const exact = options.some(o => o.label.toLowerCase() === q.trim().toLowerCase());
  const set = (ids: string[], opts?: Choice[]) => onChange(multi ? ids : ids[0] ?? '', opts);
  const toggle = (id: string) => { if (multi) set(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]); else { set(selected[0] === id ? [] : [id]); close(); } };
  const close = () => { setOpen(null); setQ(''); };
  const create = () => {
    const label = q.trim(); if (!label) return;
    const opt: Choice = { id: uid(), label, color: options.length % 6 };
    set(multi ? [...selected, opt.id] : [opt.id], [...options, opt]);
    if (multi) setQ(''); else close();
  };
  const tag = (o: Choice) => <span key={o.id} className={'otag c' + o.color}>{o.label}</span>;
  return (
    <>
      <div className="choice" onClick={e => setOpen(e.currentTarget)}>{selected.map(id => options.find(o => o.id === id)).filter(Boolean).map(o => tag(o!))}</div>
      {open && <Popover anchor={open} onClose={close}>
        <div className="colmenu choicemenu">
          <input autoFocus placeholder="Search or create…" value={q} onChange={e => setQ(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { if (q.trim() && !exact) create(); else if (shown[0]) toggle(shown[0].id); } if (e.key === 'Escape') close(); }} />
          <div className="cm-label">{multi ? 'Select options' : 'Select an option'}</div>
          {shown.map(o => <div key={o.id} className="mopt" onClick={() => toggle(o.id)}>{tag(o)}<span className="grow" />{selected.includes(o.id) && <span className="tick">✓</span>}</div>)}
          {q.trim() && !exact && <div className="mopt" onClick={create}>Create {tag({ id: '', label: q.trim(), color: options.length % 6 })}</div>}
          {!shown.length && !q.trim() && <div className="none pad">Type to create the first option.</div>}
          {selected.length > 0 && !multi && <div className="mopt off" onClick={() => { set([]); close(); }}>Clear</div>}
        </div>
      </Popover>}
    </>
  );
}
