export const projectTypes = ['whatsapp', 'website', 'mobile', 'api', 'other'] as const;
export type Kind = (typeof projectTypes)[number];
export const statuses = ['passed', 'failed', 'blocked', 'untested'] as const;
export type Status = (typeof statuses)[number];
export type Evidence = { id: string; name: string; type: string; size: number; url: string };
// `claude` marks a result that Claude recorded: a draft until a person confirms it.
// `carried` marks a passed result kept from the previous test run instead of being tested again.
export type Result = { status: Status; note: string; files: Evidence[]; carried?: true; claude?: 'draft' | 'confirmed' };
// The GitHub repository that Claude may read and test.
export type Code = { repository: string; branch: string };
export type Scenario = { id: string; title: string; steps: string; expected: string };
export type UseCase = { id: string; title: string; scenarios: Scenario[] };
export type Project = {
  id: string;
  revision: number;
  name: string;
  type: Kind;
  access: { endpoint: string; user: string; password: string; notes: string };
  code?: Code;
  cases: UseCase[];
  results: Record<string, Result>;
  tester: string;
  submittedAt: string;
  // Set only by the server: the account that submitted the results. `tester` is typed by hand.
  submittedBy?: string;
  // Set only by the server. Archived projects are read-only and hidden from testers.
  archivedAt?: string;
  // The email of whoever published the project. The API never returns it.
  owner?: string;
};
export type Summary = Pick<Project, 'id' | 'revision' | 'name' | 'type' | 'tester' | 'submittedAt'> & {
  count: number;
  done: number;
  archivedAt: string;
  submittedBy: string;
} & Record<Exclude<Status, 'untested'>, number>;
export const emptyResult: Result = { status: 'untested', note: '', files: [] };
export function uid() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) => v.toString(16).padStart(2, '0')).join(
    '',
  );
}
export function blankScenario(): Scenario {
  return { id: uid(), title: '', steps: '', expected: '' };
}
export function blankCase(): UseCase {
  return { id: uid(), title: '', scenarios: [blankScenario()] };
}
export function blankProject(): Project {
  return {
    id: uid(),
    revision: 0,
    name: '',
    type: 'whatsapp',
    access: { endpoint: '', user: '', password: '', notes: '' },
    cases: [blankCase()],
    results: {},
    tester: '',
    submittedAt: '',
  };
}
export function scenarios(p: Project) {
  return p.cases.flatMap((c) => c.scenarios.map((s) => ({ ...s, group: c })));
}
// Passed results for a run that repeats only the failed and blocked scenarios.
export function passedResults(p: Project): Project['results'] {
  return Object.fromEntries(
    Object.entries(p.results)
      .filter(([, r]) => r.status === 'passed')
      .map(([id, r]) => [id, { ...r, carried: true as const }]),
  );
}
export function needsEvidence(r: Result) {
  return (r.status === 'failed' || r.status === 'blocked') && !r.note.trim() && !r.files.length;
}
// Claude tests only the scenarios without any result, note or file.
export function openScenarios(p: Project) {
  return scenarios(p).filter((s) => {
    const r = p.results[s.id] || emptyResult;
    return r.status === 'untested' && !r.note.trim() && !r.files.length;
  });
}
export function validCode({ repository, branch }: Code) {
  return (
    /^https:\/\/github\.com\/\w[\w.-]*\/\w[\w.-]*$/.test(repository) &&
    (branch === '' || (/^\w[\w./-]*$/.test(branch) && !branch.includes('..')))
  );
}
export function incomplete(p: Project) {
  return scenarios(p).filter((s) => {
    const r = p.results[s.id] || emptyResult;
    return r.status === 'untested' || needsEvidence(r) || r.claude === 'draft';
  });
}
export function summarize(p: Project): Summary {
  const { id, name, type, tester, submittedAt, revision } = p;
  const list = scenarios(p);
  const total = (status: Status) =>
    list.filter((s) => (p.results[s.id] || emptyResult).status === status).length;
  return {
    id,
    name,
    type,
    tester,
    submittedAt,
    revision,
    count: list.length,
    done: list.length - total('untested'),
    passed: total('passed'),
    failed: total('failed'),
    blocked: total('blocked'),
    archivedAt: p.archivedAt || '',
    submittedBy: p.submittedBy || '',
  };
}
export function countOf(p: Summary, status: Status) {
  return status === 'untested' ? p.count - p.done : p[status];
}
export const mimetypes = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'application/pdf',
  'text/plain',
];
export const fileLimit = 10 * 1024 * 1024;
export const maxAttachments = 6;
export function validEndpoint(p: Project) {
  const ep = p.access.endpoint.trim();
  if (p.type === 'whatsapp') return /^\+?[0-9() .-]+$/.test(ep) && /^\d{7,15}$/.test(ep.replace(/\D/g, ''));
  if (p.type === 'website' || p.type === 'api') {
    try {
      const u = new URL(ep);
      return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password;
    } catch {
      return false;
    }
  }
  return !!ep;
}
export function formattedId(i: number) {
  return 'SC-' + String(i + 1).padStart(3, '0');
}
