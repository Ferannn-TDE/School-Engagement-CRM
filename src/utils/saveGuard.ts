// One save at a time, and success only after the database said so (audit A08).
// `save` resolves to true when saved (false or a throw: not saved, the error already
// shown); `onSaved` runs only then. A call while a save is running is ignored, so a
// double click or a second Enter can't send the same write twice.

export type SaveGuard = (save: () => Promise<boolean>, onSaved: () => void) => Promise<boolean>;

export function createSaveGuard(): SaveGuard {
  let busy = false;
  return async (save, onSaved) => {
    if (busy) return false;
    busy = true;
    try {
      const ok = await save().catch(() => false);
      if (ok) onSaved();
      return ok;
    } finally {
      busy = false;
    }
  };
}
