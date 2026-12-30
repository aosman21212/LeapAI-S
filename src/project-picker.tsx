import { useContext, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  FolderOpen,
  LoaderCircle,
  Plus,
  Search,
  SearchX,
  Trash2,
} from 'lucide-react';
import { countOf, type Summary } from './model';
import { sampleId } from './sample';
import {
  dateLocale,
  KindIcon,
  KindTile,
  Language,
  kindText,
  Modal,
  ProjectState,
  ResultTrack,
  useText,
} from './shared';
import { call, CurrentAccount, Failure } from './shell';

export const projectUrl = (id: string) => '/qa?project=' + encodeURIComponent(id);

type Props = {
  projects: Summary[];
  unavailable: boolean;
  // Null means the project was deleted.
  changed: (id: string, archivedAt: string | null) => void;
};

export function ProjectPicker({ projects, unavailable, changed }: Props) {
  const ar = useContext(Language),
    t = useText(),
    types = kindText(ar),
    canPublish = useContext(CurrentAccount)?.role !== 'user';
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'open' | 'submitted' | 'archived'>('all');
  const [deleting, setDeleting] = useState<Summary | null>(null),
    [busy, setBusy] = useState(false),
    [problem, setProblem] = useState('');
  async function change(p: Summary, action: 'archive' | 'delete') {
    if (busy) return;
    setBusy(true);
    setProblem('');
    try {
      if (action === 'delete') {
        await call('projects/delete', { id: p.id, revision: p.revision });
        changed(p.id, null);
      } else {
        const body = { id: p.id, archived: !p.archivedAt };
        changed(p.id, (await call<{ archivedAt: string }>('projects/archive', body)).archivedAt);
      }
      setDeleting(null);
    } catch (e) {
      setProblem(
        e instanceof Failure && ['404', '409'].includes(e.message)
          ? t(
              'This project changed since the list was loaded. Refresh the page and check it first.',
              'تغيّر هذا المشروع منذ تحميل القائمة. حدّث الصفحة وراجعه أولًا.',
            )
          : t('Could not make the change. Try again.', 'تعذّر تنفيذ التغيير. حاول مرة أخرى.'),
      );
    } finally {
      setBusy(false);
    }
  }
  const q = search.trim().toLowerCase();
  const visible = projects
    .filter((p) => (filter === 'archived') === !!p.archivedAt)
    .filter((p) => ['all', 'archived', p.submittedAt ? 'submitted' : 'open'].includes(filter))
    .filter((p) => [p.name, types[p.type], p.tester].some((text) => text.toLowerCase().includes(q)))
    .sort((a, b) => Number(!!a.submittedAt) - Number(!!b.submittedAt));
  const filters = {
    all: t('All', 'الكل'),
    open: t('Open', 'المفتوحة'),
    submitted: t('Submitted', 'المُرسلة'),
    archived: t('Archived', 'المؤرشفة'),
  };
  const searchLabel = t('Search projects', 'البحث في المشاريع');
  return (
    <section className="project-picker" aria-label={t('Projects', 'المشاريع')}>
      {unavailable && (
        <p role="alert" className="warning">
          {t(
            'The requested project is unavailable. Choose another project.',
            'المشروع المطلوب غير متاح. اختر مشروعًا آخر.',
          )}
        </p>
      )}
      {problem && !deleting && (
        <p role="alert" className="warning">
          {problem}
        </p>
      )}
      {deleting && (
        <Modal
          title={t('Delete this project?', 'حذف هذا المشروع؟')}
          close={() => {
            if (busy) return;
            setDeleting(null);
            setProblem('');
          }}
        >
          {problem && (
            <div className="warning" role="alert">
              {problem}
            </div>
          )}
          <div className="modal-project flex">
            <KindIcon type={deleting.type} />
            <bdi>{deleting.name}</bdi>
          </div>
          <p>
            {t(
              'This permanently deletes the project, its results and its evidence files. It cannot be undone. To only hide it, archive it instead.',
              'سيُحذف المشروع ونتائجه وملفات الأدلة نهائيًا، ولا يمكن التراجع. لإخفائه فقط، استخدم الأرشفة.',
            )}
          </p>
          <div className="modal-actions">
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                setDeleting(null);
                setProblem('');
              }}
            >
              {t('Cancel', 'إلغاء')}
            </button>
            <button className="btn delete" disabled={busy} onClick={() => void change(deleting, 'delete')}>
              {busy ? <LoaderCircle size={16} className="spin" /> : <Trash2 size={16} />}
              {t('Delete permanently', 'حذف نهائي')}
            </button>
          </div>
        </Modal>
      )}
      {projects.length === 0 ? (
        <div className="card empty-start">
          <FolderOpen className="blue" size={36} />
          <h2>{t('No projects yet', 'لا توجد مشاريع بعد')}</h2>
          <p>
            {t(
              'Projects appear here when a developer sends them to QA.',
              'تظهر المشاريع هنا عندما يرسلها المطوّر إلى فريق الجودة.',
            )}
          </p>
          {canPublish && (
            <a href="/developer" className="btn primary">
              <Plus size={16} />
              {t('New project', 'مشروع جديد')}
            </a>
          )}
        </div>
      ) : (
        <>
          <div className="toolbar">
            <div className="searchbox">
              <Search size={18} />
              <input
                type="search"
                aria-label={searchLabel}
                placeholder={t('Search projects…', 'البحث في المشاريع…')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="segments" role="group" aria-label={t('Project status', 'حالة المشروع')}>
              {(['all', 'open', 'submitted', 'archived'] as const)
                .filter((key) => canPublish || key !== 'archived')
                .map((key) => (
                  <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                    {filters[key]}
                  </button>
                ))}
            </div>
          </div>
          <div className="project-grid">
            {visible.map((p) => {
              // An archived project without submitted results is read-only, so there is nothing to open.
              const closed = !!p.archivedAt && !p.submittedAt;
              return (
                <article className={'card project' + (closed ? '' : ' opens')} key={p.id}>
                  <div className="flex between">
                    <KindTile type={p.type} />
                    <span className="flex">
                      {p.id === sampleId && <span className="pill">{t('Sample', 'تجريبي')}</span>}
                      <ProjectState p={p} />
                    </span>
                  </div>
                  <div className="project-text">
                    <h2>
                      {/* The link covers the whole card. */}
                      <a href={closed ? undefined : projectUrl(p.id)}>
                        <bdi>{p.name}</bdi>
                      </a>
                    </h2>
                    <small>
                      <bdi>{types[p.type]}</bdi>
                      {' · '}
                      {t(p.done + ' of ' + p.count + ' tested', 'تم اختبار ' + p.done + ' من ' + p.count)}
                    </small>
                    {p.submittedAt && (
                      <small>
                        <bdi>{p.tester}</bdi>
                        {' · '}
                        <bdi>
                          {new Date(p.submittedAt).toLocaleString(dateLocale(ar), {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </bdi>
                      </small>
                    )}
                  </div>
                  <ResultTrack
                    counts={{
                      passed: p.passed,
                      failed: p.failed,
                      blocked: p.blocked,
                      untested: countOf(p, 'untested'),
                    }}
                  />
                  <footer>
                    {canPublish && p.revision > 0 && (
                      <span className="flex project-manage">
                        <button
                          className="icon quiet"
                          disabled={busy}
                          title={p.archivedAt ? t('Restore', 'استعادة') : t('Archive', 'أرشفة')}
                          aria-label={
                            (p.archivedAt ? t('Restore', 'استعادة') : t('Archive', 'أرشفة')) + ' ' + p.name
                          }
                          onClick={() => void change(p, 'archive')}
                        >
                          {p.archivedAt ? <ArchiveRestore size={18} /> : <Archive size={18} />}
                        </button>
                        <button
                          className="icon quiet danger"
                          disabled={busy}
                          title={t('Delete', 'حذف')}
                          aria-label={t('Delete', 'حذف') + ' ' + p.name}
                          onClick={() => {
                            setProblem('');
                            setDeleting(p);
                          }}
                        >
                          <Trash2 size={18} />
                        </button>
                      </span>
                    )}
                    {!closed && (
                      <span className="project-action">
                        {p.submittedAt
                          ? t('View results', 'عرض النتائج')
                          : p.done
                            ? t('Continue', 'متابعة')
                            : t('Start testing', 'بدء الاختبار')}
                        <ArrowRight size={18} className="flip" />
                      </span>
                    )}
                  </footer>
                </article>
              );
            })}
          </div>
          {!visible.length && (
            <div className="card empty-start" role="status">
              <SearchX size={28} />
              <p>{t('No matching projects', 'لا توجد مشاريع مطابقة')}</p>
              <button
                className="link"
                onClick={() => {
                  setFilter('all');
                  setSearch('');
                }}
              >
                {t('Clear filters', 'مسح عوامل التصفية')}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
