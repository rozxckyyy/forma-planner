import { id, normalizeProject, readAccountDraft, saveAccountDraft } from './model';
import type { Account, AccountDraft, CloudProject } from './accountTypes';
import type { Project } from './types';

const emptyDraft = (): AccountDraft => ({project: null, revision: 0, mutation: null});

async function request(path: string, signal: AbortSignal, options: RequestInit = {}) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal.aborted) cancel();
  signal.addEventListener('abort', cancel, {once: true});
  const timeout = window.setTimeout(cancel, 12_000);
  try {
    const response = await fetch('/api/' + path, {...options, cache: 'no-store', signal: controller.signal});
    const data = await response.json();
    return {response, data};
  } finally {
    signal.removeEventListener('abort', cancel);
    window.clearTimeout(timeout);
  }
}

type Status = { loading: boolean; account: Account | null; message: string; conflict: boolean; hasCloudProject: boolean };
type Callbacks = {
  status: (state: Status) => void;
  apply: (project: Project | null, sameAccount: boolean) => void;
  canApply: () => boolean;
};

export function createAccountSync(signal: AbortSignal, callbacks: Callbacks) {
  let account: Account | null = null;
  let draft = emptyDraft();
  let conflict: CloudProject | null = null;
  let epoch = 0;
  let running = false;
  let ready = false;
  let timer = 0;
  let status = 'Локальный проект';
  let writes = Promise.resolve();
  let localFailure = false;

  function report(message = status) {
    status = message;
    if (!signal.aborted) callbacks.status({
      loading: account !== null && !ready, account, message, conflict: conflict !== null, hasCloudProject: draft.revision > 0,
    });
  }

  function persist() {
    if (!account) return;
    const owner = account.id;
    const snapshot = draft;
    const currentEpoch = epoch;
    writes = writes.then(async () => {
      try {
        await saveAccountDraft(owner, snapshot);
        if (epoch === currentEpoch) localFailure = false;
      } catch {
        if (epoch === currentEpoch) {
          localFailure = true;
          if (draft.mutation && !navigator.onLine) report('Не удалось сохранить правки на устройстве');
        }
      }
    });
  }

  function later(delay: number) {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { void refresh(); }, delay);
  }

  async function activate(next: Account | null) {
    const generation = ++epoch;
    ready = false;
    running = false;
    conflict = null;
    account = next;
    draft = emptyDraft();
    report(next ? 'Загрузка проекта…' : 'Локальный проект');
    if (!next) {
      callbacks.apply(null, false);
      ready = true;
      return;
    }

    await writes;
    let stored: AccountDraft | undefined;
    try {
      stored = await readAccountDraft(next.id);
      if (stored?.project) stored = {...stored, project: normalizeProject(stored.project)};
    } catch { /* Online loading can still proceed. */ }
    if (epoch !== generation || signal.aborted) return;
    if (stored) draft = stored;
    if (!stored && navigator.onLine) {
      try {
        const {response, data} = await request('project', signal, {headers: {'x-forma-account': next.id}});
        if (epoch !== generation || signal.aborted) return;
        if (response.ok && data.project) {
          draft = {revision: data.revision, project: normalizeProject(data.project), mutation: null};
          persist();
        }
      } catch { /* Leave an editable local draft if the service is unreachable. */ }
    }
    if (epoch !== generation || signal.aborted) return;
    callbacks.apply(draft.project, false);
    ready = true;
    report(draft.revision ? 'Проект из аккаунта' : 'Проект пока не сохранён в аккаунте');
    await refresh();
  }

  function changed(project: Project) {
    if (!account || !ready || signal.aborted) return;
    draft = {...draft, project, mutation: id()};
    persist();
    if (!conflict) {
      report(navigator.onLine ? 'Синхронизация…' : localFailure
        ? 'Нет сети. Локальное сохранение недоступно'
        : 'Нет сети · правки ожидают отправки');
      later(500);
    }
  }

  async function refresh() {
    if (!account || !ready || running || conflict || signal.aborted) return;
    if (!navigator.onLine) {
      report(localFailure && draft.mutation ? 'Не удалось сохранить правки на устройстве' : draft.mutation ? 'Нет сети · правки ожидают отправки' : 'Нет сети · синхронизация приостановлена');
      return;
    }

    const generation = epoch;
    const sent = draft;
    const headers: Record<string, string> = {'x-forma-account': account.id};
    running = true;
    let sendLatest = false;
    try {
      const upload = sent.mutation !== null;
      if (upload) headers['Content-Type'] = 'application/json';
      const {response, data} = await request('project', signal, upload ? {
        method: 'PUT', headers, body: JSON.stringify(sent),
      } : {headers});
      if (signal.aborted || generation !== epoch) return;
      if (response.status === 401) {
        report('Сеанс завершён · войдите снова');
        return;
      }
      if (response.status === 409 && upload) {
        conflict = data as CloudProject;
        report('Есть две версии · откройте аккаунт');
        return;
      }
      if (!response.ok) {
        report(response.status === 413 ? 'Проект слишком большой для синхронизации'
          : response.status === 400 ? 'Сервер отклонил данные проекта' : 'Синхронизация временно недоступна');
        return;
      }

      if (upload) {
        const newer = draft.mutation !== sent.mutation;
        draft = {...draft, revision: data.revision, mutation: newer ? draft.mutation : null};
        persist();
        sendLatest = newer;
      } else if (data.revision > draft.revision && !draft.mutation) {
        if (!callbacks.canApply()) return;
        draft = {revision: data.revision, project: normalizeProject(data.project), mutation: null};
        persist();
        callbacks.apply(draft.project, true);
      }
      report(draft.mutation ? 'Синхронизация…' : draft.revision ? 'Синхронизировано' : 'Проект пока не сохранён в аккаунте');
    } catch {
      if (!signal.aborted && generation === epoch) report(localFailure ? 'Сохранение недоступно' : 'Нет связи · проект на устройстве');
    } finally {
      if (generation === epoch) {
        running = false;
        if (sendLatest) later(100);
      }
    }
  }

  function resolveConflict(keepLocal: boolean) {
    if (!account || !conflict) return;
    const remote = conflict;
    conflict = null;
    if (keepLocal && draft.project) {
      const project=draft.project;
      draft = {...draft, revision: remote.revision};
      changed(project);
      return;
    }
    draft = {...remote, project: remote.project ? normalizeProject(remote.project) : null, mutation: null};
    persist();
    callbacks.apply(draft.project, true);
    report('Загружена серверная версия');
    void refresh();
  }

  async function connect() {
    try {
      localStorage.removeItem('forma-signed-account');
    } catch { /* Older browser data is optional. */ }

    try {
      const {response, data} = await request('account', signal);
      if (!response.ok) throw new Error();
      if (signal.aborted) return;
      if (data.account) await activate(data.account as Account);
      else ready = true;
    } catch {
      if (signal.aborted) return;
      ready = true;
      report('Сервер аккаунтов недоступен');
    }
  }

  async function signIn(action: 'register' | 'login', email: string, password: string) {
    const {response, data} = await request('account', signal, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({action, email, password}),
    });
    if (!response.ok) throw new Error(data.error || 'Не удалось войти.');
    return data.account as Account;
  }

  async function signOut() {
    if (!account || !ready) return;
    const {response, data} = await request('account', signal, {
      method: 'DELETE', headers: {'x-forma-account': account.id},
    });
    if (!response.ok && response.status !== 401) throw new Error(data.error || 'Не удалось выйти.');
    await activate(null);
  }

  window.addEventListener('online', refresh, {signal});
  window.addEventListener('offline', refresh, {signal});
  window.addEventListener('focus', refresh, {signal});
  const interval = window.setInterval(refresh, 12_000);
  signal.addEventListener('abort', () => {window.clearInterval(interval); window.clearTimeout(timer);}, {once: true});

  return {activate, changed, connect, refresh, resolveConflict, signIn, signOut};
}
