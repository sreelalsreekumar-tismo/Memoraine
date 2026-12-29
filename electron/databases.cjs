/**
 * The databases inside pages (tables with typed columns), for the Memoraine MCP tools: read them with column names and labels instead of ids, and change them.
 * A database is <div data-database data-db="JSON"></div>; the JSON is what src/components/Database.tsx works with: { columns, rows, view, groupBy, sort, filters }.
 */
const TYPES = ['text', 'number', 'select', 'multiselect', 'date', 'checkbox', 'url'];
const EMPTY = ['empty', 'notempty'];
/** The filters of each column type; the ones without a value are in NO_VALUE. */
const OPS = { text: ['contains', 'equals', ...EMPTY], url: ['contains', 'equals', ...EMPTY], number: ['eq', 'neq', 'gt', 'lt', 'gte', 'lte', ...EMPTY], select: ['is', 'isnot', ...EMPTY], multiselect: ['is', 'isnot', ...EMPTY], date: ['on', 'before', 'after', ...EMPTY], checkbox: ['checked', 'unchecked'] };
const NO_VALUE = [...EMPTY, 'checked', 'unchecked'];
const uid = () => Math.random().toString(36).slice(2, 9);
const decode = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, '\u00a0').replace(/&amp;/g, '&');
const encode = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const low = s => String(s ?? '').trim().toLowerCase();

const DIV = /<div((?:\s+[\w-]+(?:="[^"]*")?)*)\s*><\/div>/g; // a quoted value may hold a ">"
const htmlOf = d => `<div data-database="" data-db="${encode(JSON.stringify(d))}"></div>`;
/** Every database on the page, in order: { start, end, data }. */
function findAll(html) {
  const out = [];
  for (const m of String(html).matchAll(DIV)) {
    if (!/\sdata-database\b/.test(m[1])) continue;
    let data = null; try { data = JSON.parse(decode(/\sdata-db="([^"]*)"/.exec(m[1])?.[1] ?? '')); } catch { /* damaged: shown as empty, as the app does */ }
    out.push({ start: m.index, end: m.index + m[0].length, data: Array.isArray(data?.columns) && Array.isArray(data?.rows) ? data : { columns: [], rows: [] } });
  }
  return out;
}

const labelOf = (col, id) => col.options?.find(o => o.id === id)?.label;
/** A cell as Claude sees it: labels instead of option ids, true/false for a checkbox, null when empty. */
function valueOut(col, v) {
  if (col.type === 'checkbox') return !!v;
  if (col.type === 'multiselect') return (Array.isArray(v) ? v : []).map(id => labelOf(col, id)).filter(Boolean);
  if (col.type === 'select') return labelOf(col, v) ?? null;
  return v == null || v === '' ? null : v;
}
const text = (col, v) => { const x = valueOut(col, v); return x === null ? '' : Array.isArray(x) ? x.join(', ') : x === true ? '✓' : x === false ? '' : String(x); };
/** The database as lines of text, for reading and searching. */
const toText = d => [d.columns.map(c => c.name).join(' | '), ...d.rows.map(r => d.columns.map(c => text(c, r.cells?.[c.id])).join(' | '))].join('\n');

/** A column by its id or name. Two columns with the same name have to be told apart by id. */
function column(d, key) {
  const byId = d.columns.find(c => c.id === key); if (byId) return byId;
  const hits = d.columns.filter(c => low(c.name) === low(key));
  if (hits.length === 1) return hits[0];
  throw new Error(hits.length ? `There are ${hits.length} columns called "${key}"; use the column id` : `No column called "${key}" (the columns are ${d.columns.map(c => c.name || c.id).join(', ') || 'none yet'})`);
}
/** The id of a choice of a select column, made when it is not there yet. */
function choice(col, label) {
  const l = String(label).trim(); if (!l) return null;
  col.options ??= [];
  let o = col.options.find(x => low(x.label) === low(l)); if (!o) col.options.push(o = { id: uid(), label: l, color: col.options.length % 6 });
  return o.id;
}
const realDate = s => { const m = /^(\d{4})-(\d{2})-(\d{2})(T\d{2}:\d{2})?$/.exec(s); if (!m) return false; const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3])); return d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3]; };
/** What Claude gives for a cell, as it is stored. */
function valueIn(col, v) {
  if (col.type === 'checkbox') { if (v !== null && typeof v !== 'boolean') throw new Error(`"${col.name}" is a checkbox: give true or false`); return !!v; }
  if (col.type === 'multiselect') return [...new Set((Array.isArray(v) ? v : v == null || v === '' ? [] : [v]).map(x => choice(col, x)).filter(Boolean))];
  if (v == null || v === '') return '';
  if (typeof v === 'object') throw new Error(`"${col.name}" takes one value`);
  if (col.type === 'select') return choice(col, v) ?? '';
  if (col.type === 'number' && !Number.isFinite(Number(v))) throw new Error(`"${col.name}" is a number column, got "${v}"`);
  if (col.type === 'date' && !realDate(String(v))) throw new Error(`"${col.name}" is a date column: give YYYY-MM-DD, got "${v}"`);
  return String(v);
}
const setCells = (d, row, cells) => { for (const [k, v] of Object.entries(cells ?? {})) { const c = column(d, k); row.cells[c.id] = valueIn(c, v); } };

