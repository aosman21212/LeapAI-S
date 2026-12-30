import { useContext, useEffect, useState } from 'react';
import { AlertCircle, ArrowRight, FolderOpen, LoaderCircle, RefreshCw } from 'lucide-react';
import { countOf, statuses, type Status, type Summary } from './model';
import { projectUrl } from './project-picker';
import {
  dateLocale,
  KindTile,
  kindText,
  Language,
  ProjectState,
  ResultTrack,
  StatusIcon,
  statusText,
  useText,
} from './shared';
import { call, HelpContent, HelpModal, Shell, useLanguage } from './shell';

const countsOf = (projects: Summary[]) =>
  Object.fromEntries(statuses.map((s) => [s, projects.reduce((sum, p) => sum + countOf(p, s), 0)])) as Record<
    Status,
    number
  >;

export default function Dashboard() {
  const [ar, switchLanguage] = useLanguage(),
    [help, setHelp] = useState(false),
    [projects, setProjects] = useState<Summary[] | null>(null),
    [failed, setFailed] = useState(false);
  const t = (en: string, arabic: string) => (ar ? arabic : en);
  async function load() {
    setFailed(false);
    try {
      setProjects((await call<Summary[]>('projects')).filter((p) => !p.archivedAt));
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => void load(), []);
  return (
    <Language.Provider value={ar}>
      <div className="app" dir={ar ? 'rtl' : 'ltr'} lang={ar ? 'ar' : 'en'}>
        <Shell
          page="dashboard"
          title={t('Dashboard', 'لوحة النتائج')}
          subtitle={t(
            'Overview of active QA test runs and scenario coverage across projects',
            'نظرة عامة على جولات الاختبار وتغطية السيناريوهات في جميع المشاريع',
          )}
          switchLanguage={switchLanguage}
          help={() => setHelp(true)}
          actions={
            <>
              <button className="btn" onClick={() => void load()}>
                <RefreshCw size={18} />
                {t('Refresh', 'تحديث')}
              </button>
              <a className="btn primary" href="/qa">
                {t('Go to projects', 'الانتقال إلى المشاريع')}
                <ArrowRight size={18} className="flip" />
              </a>
            </>
          }
        >
          {failed && (
            <div className="warning" role="alert">
              <AlertCircle size={18} />
              {t(
                'Could not load the results. Check the connection and select Refresh.',
                'تعذّر تحميل النتائج. تحقق من الاتصال ثم اضغط «تحديث».',
              )}
            </div>
          )}
          {projects ? (
            <Results projects={projects} />
          ) : (
            !failed && (
              <div className="loading">
                <LoaderCircle className="spin" />
              </div>
            )
          )}
        </Shell>
        {help && (
          <HelpModal close={() => setHelp(false)}>
            <HelpContent />
          </HelpModal>
        )}
      </div>
    </Language.Provider>
  );
}

function Results({ projects }: { projects: Summary[] }) {
  const ar = useContext(Language),
    t = useText(),
    labels = statusText(ar),
    types = kindText(ar);
  const [filter, setFilter] = useState<'all' | 'open' | 'submitted'>('all');
  if (!projects.length)
    return (
      <div className="card empty-start">
        <FolderOpen className="blue" size={36} />
        <h2>{t('No results yet', 'لا توجد نتائج بعد')}</h2>
        <p>
          {t(
            'Results appear here once a project is sent to QA.',
            'تظهر النتائج هنا بعد إرسال مشروع إلى الجودة.',
          )}
        </p>
      </div>
    );
  const visible = projects
    .filter((p) => filter === 'all' || filter === (p.submittedAt ? 'submitted' : 'open'))
    // Projects that still need testing come first.
    .sort((a, b) => Number(!!a.submittedAt) - Number(!!b.submittedAt));
  const filters = {
    all: t('All', 'الكل'),
    open: t('Needs testing', 'بانتظار الاختبار'),
    submitted: t('Submitted', 'المُرسلة'),
  };
  // The summary always covers every project. The filter only changes the table.
  const counts = countsOf(projects),
    total = projects.reduce((sum, p) => sum + p.count, 0),
    tested = total - counts.untested,
    open = projects.filter((p) => !p.submittedAt).length;
  return (
    <>
      {total > 0 && (
        <section className="summary" aria-label={t('All results', 'مجمل النتائج')}>
          <div className="card overview">
            <div className="flex between">
              <div>
                <p className="label">{t('Scenarios tested', 'السيناريوهات المختبَرة')}</p>
                <p className="overview-total">
                  <strong>{tested}</strong> {t(`of ${total} total scenarios`, `من أصل ${total} سيناريو`)}
                </p>
              </div>
              <span className="pill tint">
                {/* Rounded down, so 100% always means that nothing is left. */}
                {t(
                  Math.floor((tested / total) * 100) + '% complete',
                  'اكتمل ' + Math.floor((tested / total) * 100) + '%',
                )}
              </span>
            </div>
            <div>
              <ResultTrack counts={counts} large />
              <small>
                {t(
                  `${projects.length} ${projects.length === 1 ? 'project' : 'projects'} · ${open} ${open === 1 ? 'needs' : 'need'} testing · ${projects.length - open} submitted`,
                  `المشاريع: ${projects.length} · بانتظار الاختبار: ${open} · المُرسلة: ${projects.length - open}`,
                )}
              </small>
            </div>
          </div>
          <dl className="stats">
            {statuses.map((status) => (
              <div className={'card stat ' + status} key={status}>
                <dt>
                  {labels[status]}
                  <StatusIcon status={status} size={20} />
                </dt>
                <dd>{counts[status]}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <div className="toolbar">
        <div className="segments" role="group" aria-label={t('Project status', 'حالة المشروع')}>
          {(['all', 'open', 'submitted'] as const).map((key) => (
            <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {filters[key]}
            </button>
          ))}
        </div>
        <small role="status">
          {t(
            'Showing ' + visible.length + (visible.length === 1 ? ' project' : ' projects'),
            'المشاريع المعروضة: ' + visible.length,
          )}
        </small>
      </div>
      <div className="card table-card">
        <table className="dash-table">
          <caption className="sr">
            {t('Scenario results for each project', 'نتائج السيناريوهات لكل مشروع')}
          </caption>
          <thead>
            <tr>
              <th scope="col">{t('Project', 'المشروع')}</th>
              <th scope="col" className="bar-cell">
                {t('Results', 'النتائج')}
              </th>
              {statuses.map((status) => (
                <th scope="col" className="number" key={status}>
                  {labels[status]}
                </th>
              ))}
              <th scope="col">{t('Status', 'الحالة')}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((p) => (
              <tr key={p.id}>
                <th scope="row">
                  <a href={projectUrl(p.id)}>
                    <KindTile type={p.type} />
                    <span>
                      <bdi>{p.name}</bdi>
                      <small>
                        <bdi>{types[p.type]}</bdi>
                        {p.submittedAt && (
                          <>
                            {' · '}
                            <bdi>{p.tester}</bdi>
                            {' · '}
                            <bdi>
                              {new Date(p.submittedAt).toLocaleDateString(dateLocale(ar), {
                                dateStyle: 'medium',
                              })}
                            </bdi>
                          </>
                        )}
                      </small>
                    </span>
                  </a>
                </th>
                <td className="bar-cell">
                  <ResultTrack counts={countsOf([p])} />
                </td>
                {statuses.map((status) => (
                  <td
                    className={'number ' + status + (countOf(p, status) ? '' : ' none')}
                    key={status}
                    title={labels[status]}
                  >
                    <StatusIcon status={status} size={16} />
                    {countOf(p, status)}
                  </td>
                ))}
                <td className="state-cell">
                  <ProjectState p={p} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length && (
          <div className="no-data" role="status">
            {t('No matching projects', 'لا توجد مشاريع مطابقة')}
          </div>
        )}
      </div>
    </>
  );
}
