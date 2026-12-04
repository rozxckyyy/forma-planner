import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import type { Account } from '../planner/accountTypes';
import { accountDb } from './accountDb';

const cookie = 'forma_session';
const sessionAge = 30 * 24 * 60 * 60;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, {status, headers: {'Cache-Control': 'private, no-store'}});

function site(request: NextRequest) {
  const host = request.headers.get('host') ?? request.nextUrl.host;
  const protocol = request.headers.get('x-forwarded-proto') ?? request.nextUrl.protocol.slice(0, -1);
  try {
    const url = new URL(protocol + '://' + host);
    return url.host === host.toLowerCase() ? url : null;
  } catch {
    return null;
  }
}

export function allowWrite(request: NextRequest) {
  const origin = site(request);
  return origin && request.headers.get('origin') === origin.origin &&
    (origin.protocol === 'https:' || origin.protocol === 'http:' &&
      (process.env.NODE_ENV !== 'production' || ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)));
}

export function signedAccount(request: NextRequest): Account | null {
  const token = request.cookies.get(cookie)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return accountDb().prepare(`
    SELECT accounts.id, email FROM sessions JOIN accounts ON accounts.id = sessions.account_id
    WHERE token_hash = ? AND expires > ?
  `).get(hash(token), Date.now()) as Account | undefined ?? null;
}

function endSession(request: NextRequest) {
  const token = request.cookies.get(cookie)?.value;
  if (token && /^[a-f0-9]{64}$/.test(token)) {
    accountDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash(token));
  }
}

export function loginResponse(request: NextRequest, account: Account) {
  const token = randomBytes(32).toString('hex');
  const db = accountDb();
  endSession(request);
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hash(token), account.id, Date.now() + sessionAge * 1000);
  return sessionResponse(request, account, token, sessionAge);
}

export function logoutResponse(request: NextRequest) {
  endSession(request);
  return sessionResponse(request, null, '', 0);
}

function sessionResponse(request: NextRequest, account: Account | null, value: string, maxAge: number) {
  const response = reply({account});
  response.cookies.set(cookie, value, {
    httpOnly: true, sameSite: 'lax', secure: site(request)?.protocol === 'https:', path: '/', maxAge,
  });
  return response;
}

export class RequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function readJson(request: Request, limit: number): Promise<Record<string, unknown>> {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    throw new RequestError(415, 'Требуется JSON.');
  }
  if (Number(request.headers.get('content-length')) > limit) throw new RequestError(413, 'Превышен допустимый размер данных.');
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400, 'Запрос пуст.');
  let bytes = 0;
  let text = '';
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        void reader.cancel().catch(() => {});
        throw new RequestError(413, 'Превышен допустимый размер данных.');
      }
      text += decoder.decode(value, {stream: true});
    }
    const body: unknown = JSON.parse(text + decoder.decode());
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body as Record<string, unknown>;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, 'Неверный формат запроса.');
  } finally {
    reader.releaseLock();
  }
}
