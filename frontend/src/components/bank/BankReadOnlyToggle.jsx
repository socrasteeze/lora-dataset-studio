import { HelpBadge } from '../../help/HelpMode'
import { Button } from '../common/Controls.jsx'

const PRESSED_CLASS = 'border-primary/60 bg-primary/15 text-content'

/** An on/off button, the same pressed look as the import form's Subfolders. */
export default function BankReadOnlyToggle({
  checked, onChange, disabled = false, size = 'md', className = '', compact = false,
  title = 'Protect source files from deletion and new imports. Triage, captions, edits to working copies and promotion still work.',
}) {
  return (
    <div className={`flex shrink-0 items-center gap-1 ${className}`}>
      <Button size={size} aria-pressed={checked} disabled={disabled}
        onClick={() => onChange(!checked)}
        title={title}
        className={`${compact ? 'w-full !px-1' : ''} ${checked ? PRESSED_CLASS : ''}`}>
        {compact ? 'Read-only' : 'Read-only Source'}
      </Button>
      {!compact && <HelpBadge topic="bank-read-only" />}
    </div>
  )
}

export function BankArchivedToggle({ checked, onChange, disabled }) {
  return (
    <Button aria-pressed={checked} disabled={disabled} onClick={() => onChange(!checked)}
      className={`w-full !px-1 ${checked ? PRESSED_CLASS : ''}`}>
      {checked ? 'Archived' : 'Archive'}
    </Button>
  )
}
