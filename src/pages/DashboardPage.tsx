import { useMemo } from 'react';
import { useToday } from '../hooks/useToday';
import { dashboardFigures } from '../utils/dashboard';
import { eventDateText } from '../utils/eventTime';
import { useNavigate, Link } from 'react-router-dom';
import {
  School, Users, Calendar, TrendingUp, Upload, ArrowRight,
  List, Activity, Plus,
} from 'lucide-react';
import { Header } from '../components/layout/Header';
import { MetricCard, Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { useAppContext } from '../context/useAppContext';
import { eventSourceLabel } from '../utils/events';
import { useRole } from '../context/useRole';
import { ACTIONS } from '../constants/actions';
import { formatCount } from '../utils/numbers';

const QUICK_ACTIONS = [
  { label: ACTIONS.importData, description: 'Bulk import from CSV or Excel', icon: Upload, path: '/import', edits: true },
  { label: ACTIONS.createEvent, description: 'Log a new outreach event', icon: Calendar, path: '/events', edits: true },
  { label: ACTIONS.logActivity, description: 'Browse schools to record activity', icon: Activity, path: '/schools', edits: true },
  { label: ACTIONS.generateLists, description: 'Build mailing or email lists', icon: List, path: '/generate', edits: false },
] as const;

export function DashboardPage() {
  const { state } = useAppContext();
  const { canEdit } = useRole();
  const navigate = useNavigate();

  const today = useToday();
  const figures = useMemo(() => dashboardFigures(state, today), [state, today]);
  const upcomingEvents = figures.nextEvents;
  const share = (n: number) => (figures.totalSchools > 0 ? Math.round((n / figures.totalSchools) * 100) : 0);
  const avgContacts = figures.totalSchools > 0 ? (figures.activeContacts / figures.totalSchools).toFixed(1) : '0.0';

  return (
    <div>
<Header
        title="Dashboard"
        subtitle="Overview of your engagement program"
        actions={
          canEdit && (
            // The page's main command (design gap D4). Like the quick action, it opens
            // Schools to pick the school; Import data stays in Quick actions.
            <Button size="sm" variant="primary" onClick={() => navigate('/schools')}>
              <Plus size={16} />
              {ACTIONS.logActivity}
            </Button>
          )
        }
      />
      <div className="p-4 sm:p-6 lg:p-8 space-y-8">

        {/* ── Metric Cards ──────────────────────────────────────────────────── */}
        <section aria-label="Key figures" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
          <MetricCard
            title="Active Schools"
            value={figures.activeSchools}
            subtitle={`of ${formatCount(figures.totalSchools)} listed`}
            icon={<School size={20} />}
            compactOnPhone
          />
          <MetricCard
            title="Active Contacts"
            value={figures.activeContacts}
            subtitle={`of ${formatCount(figures.totalContacts)} on file`}
            icon={<Users size={20} />}
            compactOnPhone
          />
          <MetricCard
            title="Upcoming Events"
            value={figures.upcomingEvents}
            subtitle={`of ${formatCount(figures.totalEvents)} events`}
            icon={<Calendar size={20} />}
            compactOnPhone
          />
          {/* Activities — CTA when empty */}
          {figures.activities12 === 0 ? (
            <Card>
              <div className="flex items-start justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-neutral-500">Activities</p>
                  <p className="mt-1 text-3xl font-bold text-neutral-800">0</p>
                  <Link
                    to="/schools"
                    className="mt-2 inline-flex items-center gap-1 text-sm text-siue-red hover:text-siue-maroon font-medium transition-colors"
                  >
                    Log your first activity <ArrowRight size={13} />
                  </Link>
                </div>
                <div className="p-3 rounded-lg bg-siue-red/10 text-siue-red shrink-0 hidden sm:block">
                  <TrendingUp size={20} />
                </div>
              </div>
            </Card>
          ) : (
            <MetricCard
              title="Activities"
              value={figures.activities12}
              subtitle={`in the past 12 months · ${formatCount(figures.activitiesAllTime)} in all`}
              icon={<TrendingUp size={20} />}
              compactOnPhone
            />
          )}
        </section>

        {/* ── Engagement Overview ───────────────────────────────────────────── */}
        <Card>
          <h3 className="text-base font-semibold text-neutral-800 mb-5">Engagement Overview</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-neutral-100">
            <div className="pb-4 sm:pb-0 sm:pr-8">
              <p className="text-xs text-neutral-500 uppercase tracking-wider mb-1">Schools with an Active Contact</p>
              <p className="text-2xl font-bold text-neutral-800">
                {figures.withContacts}
                <span className="text-base font-normal text-neutral-400">/{figures.totalSchools}</span>
              </p>
              <div className="mt-2 h-1.5 bg-neutral-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-info rounded-full transition-all duration-700"
                  style={{ width: `${share(figures.withContacts)}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-neutral-500">
                {share(figures.withContacts)}% reached
              </p>
            </div>
            <div className="py-4 sm:py-0 sm:px-8">
              <p className="text-xs text-neutral-500 uppercase tracking-wider mb-1">With Recent Activity</p>
              <p className="text-2xl font-bold text-neutral-800">
                {figures.withRecentActivity}
                <span className="text-base font-normal text-neutral-400">/{figures.totalSchools}</span>
              </p>
              <div className="mt-2 h-1.5 bg-neutral-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-success rounded-full transition-all duration-700"
                  style={{ width: `${share(figures.withRecentActivity)}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-neutral-500">
                {share(figures.withRecentActivity)}% active (6 mo)
              </p>
            </div>
            <div className="pt-4 sm:pt-0 sm:pl-8">
              <p className="text-xs text-neutral-500 uppercase tracking-wider mb-1">Avg Active Contacts / School</p>
              <p className="text-2xl font-bold text-neutral-800">{avgContacts}</p>
              <div className="mt-2 h-1.5 bg-neutral-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-siue-red rounded-full"
                  style={{ width: `${Math.min(100, parseFloat(avgContacts) * 20)}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-neutral-500">
                {formatCount(figures.activeContacts)} active contacts across {formatCount(figures.totalSchools)} schools
              </p>
            </div>
          </div>
        </Card>

        {/* ── Quick Actions + Upcoming Events ──────────────────────────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Quick Actions */}
          <Card className="h-full">
            <h3 className="text-base font-semibold text-neutral-800 mb-4">Quick Actions</h3>
            <div className="space-y-2">
              {QUICK_ACTIONS.filter((a) => canEdit || !a.edits).map(({ label, description, icon: Icon, path }) => (
                <button
                  key={path}
                  onClick={() => navigate(path)}
                  className="w-full flex items-center gap-3 p-3 rounded-lg border border-neutral-100 hover:border-siue-red/30 hover:bg-siue-red/5 transition-colors text-left group"
                >
                  <div className="p-2 rounded-lg bg-siue-red/10 text-siue-red shrink-0 group-hover:bg-siue-red group-hover:text-white transition-colors">
                    <Icon size={16} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-neutral-800">{label}</p>
                    <p className="text-xs text-neutral-500 truncate">{description}</p>
                  </div>
                  <ArrowRight size={14} className="text-neutral-300 group-hover:text-siue-red shrink-0 ml-auto transition-colors" />
                </button>
              ))}
            </div>
          </Card>

          {/* Upcoming Events */}
          <Card className="lg:col-span-2 h-full">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="text-base font-semibold text-neutral-800">Upcoming Events</h3>
              <button
                onClick={() => navigate('/events')}
                className="text-sm text-siue-red hover:text-siue-maroon font-medium flex items-center gap-1 transition-colors"
              >
                View all <ArrowRight size={14} />
              </button>
            </div>
            {upcomingEvents.length > 0 ? (
              <div className="divide-y divide-neutral-50">
                {upcomingEvents.map((event) => (
                  <div
                    key={event.id}
                    className="flex items-center justify-between py-3 gap-4"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-neutral-800 truncate">{event.name}</p>
                      <p className="text-xs text-neutral-500 truncate mt-0.5">
                        {[event.location, eventSourceLabel(event)].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <span className="w-24 shrink-0 text-right text-xs font-medium text-neutral-600 whitespace-nowrap tabular-nums">
                      {eventDateText(event)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-10 text-center">
                <Calendar size={28} className="mx-auto mb-3 text-neutral-300" />
                <p className="text-sm text-neutral-500">No upcoming events.</p>
                <button
                  onClick={() => navigate('/events')}
                  className="mt-2 text-sm text-siue-red hover:text-siue-maroon font-medium transition-colors"
                >
                  Create an event →
                </button>
              </div>
            )}
          </Card>
        </div>


      </div>
    </div>
  );
}
