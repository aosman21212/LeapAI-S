import { z } from 'zod';
import {
  fileLimit,
  incomplete,
  maxAttachments,
  mimetypes,
  projectTypes,
  scenarios,
  statuses,
  summarize,
  uid,
  validCode,
  validEndpoint,
  type Project,
  type Summary,
} from '../model';
export type Store = {
  list(): Promise<string[]>;
  get(id: string): Promise<string | null>;
  save(id: string, prev: number, json: string): Promise<boolean>;
  archive(id: string, at: string): Promise<boolean>;
  remove(id: string, revision: number): Promise<boolean>;
  removeFile(id: string): Promise<void>;
  checkFile(id: string, size: number, mime: string): Promise<boolean>;
  putFile(id: string, bytes: ArrayBuffer, mime: string): Promise<void>;
  getFile(id: string): Promise<Response | null>;
};
export type Hooks = {
  email?: string;
  notify?: (event: 'ready' | 'submitted', project: Project, summary: Summary) => void;
};
const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const title = z.string().trim().min(1).max(200);
const info = z.string().max(8000);
const file = z
  .object({
    id,
    name: z.string().min(1).max(255),
    type: z.string().refine((s) => mimetypes.includes(s)),
    size: z.number().int().min(1).max(fileLimit),
    url: z.string(),
  })
  .refine((f) => f.url === '/api/files?id=' + f.id);
