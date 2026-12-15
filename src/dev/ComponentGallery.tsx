import { useState } from 'react';
import { Inbox, Pencil, Trash2 } from 'lucide-react';
import { Header } from '../components/layout/Header';
import { Breadcrumb } from '../components/common/Breadcrumb';
import { Button } from '../components/common/Button';
import { IconButton } from '../components/common/IconButton';
import { Input } from '../components/common/Input';
import { Select } from '../components/common/Select';
import { Textarea } from '../components/common/Textarea';
import { Modal } from '../components/common/Modal';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { Badge } from '../components/common/Badge';
import { EmptyState } from '../components/common/EmptyState';
import { ErrorBanner, LoadError } from '../components/common/ErrorBanner';
import { Pagination } from '../components/common/Pagination';

/**
 * The shared components in the states the browser checks and screenshots need, with
 * invented text only. Development builds only (App.tsx): a production build leaves it
 * out. Open /dev/components while signed in to the local app.
 */
export default function ComponentGallery() {
  const [dialog, setDialog] = useState<'confirm' | 'long-confirm' | 'form' | 'review' | null>(null);
  const [page, setPage] = useState(0);
  const [clicks, setClicks] = useState(0);
  const close = () => setDialog(null);
  const long = 'Archiving hides this record from lists, reports and searches. '.repeat(30).trim();
  return (
    <div>
      <Header title="Component gallery" subtitle="Shared components with invented data, for checks and screenshots" />
      <Breadcrumb crumbs={[{ label: 'Settings', href: '/settings' }, { label: 'Component gallery' }]} />
      <div className="space-y-10 p-4 sm:p-8">
        <section aria-labelledby="g-buttons" data-gallery="buttons" className="space-y-3">
          <h2 id="g-buttons" className="text-lg font-semibold">Buttons</h2>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm">Compact</Button>
            <Button>Standard</Button>
            <Button size="lg">Large</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="ghost">Cancel</Button>
            <Button variant="destructive">Archive 2 activities</Button>
            <Button disabled>Disabled</Button>
            <Button loading pendingLabel="Saving…" onClick={() => setClicks((n) => n + 1)}>Save</Button>
            <IconButton icon={<Pencil size={16} />} label="Edit Test School" />
            <IconButton icon={<Trash2 size={16} />} label="Archive Test School" tone="danger" />
          </div>
          <p data-gallery="clicks">Pending clicks: {clicks}</p>
        </section>

        <section aria-labelledby="g-fields" data-gallery="fields" className="max-w-xl space-y-4">
          <h2 id="g-fields" className="text-lg font-semibold">Fields</h2>
          <Input label="Contact name" placeholder="e.g. Test Person" />
          <Input label="Email" type="email" required error="Enter an email address, like person@example.test" />
          <Input label="Notes field" />
          <Input label="Notes field" helpText="A second field with the same label" />
          <Select label="Grade band" options={[{ value: '9-12', label: '9–12' }, { value: '6-8', label: '6–8' }]} placeholder="Choose a band" error="Choose a grade band" />
          <Textarea label="Notes" placeholder="What was discussed, and any next step" />
          <Textarea label="Summary" error="Add a short summary" />
        </section>

        <section aria-labelledby="g-dialogs" data-gallery="dialogs" className="space-y-3">
          <h2 id="g-dialogs" className="text-lg font-semibold">Dialogs</h2>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => setDialog('confirm')}>Open confirm</Button>
            <Button variant="secondary" onClick={() => setDialog('long-confirm')}>Open long confirm</Button>
            <Button variant="secondary" onClick={() => setDialog('form')}>Open form dialog</Button>
            <Button variant="secondary" onClick={() => setDialog('review')}>Open review dialog</Button>
          </div>
          <ConfirmDialog open={dialog === 'confirm'} onClose={close} onConfirm={close} title="Archive Test School?" message="It leaves lists and reports. You can restore it from Archived." confirmLabel="Archive school" />
          <ConfirmDialog open={dialog === 'long-confirm'} onClose={close} onConfirm={close} title="Archive 2 activities?" message={long} confirmLabel="Archive 2 activities" />
          <Modal open={dialog === 'form'} onClose={close} title="Edit Test School">
            <div className="space-y-4">
              <Input label="School name" defaultValue="Test School" />
              <Input label="Phone" placeholder="e.g. 618-555-0100" />
            </div>
          </Modal>
          <Modal open={dialog === 'review'} onClose={close} title="Review 12 rows" size="xl">
            <p>Twelve invented rows would be listed here.</p>
          </Modal>
        </section>

        <section aria-labelledby="g-badges" data-gallery="badges" className="space-y-3">
          <h2 id="g-badges" className="text-lg font-semibold">Badges and status</h2>
          <div className="flex flex-wrap items-center gap-3">
            <Badge>Inactive</Badge>
            <Badge variant="success">Verified</Badge>
            <Badge variant="warning">Unverified</Badge>
            <Badge variant="error">Failed</Badge>
            <Badge variant="info">Upcoming</Badge>
            <Badge wrap>Director of College and Career Readiness</Badge>
          </div>
        </section>

        <section aria-labelledby="g-pagination" data-gallery="pagination" className="space-y-3">
          <h2 id="g-pagination" className="text-lg font-semibold">Pagination</h2>
          <Pagination pageIndex={page} pageSize={25} total={1824} onPageChange={setPage} onPageSizeChange={() => undefined} noun="schools" />
        </section>

        <section aria-labelledby="g-feedback" data-gallery="feedback" className="space-y-3">
          <h2 id="g-feedback" className="text-lg font-semibold">Empty and error states</h2>
          <div data-gallery="empty" className="rounded-xl border border-neutral-200 bg-white">
            <EmptyState icon={<Inbox size={32} />} title="No contacts yet" description="Add the first contact, or import a staff directory." action={<Button>Add contact</Button>} />
          </div>
          <div data-gallery="error" className="rounded-xl border border-neutral-200 bg-white">
            <ErrorBanner title="Schools didn't load" message={`The server didn't answer. ${'Check the connection and try again. '.repeat(16)}`} onRetry={() => undefined} />
          </div>
          <LoadError title="The imports' file names couldn't be loaded" message="The server didn't answer." onRetry={() => undefined} />
        </section>
      </div>
    </div>
  );
}
