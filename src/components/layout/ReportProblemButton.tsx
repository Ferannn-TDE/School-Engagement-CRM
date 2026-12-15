import { focusFirstProblem, MAX, textProblem } from '../../utils/formRules';
import { writeErrorMessage } from '../../utils/writeErrors';
import { useCallback, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Bug, CheckCircle } from 'lucide-react';
import { DialogFooter, Modal } from '../common/Modal';
import { Textarea } from '../common/Textarea';
import { Button } from '../common/Button';
import { submitBugReport } from '../../services/bugReportsService';
import { useLayout } from '../../context/useLayout';

/**
 * "Report a problem", on every page (floating from 640 px; on a phone it is in the menu,
 * so it never sits on top of a card's buttons): a short form that files a report (db/024) with
 * the page, browser, screen size and app version (submitBugReport adds them), and gives
 * the person a reference once it's saved.
 */
export function ReportProblemButton() {
  const { pathname, search } = useLocation();
  const { reportOpen: open, setReportOpen: setOpen } = useLayout();
  const [description, setDescription] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sentId, setSentId] = useState<string | null>(null);
  const page = `${pathname}${search}`;
  // Shown once Send is pressed, so an empty box isn't red before anyone types.
  const [touched, setTouched] = useState(false);
  const descriptionError = textProblem(description, 'A description', { required: true, max: MAX.report });

  // Stable while typing: Modal refocuses itself whenever onClose changes.
  const close = useCallback(() => {
    setOpen(false);
    // Keep an unsent description in case the form was closed by accident.
    if (sentId) {
      setSentId(null);
      setDescription('');
    }
    setError('');
  }, [sentId, setOpen]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!focusFirstProblem([['report-problem-text', descriptionError]])) return;
    setSending(true);
    setError('');
    try {
      setSentId(await submitBugReport(page, description.trim()));
    } catch (err) {
      console.error('submitBugReport failed:', err);
      setError(writeErrorMessage(err, 'Couldn’t send the report (your text is still here)'));
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <button
        data-print-hide
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Report a problem"
        className="fixed z-30 hidden sm:inline-flex items-center gap-2 rounded-full border border-neutral-300 bg-white px-3 py-2 text-sm font-medium text-neutral-700 shadow-md hover:border-siue-red hover:text-siue-red focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-siue-red"
        style={{
          right: 'calc(1rem + env(safe-area-inset-right, 0px))',
          bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
        }}
      >
        <Bug size={16} aria-hidden="true" />
        <span>Report a problem</span>
      </button>

      <Modal open={open} onClose={close} title={sentId ? 'Report sent' : 'Report a problem'}>
        {sentId ? (
          <div role="status" className="space-y-4">
            <p className="flex items-start gap-2 text-sm text-neutral-800">
              <CheckCircle size={18} className="text-success shrink-0 mt-0.5" />
              <span>
                Thank you. Your report was sent, and an admin will see it under Settings → Problem reports.
                Reference <strong className="font-mono">{sentId.slice(0, 8)}</strong>.
              </span>
            </p>
            <div className="flex justify-end">
              <Button onClick={close}>Close</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={send} className="space-y-4">
            <Textarea
              id="report-problem-text"
              label="What went wrong?"
              required
              rows={5}
              error={touched ? descriptionError || undefined : undefined}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What you were doing, what you expected, and what happened instead."
            />
            {error && (
              <p role="alert" className="text-sm text-error">{error}</p>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={close} disabled={sending}>Cancel</Button>
              <Button type="submit" loading={sending} pendingLabel="Sending…" disabled={sending || !description.trim()}>Send report</Button>
            </DialogFooter>
          </form>
        )}
      </Modal>
    </>
  );
}