const schema = z.object({
  id,
  revision: z.number().int().min(0),
  name: title,
  type: z.enum(projectTypes),
  access: z.object({
    endpoint: z.string().trim().max(2048),
    user: z.string().max(500),
    password: z.string().max(500),
    notes: info,
  }),
  code: z.object({ repository: z.string().max(300), branch: z.string().max(200) }).refine(validCode).optional(),
  cases: z
    .array(
      z.object({
        id,
        title,
        scenarios: z
          .array(z.object({ id, title, steps: info, expected: info.trim().min(1) }))
          .min(1)
          .max(300),
      }),
    )
    .min(1)
    .max(150),
  results: z.record(
    id,
    z.object({
      status: z.enum(statuses),
      note: info,
      files: z.array(file).max(maxAttachments),
      carried: z.literal(true).optional(),
      claude: z.enum(['draft', 'confirmed']).optional(),
    }),
  ),
  tester: z.string().trim().max(150),
  submittedAt: z.string().max(50),
});
// The parts a developer publishes. Testers can only add results to them.
function definition(p: unknown) {
  const { name, type, access, code, cases } = schema.parse(p);
  return JSON.stringify({ name, type, access, code, cases });
}
function reply(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}
const error = (code: number) => reply({ error: code }, code);
const evidence = (p: Project) => Object.values(p.results).flatMap((r) => r.files.map((f) => f.id));
async function archive(input: unknown, db: Store) {
  const parsed = z.object({ id, archived: z.boolean() }).safeParse(input);
  if (!parsed.success) return error(400);
  const archivedAt = parsed.data.archived ? new Date().toISOString() : '';
  return (await db.archive(parsed.data.id, archivedAt)) ? reply({ archivedAt }) : error(404);
}
async function remove(input: unknown, db: Store) {
  const parsed = z.object({ id, revision: z.number().int().min(1) }).safeParse(input);
  if (!parsed.success) return error(400);
  const raw = await db.get(parsed.data.id);
  if (!raw) return error(404);
  // The revision proves the person saw the latest results before deleting them.
  if (!(await db.remove(parsed.data.id, parsed.data.revision))) return error(409);
  const project: Project = JSON.parse(raw);
  const files = new Set(evidence(project));
  if (files.size) {
    // Keep any file that another project also refers to.
    for (const other of await db.list()) for (const f of evidence(JSON.parse(other))) files.delete(f);
    for (const f of files) await db.removeFile(f);
  }
  return reply({});
}
export async function handle(
  req: Request,
  db: Store,
  canPublish: boolean,
  { email, notify }: Hooks = {},
): Promise<Response> {
  try {
    const url = new URL(req.url),
      path = url.pathname.replace(/\/$/, ''),
      key = url.searchParams.get('id');
    if (key !== null && !id.safeParse(key).success) return error(400);
    if (req.method !== 'GET' && req.method !== 'POST') return error(405);
    if (
      req.method === 'POST' &&
      (req.headers.get('x-leap-qa') !== '1' || req.headers.get('sec-fetch-site') === 'cross-site')
    )
      return error(403);
    if (path === '/api/files') {
      if (req.method === 'GET') {
        if (!key) return error(400);
        const result = await db.getFile(key);
        if (!result) return error(404);
        result.headers.set('Cache-Control', 'private, no-store');
        result.headers.set('X-Content-Type-Options', 'nosniff');
        result.headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
        if (!result.headers.get('content-type')?.startsWith('image/'))
          result.headers.set('Content-Disposition', 'attachment');
        return result;
      }
      const mime = req.headers.get('content-type')?.split(';')[0] || '';
      if (!mimetypes.includes(mime)) return error(415);
      if (Number(req.headers.get('content-length')) > fileLimit) return error(413);
      const bytes = await req.arrayBuffer();
      if (!bytes.byteLength || bytes.byteLength > fileLimit) return error(413);
      const fid = uid();
      await db.putFile(fid, bytes, mime);
      return reply({ id: fid, url: '/api/files?id=' + fid });
    }
    if (req.method === 'POST' && (path === '/api/projects/archive' || path === '/api/projects/delete')) {
      if (!canPublish) return error(403);
      const input = await req.json().catch(() => null);
      return await (path === '/api/projects/archive' ? archive(input, db) : remove(input, db));
    }
    if (path !== '/api/projects') return error(404);
    if (req.method === 'GET') {
      if (key === null) {
        const all = (await db.list()).map((s) => summarize(JSON.parse(s)));
        return reply(canPublish ? all : all.filter((p) => !p.archivedAt));
      }
      const raw = await db.get(key);
      if (!raw) return error(404);
      const { owner: _, ...project }: Project = JSON.parse(raw);
      if (project.archivedAt && !canPublish) return error(404);
      return reply(project);
    }
    if (Number(req.headers.get('content-length')) > 1700000) return error(413);
    const input = (await req.json().catch(() => null)) as { project?: unknown; submit?: boolean; from?: unknown } | null;
    const parsed = schema.safeParse(input?.project);
    if (!parsed.success) return error(400);
    const p: Project = parsed.data;
    const ids = new Set(scenarios(p).map((s) => s.id));
    if (
      !validEndpoint(p) ||
      ids.size !== scenarios(p).length ||
      Object.keys(p.results).some((k) => !ids.has(k))
    )
      return error(400);
    // A new test run keeps the publisher of the project it was started from.
    const from = p.revision ? undefined : id.safeParse(input?.from).data;
    let owner = email,
      old: Project | null = null;
    if (p.revision || from) {
      const raw = await db.get(from || p.id);
      old = raw && JSON.parse(raw);
      if (p.revision && (!old || old.submittedAt || old.archivedAt || old.revision !== p.revision))
        return error(409);
      owner = old?.owner;
    }
    if (owner) p.owner = owner;
    if (!canPublish) {
      // A tester's new run must be an exact copy of a project that was already submitted.
      if (!old || definition(old) !== definition(p)) return error(403);
      if (!p.revision && (!old.submittedAt || old.archivedAt)) return error(403);
    }
    const files = Object.values(p.results).flatMap((r) => r.files);
    const found = await Promise.all(files.map((f) => db.checkFile(f.id, f.size, f.type)));
    if (found.includes(false)) return error(424);
    if (input?.submit === true) {
      if (!p.tester || incomplete(p).length) return error(422);
      p.submittedAt = new Date().toISOString();
      if (email) p.submittedBy = email;
    } else {
      p.submittedAt = '';
      p.tester = '';
    }
    const previous = p.revision++;
    const body = JSON.stringify(p);
    if (new TextEncoder().encode(body).length > 1650000) return error(413);
    if (!(await db.save(p.id, previous, body))) return error(409);
    if (p.submittedAt) notify?.('submitted', p, summarize(p));
    else if (!previous && !from) notify?.('ready', p, summarize(p));
    return reply({ revision: p.revision, submittedAt: p.submittedAt, tester: p.tester, submittedBy: p.submittedBy });
  } catch (e) {
    // Log the kind of failure only. Messages can contain project data.
    console.error('API request failed:', (e as { code?: string }).code || (e as Error).name);
    return error(500);
  }
}