/** Another type for a column. Values that do not fit are emptied, as in the app; returns how many. */
function retype(d, col, type) {
  if (!TYPES.includes(type)) throw new Error(`type must be ${TYPES.join(', ')}`);
  if (type === col.type) return 0;
  const from = { ...col }, to = { ...col, type }; let lost = 0;
  if (!['select', 'multiselect'].includes(type)) delete to.options; else if (!['select', 'multiselect'].includes(from.type)) to.options = [];
  for (const r of d.rows) {
    const old = valueOut(from, r.cells[col.id]), empty = old === null || old === false || (Array.isArray(old) && !old.length);
    if (type === 'multiselect' && Array.isArray(old)) continue;
    const next = type === 'checkbox' ? old === true : type === 'multiselect' ? (empty || old === true ? null : old) : Array.isArray(old) ? (type === 'select' ? old[0] ?? null : old.join(', ')) : old === true || old === false ? (old && type === 'text' ? '✓' : null) : old;
    try { r.cells[col.id] = valueIn(to, next); } catch { r.cells[col.id] = valueIn(to, null); }
    if (!empty && (valueOut(to, r.cells[col.id]) === null || valueOut(to, r.cells[col.id]) === false || (Array.isArray(old) && type === 'select' && old.length > 1))) lost++;
  }
  Object.assign(col, to); if (!to.options) delete col.options;
  d.filters = (d.filters ?? []).filter(f => f.col !== col.id); if (d.groupBy === col.id && type !== 'select') delete d.groupBy; // they belong to the old type
  return lost;
}
function addColumn(d, { name, type = 'text', options }) {
  if (!String(name ?? '').trim()) throw new Error('A column needs a name');
  if (!TYPES.includes(type)) throw new Error(`type must be ${TYPES.join(', ')}`);
  if (d.columns.some(c => low(c.name) === low(name))) throw new Error(`There is already a column called "${name}"`);
  const col = { id: uid(), name: String(name).trim(), type }; if (type === 'select' || type === 'multiselect') { col.options = []; for (const o of options ?? []) choice(col, o); }
  d.columns.push(col); return col;
}

