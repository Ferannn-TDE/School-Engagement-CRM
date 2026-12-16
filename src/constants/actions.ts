/**
 * The app's action names: one name per action, sentence case, verb then object
 * (design-system.md, "Copy"). Buttons, menu items, dialog titles and confirm buttons
 * take their words from here, so the same action reads the same on every page.
 *
 * "Contact" means a person. Outreach with a school is an activity: "Log activity",
 * "Activity history", "Archive activity".
 *
 * npm run verify:copy fails if an old name comes back anywhere in src/.
 */
export const ACTIONS = {
  // Outreach
  logActivity: 'Log activity',
  archiveActivity: 'Archive activity',

  // Adding
  addSchool: 'Add school',
  addContact: 'Add contact',
  createEvent: 'Create event',
  addProgram: 'Add STEM program',

  // Editing: the dialog title names the record; its save button says "Save changes".
  edit: 'Edit',
  editSchool: 'Edit school',
  editContact: 'Edit contact',
  editEvent: 'Edit event',
  saveChanges: 'Save changes',
  cancel: 'Cancel',

  // Archiving and bringing back (nothing is deleted).
  archive: 'Archive',
  archiveSchool: 'Archive school',
  archiveContact: 'Archive contact',
  archiveEvent: 'Archive event',
  archiveProgram: 'Archive STEM program',
  restore: 'Restore',
  rollBack: 'Roll back',

  // Verification
  verify: 'Verify',
  verifyAll: 'Verify all',
  unverify: 'Unverify',

  // Lists and pages
  clearFilters: 'Clear filters',
  importData: 'Import data',
  generateLists: 'Generate lists',
  viewDetails: 'View details',
  copyEmails: 'Copy emails',
  downloadCsv: 'Download CSV',
  downloadLabels: 'Download labels',
} as const;

export type ActionName = (typeof ACTIONS)[keyof typeof ACTIONS];
