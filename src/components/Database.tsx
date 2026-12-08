import { useEffect, useRef, useState } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { createPortal } from 'react-dom';
import { DatePicker, Popover, Select } from './Pickers';
import { Icon } from './Icons';

/* ---------- data model (stored as JSON in the node's `data` attribute) ---------- */
export type ColType = 'text' | 'number' | 'select' | 'multiselect' | 'date' | 'checkbox' | 'url';
type Choice = { id: string; label: string; color: number };
type Col = { id: string; name: string; type: ColType; options?: Choice[] };
type Row = { id: string; cells: Record<string, any>; struck?: boolean };
export type Filter = { id: string; col: string; op: string; value: any };
export type DbData = { columns: Col[]; rows: Row[]; view?: 'table' | 'board'; groupBy?: string; sort?: { col: string; dir: 'asc' | 'desc' }; filters?: Filter[] };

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
  if (from.type === to) return value; // same type: nothing to convert, never wipe the data
  if (STRINGY.includes(from.type) && STRINGY.includes(to)) return value;
  if (from.type === 'select' && to === 'multiselect') return value ? [value] : [];
  if (from.type === 'multiselect' && to === 'select') return Array.isArray(value) ? value[0] ?? '' : '';
  if (to === 'text' || to === 'url') return cellText(value, from);
  return to === 'checkbox' ? false : to === 'multiselect' ? [] : '';
}

/* ---------- filtering and sorting ---------- */
export type OpDef = { value: string; label: string; needsValue: boolean };
export function opsFor(t: ColType): OpDef[] {
  const empty = [{ value: 'empty', label: 'Is empty', needsValue: false }, { value: 'notempty', label: 'Is not empty', needsValue: false }];
  switch (t) {
    case 'number': return [{ value: 'eq', label: '=', needsValue: true }, { value: 'neq', label: '≠', needsValue: true }, { value: 'gt', label: '>', needsValue: true }, { value: 'lt', label: '<', needsValue: true }, { value: 'gte', label: '≥', needsValue: true }, { value: 'lte', label: '≤', needsValue: true }, ...empty];
    case 'select': case 'multiselect': return [{ value: 'is', label: 'Is', needsValue: true }, { value: 'isnot', label: 'Is not', needsValue: true }, ...empty];
    case 'date': return [{ value: 'on', label: 'Is', needsValue: true }, { value: 'before', label: 'Is before', needsValue: true }, { value: 'after', label: 'Is after', needsValue: true }, ...empty];
    case 'checkbox': return [{ value: 'checked', label: 'Is checked', needsValue: false }, { value: 'unchecked', label: 'Is unchecked', needsValue: false }];
    default: return [{ value: 'contains', label: 'Contains', needsValue: true }, { value: 'equals', label: 'Is', needsValue: true }, ...empty];
  }
}
const num = (v: any) => parseFloat(String(v ?? '').replace(',', '.'));
/** Does a row satisfy one filter? */
export function matches(row: Row, f: Filter, col: Col): boolean {
  const v = row.cells[col.id];
  switch (col.type) {
    case 'checkbox': return f.op === 'checked' ? !!v : !v;
    case 'select': case 'multiselect': {
      const ids: string[] = Array.isArray(v) ? v : v ? [v] : [];
      if (f.op === 'empty') return ids.length === 0;
      if (f.op === 'notempty') return ids.length > 0;
      return f.op === 'is' ? ids.includes(f.value) : !ids.includes(f.value);
    }
    case 'date': {
      const s = String(v ?? '');
      if (f.op === 'empty') return !s; if (f.op === 'notempty') return !!s;
      if (!s) return false;
      return f.op === 'on' ? s.slice(0, 10) === f.value : f.op === 'before' ? s.slice(0, 10) < f.value : s.slice(0, 10) > f.value;
    }
    case 'number': {
      const n = num(v), has = !isNaN(n), t = num(f.value);
      if (f.op === 'empty') return !has; if (f.op === 'notempty') return has;
      if (!has || isNaN(t)) return false;
      return ({ eq: n === t, neq: n !== t, gt: n > t, lt: n < t, gte: n >= t, lte: n <= t } as Record<string, boolean>)[f.op] ?? true;
    }
    default: {
      const s = String(v ?? '').toLowerCase(), q = String(f.value ?? '').toLowerCase();
      if (f.op === 'empty') return !s; if (f.op === 'notempty') return !!s;
      return f.op === 'equals' ? s === q : s.includes(q);
    }
  }
}
function sortKey(row: Row, col: Col): string | number | null {
  const v = row.cells[col.id];
  if (col.type === 'number') { const n = num(v); return isNaN(n) ? null : n; }
  if (col.type === 'checkbox') return v ? 1 : 0;
  const t = cellText(v, col);
  return t === '' ? null : col.type === 'date' ? t : t.toLowerCase();
}
/** Rows after applying the database's filters and sort (empty values always sort last). */
export function visibleRows(d: DbData): Row[] {
  const byId = new Map(d.columns.map(c => [c.id, c]));
  let rows = d.rows.filter(r => (d.filters ?? []).every(f => {
    const col = byId.get(f.col); if (!col) return true;
    const def = opsFor(col.type).find(o => o.value === f.op);
    if (def?.needsValue && (f.value === '' || f.value == null)) return true; // half-built filter: ignore for now
    return matches(r, f, col);
  }));
  const sc = d.sort && byId.get(d.sort.col);
  if (sc && d.sort) {
    const dir = d.sort.dir === 'desc' ? -1 : 1;
    rows = rows.map((r, i) => ({ r, i, k: sortKey(r, sc) })).sort((a, b) => {
      if (a.k === null || b.k === null) return a.k === b.k ? a.i - b.i : a.k === null ? 1 : -1;
      const c = typeof a.k === 'number' && typeof b.k === 'number' ? a.k - b.k : String(a.k).localeCompare(String(b.k), undefined, { numeric: true });
      return c ? c * dir : a.i - b.i;
    }).map(x => x.r);
  }
  return rows;
}