/** Change `d`. Everything is checked while it is applied; the caller saves nothing when this throws. */
function apply(d, f) {
  let emptied = 0; const added = [], row = id => { const r = d.rows.find(x => x.id === id); if (!r) throw new Error(`No row with id "${id}" (read the ids with get_databases)`); return r; };
  for (const c of f.add_columns ?? []) addColumn(d, c);
  for (const u of f.update_columns ?? []) {
    const c = column(d, u.column);
    if (u.type !== undefined) emptied += retype(d, c, u.type);
    if (u.name !== undefined) { if (!String(u.name).trim()) throw new Error('A column needs a name'); if (d.columns.some(x => x !== c && low(x.name) === low(u.name))) throw new Error(`There is already a column called "${u.name}"`); c.name = String(u.name).trim(); }
    if (u.options) { if (!['select', 'multiselect'].includes(c.type)) throw new Error(`"${c.name}" has no choices: it is a ${c.type} column`); for (const o of u.options) choice(c, o); }
  }
  for (const u of f.update_rows ?? []) { const r = row(u.id); r.cells ??= {}; setCells(d, r, u.cells); if (u.struck !== undefined) { if (u.struck) r.struck = true; else delete r.struck; } }
  for (const cells of f.add_rows ?? []) { const r = { id: uid(), cells: {} }; setCells(d, r, cells); d.rows.push(r); added.push(r.id); }
  for (const id of f.delete_rows ?? []) { row(id); d.rows = d.rows.filter(r => r.id !== id); }
  for (const key of f.delete_columns ?? []) {
    const c = column(d, key); if (d.columns.length === 1) throw new Error('A database keeps at least one column; to remove the whole database use delete_block');
    d.columns = d.columns.filter(x => x !== c); for (const r of d.rows) delete r.cells?.[c.id];
    if (d.groupBy === c.id) delete d.groupBy; if (d.sort?.col === c.id) delete d.sort; if (d.filters) d.filters = d.filters.filter(x => x.col !== c.id);
  }
  if (f.group_by !== undefined) { if (f.group_by === null) delete d.groupBy; else { const c = column(d, f.group_by); if (c.type !== 'select') throw new Error('A board is grouped by a select column'); d.groupBy = c.id; } }
  if (f.view !== undefined) { if (!['table', 'board'].includes(f.view)) throw new Error('view must be table or board'); if (f.view === 'board' && !d.columns.some(c => c.type === 'select')) throw new Error('A board needs a select column (such as Status)'); d.view = f.view; }
  if (f.sort !== undefined) { if (f.sort === null) delete d.sort; else d.sort = { col: column(d, f.sort.column).id, dir: f.sort.direction === 'desc' ? 'desc' : 'asc' }; }
  if (f.filters !== undefined) d.filters = (f.filters ?? []).map(x => {
    const c = column(d, x.column); if (!OPS[c.type].includes(x.op)) throw new Error(`A filter on "${c.name}" (${c.type}) can be ${OPS[c.type].join(', ')}`);
    if (NO_VALUE.includes(x.op)) return { id: uid(), col: c.id, op: x.op, value: '' };
    if (x.value == null || x.value === '') throw new Error(`The filter on "${c.name}" needs a value`);
    if (c.type === 'select' || c.type === 'multiselect') { const o = c.options?.find(q => low(q.label) === low(x.value)); if (!o) throw new Error(`"${c.name}" has no choice "${x.value}"`); return { id: uid(), col: c.id, op: x.op, value: o.id }; }
    return { id: uid(), col: c.id, op: x.op, value: valueIn(c, x.value) };
  });
  return { added, emptied };
}
const keyFor = (d, c) => (c.name && d.columns.filter(x => low(x.name) === low(c.name)).length === 1 ? c.name : c.id);
/** The database with names and labels instead of ids. Rows keep their id: it is what update_database takes. All rows are listed, also the ones a filter hides in the app. */
function describe(d) {
  const name = id => { const c = d.columns.find(x => x.id === id); return c ? keyFor(d, c) : undefined; };
  return {
    view: d.view ?? 'table', group_by: d.groupBy ? name(d.groupBy) : undefined, sort: d.sort ? { column: name(d.sort.col), direction: d.sort.dir } : undefined,
    filters: d.filters?.length ? d.filters.map(f => { const c = d.columns.find(x => x.id === f.col); return { column: name(f.col), op: f.op, value: NO_VALUE.includes(f.op) ? undefined : c && labelOf(c, f.value) || f.value }; }) : undefined,
    columns: d.columns.map(c => ({ id: c.id, name: c.name, type: c.type, options: c.options?.map(o => o.label) })),
    rows: d.rows.map(r => ({ id: r.id, struck: r.struck || undefined, cells: Object.fromEntries(d.columns.map(c => [keyFor(d, c), valueOut(c, r.cells?.[c.id])])) })),
  };
}
module.exports = { TYPES, OPS, findAll, htmlOf, toText, apply, describe, encode };
