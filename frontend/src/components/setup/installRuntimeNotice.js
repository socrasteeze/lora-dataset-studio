// An install receipt describes what was repaired, not whether CUDA can compute.
export function installRuntimeNotice(notice) {
  if (!notice?.managed_installed || !['scoring', 'semantic'].includes(notice.profile)) return null
  const external = !notice.uses_managed
  const importFailed = notice.selected_imports_ok === false
  const selectionFailed = notice.selection_failed === true
  return {
    profile: notice.profile,
    managedPython: notice.managed_python,
    effectivePython: notice.effective_python,
    warn: external || selectionFailed,
    title: 'Managed Environment Ready',
    detail: selectionFailed
      ? 'Repair complete. Select the managed Python manually.'
      : external
        ? `The selected external Python is unchanged.${importFailed ? ' Its import check failed.' : ''} Select managed Python to switch.`
        : 'Managed Python imports passed. Calculation not tested.',
    validation: external && !selectionFailed
      ? importFailed
        ? 'The managed Python passed its import check. No calculation was tested.'
        : 'Both Python environments passed their import checks. No calculation was tested.'
      : '',
    errorIsSelection: external && importFailed && !selectionFailed,
  }
}

export function installCompletion(state, notice) {
  const result = installRuntimeNotice(notice)
  if (state === 'success') {
    return result
      ? { tone: result.warn ? 'info' : 'success', message: result.warn
        ? 'Managed environment repaired. The selected external Python is unchanged.'
        : 'Managed environment installed. Imports checked. Calculation not tested.' }
      : { tone: 'success', message: 'Installed.' }
  }
  if (state === 'error') {
    return result?.errorIsSelection
      ? { tone: 'error', message: 'Managed environment repaired. External imports failed. Choose a Python.' }
      : { tone: 'error', message: 'Install failed. Try again.' }
  }
  return null
}
