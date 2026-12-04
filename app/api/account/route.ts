import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { accountDb, allowAttempt } from '../../../src/server/accountDb';
import { allowWrite, loginResponse, logoutResponse, readJson, reply, RequestError, signedAccount } from '../../../src/server/accountHttp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

let activeHashes = 0;
const dummySalt = randomBytes(16).toString('hex');

function passwordHash(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, Buffer.from(salt, 'hex'), 32, {N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024},
      (error, key) => error ? reject(error) : resolve(key));
  });
}

export function GET(request: NextRequest) {
  return reply({account: signedAccount(request)});
}

export async function POST(request: NextRequest) {
  if (!allowWrite(request)) return reply({error: 'Для входа откройте «Форму» по её адресу HTTPS.'}, 403);
  try {
    const {action, email: address, password} = await readJson(request, 4096);
    const email = typeof address === 'string' ? address.trim().toLowerCase() : '';
    if ((action !== 'register' && action !== 'login') || email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        typeof password !== 'string' || password.length < 10 || password.length > 128) {
      return reply({error: 'Введите email и пароль длиной от 10 до 128 символов.'}, 400);
    }
    if (activeHashes >= 4 || !allowAttempt('all', 300) ||
        !allowAttempt('email:' + email, 10) || action === 'register' && !allowAttempt('registration', 60)) {
      return reply({error: 'Слишком много попыток. Попробуйте позже.'}, 429);
    }
    const db = accountDb();
    const account = db.prepare('SELECT * FROM accounts WHERE email = ?').get(email) as
      {id: string; salt: string; password_hash: string} | undefined;
    if (action === 'register' && account) return reply({error: 'Этот email уже зарегистрирован.'}, 409);

    const salt = action === 'register' ? randomBytes(16).toString('hex') : account?.salt ?? dummySalt;
    activeHashes++;
    let key: Buffer;
    try {
      key = await passwordHash(password, salt);
    } finally {
      activeHashes--;
    }

    if (action === 'login') {
      if (!account || !timingSafeEqual(key, Buffer.from(account.password_hash, 'hex'))) {
        return reply({error: 'Неверный email или пароль.'}, 401);
      }
      db.prepare('DELETE FROM auth_limits WHERE key = ?').run('email:' + email);
      return loginResponse(request, {id: account.id, email});
    }
    const id = randomUUID();
    const result = db.prepare('INSERT INTO accounts VALUES (?, ?, ?, ?) ON CONFLICT(email) DO NOTHING')
      .run(id, email, salt, key.toString('hex'));
    if (!result.changes) return reply({error: 'Этот email уже зарегистрирован.'}, 409);
    return loginResponse(request, {id, email});
  } catch (error) {
    if (error instanceof RequestError) return reply({error: error.message}, error.status);
    throw error;
  }
}

export function DELETE(request: NextRequest) {
  if (!allowWrite(request)) return reply({error: 'Не удалось выйти из аккаунта.'}, 403);
  const account = signedAccount(request);
  if (account && account.id !== request.headers.get('x-forma-account')) {
    return reply({error: 'В другой вкладке сменился аккаунт.'}, 401);
  }
  return logoutResponse(request);
}
