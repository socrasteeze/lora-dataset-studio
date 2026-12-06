import { useId } from 'react';
import { Select } from '../common/Controls.jsx';
import { PASS_SCOPE_OPTIONS, passScopeCount, passScopeLineLabel } from '../bank/bankPassScope.js';

/** Shared status and selection choices for Bank and Dataset passes. */
export default function PassScopeChoices({
  payload, passId, scope, redo = false, onScope,
  selectionSize = 0, selection = { ok: true }, useSelection, onUseSelection,
  rows = PASS_SCOPE_OPTIONS, disabled = false, columns = '', compact = false,
}) {
  const name = useId();
  const selected = selectionSize > 0 && selection.ok && useSelection;
  if (selectionSize === 0 && rows.length === 0) return null;

  if (compact) {
    return <label className="flex min-w-0 items-center gap-2 text-xs text-content-muted">
      <span>Scope</span>
      <Select className="min-w-0 flex-1" value={selected ? 'selection' : scope} disabled={disabled}
        onChange={(e) => {
          const value = e.target.value;
          onUseSelection(value === 'selection');
          if (value !== 'selection') onScope(value);
        }}>
        {selectionSize > 0 && (
          <option value="selection" disabled={!selection.ok}>Selection (up to {selectionSize})</option>
        )}
        {rows.map((row) => {
          const count = passScopeCount(payload, passId, row.id, redo);
          if (count === 0 && (selected || scope !== row.id)) return null;
          const label = row.id === 'all' ? 'All Images' : row.id === '' ? 'Kept + Undecided'
            : row.short.charAt(0).toUpperCase() + row.short.slice(1);
          return <option key={row.id} value={row.id} disabled={row.ok === false}>
            {label}{count !== null && ` (${count})`}
          </option>;
        })}
      </Select>
    </label>;
  }

  return <div className={`grid gap-2 ${columns}`}>
    {selectionSize > 0 && (
      <label title={selection.ok ? 'Only eligible images in the selection will run.' : selection.reason}
        className={`flex min-h-10 items-center gap-2 rounded-md border border-border p-2 text-sm ${selection.ok ? 'bg-surface-raised' : 'opacity-70'}`}>
        <input type="radio" name={name} checked={!!selected}
          disabled={disabled || !selection.ok} onChange={() => onUseSelection(true)} />
        <span className="min-w-0 font-medium text-content">Your selection · up to {selectionSize}</span>
      </label>
    )}
    {rows.map((row) => (
      <label key={row.id || 'default'} title={row.ok === false ? row.reason : undefined}
        className={`flex min-h-10 items-center gap-2 rounded-md border border-border p-2 text-sm ${row.ok !== false ? 'bg-surface-raised' : 'opacity-70'}`}>
        <input type="radio" name={name} checked={!selected && scope === row.id}
          disabled={disabled || row.ok === false}
          onChange={() => { onUseSelection(false); onScope(row.id); }} />
        <span className="min-w-0 font-medium text-content">{passScopeLineLabel(payload, passId, row.id, redo)}</span>
      </label>
    ))}
  </div>;
}