/* ---------- TipTap node ---------- */
export const DatabaseNode = Node.create({
  name: 'database', group: 'block', atom: true, draggable: false, selectable: true, // not draggable, so cards inside the board can be dragged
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
  const rows = visibleRows(data);
  const view = data.view ?? 'table';
  const [editRow, setEditRow] = useState<string | null>(null);
  const patch = (p: Partial<DbData>) => commit(d => ({ ...d, ...p }));
  const addRow = (cells: Record<string, any> = {}) => { const id = uid(); commit(d => ({ ...d, rows: [...d.rows, { id, cells }] })); return id; };

  return (
    <NodeViewWrapper className={'db' + (props.selected ? ' selected' : '')}>
      <DbToolbar data={data} patch={patch} />
      {view === 'board' ? <Board data={data} rows={rows} setCell={setCell} openRow={setEditRow}
        newCard={cells => setEditRow(addRow(cells))}
        addStatus={() => { const gid = uid(); commit(d => ({ ...d, groupBy: gid, columns: [...d.columns, { id: gid, name: 'Status', type: 'select', options: [{ id: uid(), label: 'To do', color: 5 }, { id: uid(), label: 'In progress', color: 2 }, { id: uid(), label: 'Done', color: 0 }] }] })); }} />
      : <div className="db-scroll">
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
            {rows.map(r => (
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
      </div>}
      {view === 'table' && data.rows.length > 0 && rows.length === 0 && <div className="db-none">No rows match the current filters.</div>}
      <div className="dbfoot">
        <button className="btn ghost" onClick={() => commit(d => ({ ...d, rows: [...d.rows, { id: uid(), cells: {} }] }))}><Icon name="plus" size={15} />New row</button>
        <span className="spacer" />
        <button className="btn ghost danger" onClick={() => props.deleteNode()}><Icon name="trash" size={15} />Delete database</button>
      </div>
      {editRow && data.rows.some(r => r.id === editRow) && <RowEditor data={data} row={data.rows.find(r => r.id === editRow)!} setCell={setCell} onClose={() => setEditRow(null)}
        onDelete={() => { setEditRow(null); commit(d => ({ ...d, rows: d.rows.filter(x => x.id !== editRow) })); }} />}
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
        <div key={t.value} className={'mopt' + (col.type === t.value ? ' on' : '')} onClick={() => { if (name !== col.name) rename(name); if (t.value !== col.type) retype(t.value); }}>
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

/* ---------- toolbar: view, filter, sort ---------- */
function DbToolbar({ data, patch }: { data: DbData; patch: (p: Partial<DbData>) => void }) {
  const [panel, setPanel] = useState<{ kind: 'filter' | 'sort'; el: HTMLElement } | null>(null);
  const view = data.view ?? 'table';
  const nf = (data.filters ?? []).length;
  const selectCols = data.columns.filter(c => c.type === 'select');
  const group = selectCols.find(c => c.id === data.groupBy) ?? selectCols[0];
  return (
    <div className="dbbar">
      <div className="seg" style={{ margin: 0 }}>
        <button className={view === 'table' ? 'on' : ''} onClick={() => patch({ view: 'table' })}>Table</button>
        <button className={view === 'board' ? 'on' : ''} onClick={() => patch({ view: 'board' })}>Board</button>
      </div>
      <span className="spacer" />
      {view === 'board' && group && <><span className="muted small">Group by</span>
        <Select value={group.id} options={selectCols.map(c => ({ value: c.id, label: c.name || 'Untitled' }))} onChange={v => patch({ groupBy: v })} /></>}
      <button className={'btn ghost' + (nf ? ' accent' : '')} onClick={e => setPanel({ kind: 'filter', el: e.currentTarget })}>Filter{nf ? ` · ${nf}` : ''}</button>
      <button className={'btn ghost' + (data.sort ? ' accent' : '')} onClick={e => setPanel({ kind: 'sort', el: e.currentTarget })}>Sort{data.sort ? ' · 1' : ''}</button>
      {panel && <Popover anchor={panel.el} onClose={() => setPanel(null)}>
        {panel.kind === 'filter' ? <FilterPanel data={data} patch={patch} /> : <SortPanel data={data} patch={patch} />}
      </Popover>}
    </div>
  );
}

function FilterPanel({ data, patch }: { data: DbData; patch: (p: Partial<DbData>) => void }) {
  const filters = data.filters ?? [];
  const set = (f: Filter[]) => patch({ filters: f });
  const upd = (id: string, ch: Partial<Filter>) => set(filters.map(f => (f.id === id ? { ...f, ...ch } : f)));
  const colOpts = data.columns.map(c => ({ value: c.id, label: c.name || 'Untitled' }));
  return (
    <div className="fpanel">
      {filters.length === 0 && <div className="none pad">No filters yet. Add one to show only matching rows.</div>}
      {filters.map(f => {
        const col = data.columns.find(c => c.id === f.col) ?? data.columns[0];
        const ops = opsFor(col.type), def = ops.find(o => o.value === f.op) ?? ops[0];
        return (
          <div key={f.id} className="frow2">
            <Select value={col.id} options={colOpts} onChange={v => { const c = data.columns.find(x => x.id === v)!; upd(f.id, { col: v, op: opsFor(c.type)[0].value, value: '' }); }} />
            <Select value={def.value} options={ops.map(o => ({ value: o.value, label: o.label }))} onChange={v => upd(f.id, { op: v })} />
            {def.needsValue && (col.type === 'select' || col.type === 'multiselect'
              ? <Select value={f.value ?? ''} placeholder="Choose…" options={(col.options ?? []).map(o => ({ value: o.id, label: o.label }))} onChange={v => upd(f.id, { value: v })} />
              : col.type === 'date' ? <DatePicker value={f.value ?? ''} clearable={false} placeholder="Pick a date" onChange={v => upd(f.id, { value: v })} />
              : <TextCell kind={col.type === 'number' ? 'number' : 'text'} value={f.value ?? ''} onChange={v => upd(f.id, { value: v })} />)}
            <button className="x on" title="Remove filter" onClick={() => set(filters.filter(x => x.id !== f.id))}><Icon name="x" size={14} /></button>
          </div>);
      })}
      <div className="fp-foot">
        <button className="btn ghost" disabled={!data.columns.length} onClick={() => { const c = data.columns[0]; set([...filters, { id: uid(), col: c.id, op: opsFor(c.type)[0].value, value: '' }]); }}><Icon name="plus" size={14} />Add filter</button>
        {filters.length > 0 && <button className="btn ghost danger" onClick={() => set([])}>Clear all</button>}
      </div>
    </div>
  );
}

function SortPanel({ data, patch }: { data: DbData; patch: (p: Partial<DbData>) => void }) {
  const s = data.sort;
  return (
    <div className="fpanel sortp">
      <div className="frow2">
        <Select value={s?.col ?? ''} options={[{ value: '', label: 'No sorting' }, ...data.columns.map(c => ({ value: c.id, label: c.name || 'Untitled' }))]}
          onChange={v => patch({ sort: v ? { col: v, dir: s?.dir ?? 'asc' } : undefined })} />
        <Select value={s?.dir ?? 'asc'} disabled={!s} options={[{ value: 'asc', label: 'Ascending' }, { value: 'desc', label: 'Descending' }]}
          onChange={v => s && patch({ sort: { ...s, dir: v as 'asc' | 'desc' } })} />
      </div>
      <div className="muted small pad" style={{ paddingTop: 4 }}>Rows without a value always go last.</div>
    </div>
  );
}

/* ---------- board view ---------- */
function Board({ data, rows, setCell, openRow, newCard, addStatus }: { data: DbData; rows: Row[]; setCell: (rowId: string, col: Col, v: any) => void; openRow: (id: string) => void; newCard: (cells: Record<string, any>) => void; addStatus: () => void }) {
  const selectCols = data.columns.filter(c => c.type === 'select');
  const col = selectCols.find(c => c.id === data.groupBy) ?? selectCols[0];
  const [over, setOver] = useState<string | null>(null);
  if (!col) return (
    <div className="board-empty">
      <p>A board groups cards into columns by a <b>Select</b> property, such as Status.</p>
      <button className="btn primary" onClick={addStatus}><Icon name="plus" size={15} />Add a Status column</button>
    </div>);
  const titleCol = data.columns.find(c => c.id !== col.id);
  const lanes: { key: string; label: string; color: number }[] = [...(col.options ?? []).map(o => ({ key: o.id, label: o.label, color: o.color }))];
  const loose = rows.filter(r => !(col.options ?? []).some(o => o.id === r.cells[col.id]));
  if (loose.length) lanes.unshift({ key: '', label: 'No value', color: 5 });
  return (
    <div className="kanban">
      {lanes.map(l => {
        const cards = rows.filter(r => (l.key === '' ? !(col.options ?? []).some(o => o.id === r.cells[col.id]) : r.cells[col.id] === l.key));
        return (
          <div key={l.key || 'none'} className={'lane' + (over === l.key ? ' over' : '')}
            onDragOver={e => { e.preventDefault(); setOver(l.key); }} onDragLeave={() => setOver(null)}
            onDrop={e => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData('text/plain'); if (id) setCell(id, col, l.key); }}>
            <div className="lane-h"><span className={'otag c' + l.color}>{l.label}</span><span className="muted small">{cards.length}</span></div>
            {cards.map(r => (
              <div key={r.id} className={'kcard' + (r.struck ? ' struck' : '')} draggable onDragStart={e => e.dataTransfer.setData('text/plain', r.id)} onClick={() => openRow(r.id)}>
                <div className="kt">{(titleCol && cellText(r.cells[titleCol.id], titleCol)) || 'Untitled'}</div>
                <div className="kmeta">
                  {data.columns.filter(c => c.id !== col.id && c.id !== titleCol?.id && cellText(r.cells[c.id], c)).slice(0, 3).map(c => (
                    (c.type === 'select' || c.type === 'multiselect')
                      ? <span key={c.id} className="kline">{(Array.isArray(r.cells[c.id]) ? r.cells[c.id] : [r.cells[c.id]]).map((id: string) => c.options?.find(o => o.id === id)).filter(Boolean).map((o: Choice) => <span key={o.id} className={'otag c' + o.color}>{o.label}</span>)}</span>
                      : <span key={c.id} className="kline muted">{c.name}: {cellText(r.cells[c.id], c)}</span>))}
                </div>
              </div>))}
            <button className="btn ghost lane-add" onClick={() => newCard({ [col.id]: l.key })}><Icon name="plus" size={14} />New</button>
          </div>);
      })}
    </div>
  );
}

/** Edit every property of one row (used from board cards). */
function RowEditor({ data, row, setCell, onDelete, onClose }: { data: DbData; row: Row; setCell: (rowId: string, col: Col, v: any, o?: Choice[]) => void; onDelete: () => void; onClose: () => void }) {
  return createPortal(
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal form rowedit" onMouseDown={e => e.stopPropagation()}>
        <h3>Edit row</h3>
        {data.columns.map(c => (
          <div key={c.id} className="frow"><span>{c.name || 'Untitled'}</span>
            <div className="rowedit-cell"><Cell col={c} value={row.cells[c.id]} onChange={(v, o) => setCell(row.id, c, v, o)} /></div></div>))}
        <div className="addrow">
          <button className="btn danger" onClick={onDelete}>Delete row</button>
          <span className="spacer" />
          <button className="btn primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>, document.body);
}
