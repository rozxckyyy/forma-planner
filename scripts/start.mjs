import { resolve } from 'node:path';

process.env.FORMA_DB_PATH ??= resolve('.forma-data/forma.sqlite');
await import('../.next/standalone/server.js');
