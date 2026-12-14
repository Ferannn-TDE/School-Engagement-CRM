// Saving an edited event (audit A09). The event's own fields and its participating schools
// are two writes; if the schools fail (one archived meanwhile, say), the fields written
// first are put back to what they were, so an edit never half-saves. A single transaction
// for both needs a database function (RPC); until there is one, this undo.

type Row = Record<string, unknown>;

export async function saveEventEdit(o: {
  /** The event columns to change. */
  patch: Row;
  /** The current values of those columns. */
  readBefore: (columns: string[]) => Promise<Row>;
  write: (patch: Row) => Promise<void>;
  /** Saves the participating schools, or nothing when they didn't change. */
  saveSchools?: () => Promise<void>;
}): Promise<void> {
  const columns = Object.keys(o.patch);
  const before = columns.length && o.saveSchools ? await o.readBefore(columns) : null;
  if (columns.length) await o.write(o.patch);
  if (!o.saveSchools) return;
  try {
    await o.saveSchools();
  } catch (err) {
    if (before) {
      try {
        await o.write(before);
      } catch (undoErr) {
        console.error('Putting the event back failed:', undoErr);
        throw Object.assign(new Error('The schools couldn’t be saved, and the event’s other changes couldn’t be undone. Reload and check the event.'), { cause: err });
      }
    }
    throw err;
  }
}
