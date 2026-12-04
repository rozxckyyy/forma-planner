import type { NextRequest } from 'next/server';
import { accountDb } from '../../../src/server/accountDb';
import { allowWrite, readJson, reply, RequestError, signedAccount } from '../../../src/server/accountHttp';
import { normalizeProject } from '../../../src/planner/model';
import { validRoomContour } from '../../../src/planner/geometryEngine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Row = {revision: number; mutation: string; data: string};
const current = (accountId: string) => accountDb().prepare(
  'SELECT revision, mutation, data FROM projects WHERE account_id = ?'
).get(accountId) as Row | undefined;
const cloud = (row?: Row) => row ? {revision: row.revision, project: JSON.parse(row.data)} : {revision: 0, project: null};
const owner = (request: NextRequest) => {
  const account = signedAccount(request);
  return account && account.id === request.headers.get('x-forma-account') ? account.id : null;
};
const unauthorized = () => reply({error: 'Войдите в аккаунт, чтобы синхронизировать проект.'}, 401);

export function GET(request: NextRequest) {
  const accountId = owner(request);
  return accountId ? reply(cloud(current(accountId))) : unauthorized();
}

export async function PUT(request: NextRequest) {
  if (!allowWrite(request)) return reply({error: 'Синхронизация доступна по HTTPS.'}, 403);
  const accountId = owner(request);
  if (!accountId) return unauthorized();

  try {
    const {project, revision, mutation} = await readJson(request, 36 * 1024 * 1024);
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0 ||
        typeof mutation !== 'string' || !/^[a-zA-Z0-9-]{8,64}$/.test(mutation)) {
      return reply({error: 'Неверная версия проекта.'}, 400);
    }
    let data: string;
    try {
      const normalized = normalizeProject(project);
      if (!validRoomContour(normalized.room)) throw new Error();
      data = JSON.stringify(normalized);
    } catch {
      return reply({error: 'Проект содержит некорректные данные.'}, 400);
    }

    const db = accountDb();
    const applied = revision === 0
      ? db.prepare('INSERT INTO projects VALUES (?, 1, ?, ?) ON CONFLICT(account_id) DO NOTHING')
        .run(accountId, mutation, data)
      : db.prepare('UPDATE projects SET revision = revision + 1, mutation = ?, data = ? WHERE account_id = ? AND revision = ?')
        .run(mutation, data, accountId, revision);
    if (applied.changes) return reply({revision: revision + 1});

    const latest = current(accountId);
    if (latest?.mutation === mutation) return reply({revision: latest.revision});
    return reply(cloud(latest), 409);
  } catch (error) {
    if (error instanceof RequestError) return reply({error: error.message}, error.status);
    throw error;
  }
}
