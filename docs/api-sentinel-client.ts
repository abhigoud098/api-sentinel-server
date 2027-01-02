// Browser client. Create one instance per signed-in session, never a shared SSR singleton.
export type Session = {
  accessToken: string;
  expiresIn: number;
  type: 'user' | 'admin';
};
export type Success = { status: 'success' };
export type Contact =
  | { email: string; mobile?: string }
  | { email?: string; mobile: string };
export type CodeResult = Partial<
  Record<
    'email' | 'mobile',
    {
      sentAt: string;
      timeout: number;
      attempt: number;
      maxAttempt: number;
    }
  >
>;
export type Registration = {
  firstname: string;
  lastname: string;
  email: string;
  country: string;
  password: string;
  emailVerificationCode: string;
  dialCode?: string;
  mobile?: string;
  mobileVerificationCode?: string;
};
export type Admin = {
  id: number;
  firstname: string;
  lastname: string;
  email: string;
  profileImage: string | null;
  status: 'Active';
  createdAt: string;
  updatedAt: string;
};
export type User = Omit<Admin, 'status'> & {
  username: string | null;
  dialCode: string | null;
  mobile: string | null;
  country: string | null;
  status: 'Active' | 'Blocked';
  isVerified: boolean;
};
export type AdminEdit = Partial<
  Pick<Admin, 'firstname' | 'lastname' | 'email'>
>;
export type UserEdit = AdminEdit & {
  username?: string;
  dialCode?: string;
  mobile?: string;
  country?: string;
};
export type AlertSettings = {
  emailEnabled: boolean;
  notifyOnDown: boolean;
  notifyOnRecovery: boolean;
};
export type MonitorInput = {
  environment?: 'Production' | 'Staging' | 'Development' | 'Testing';
  type?: 'REST API' | 'GraphQL' | 'Website' | 'Other';
  tags?: string[];
  description?: string | null;
  alertsEnabled?: boolean;
  name: string;
  url: string;
  method?: 'GET' | 'HEAD';
  intervalSeconds?: number;
  timeoutMs?: number;
  expectedStatusMin?: number;
  expectedStatusMax?: number;
  failureThreshold?: number;
};
export type Monitor = Required<MonitorInput> & {
  id: number;
  userId: number;
  consecutiveFailures: number;
  isActive: boolean;
  status: 'PENDING' | 'UP' | 'DOWN';
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  nextCheckAt: string;
  createdAt: string;
  updatedAt: string;
};
export type Check = {
  id: number;
  monitorId: number;
  success: boolean;
  statusCode: number | null;
  responseTimeMs: number | null;
  checkedAt: string;
  errorMessage: string | null;
  errorType:
    | 'UNEXPECTED_STATUS'
    | 'TIMEOUT'
    | 'DNS_ERROR'
    | 'TLS_ERROR'
    | 'NETWORK_ERROR'
    | 'BLOCKED_URL'
    | null;
};
export type Upload = {
  url: string;
  meta: {
    originalname: string;
    filename: string;
    mimetype: string;
    size: number;
  };
};
type ImageResult = { profileImage: string | null };
type PasswordChange = { oldPassword: string; newPassword: string };
export type Readiness = { status: 'ready' | 'not_ready'; timestamp: string };
export class ApiError extends Error {
  constructor(
    public status: number,
    public body: unknown,
    public retryAfter: string | null = null,
  ) {
    super('API request failed (' + status + ')');
  }
}

export function createApi(base = 'http://localhost:9001') {
  const origin = base.replace(/\/$/, '');
  let session: Session | undefined;
  function clearSession() {
    session = undefined;
  }
  async function call<T>(
    method: string,
    path: string,
    body?: object,
    auth = true,
  ): Promise<T> {
    const headers = new Headers();
    if (auth) {
      if (!session) throw new ApiError(401, null);
      headers.set('Authorization', 'Bearer ' + session.accessToken);
    }
    const form = body instanceof FormData;
    if (body && !form) headers.set('Content-Type', 'application/json');
    const prefix = path === '/health' || path === '/ready' ? '' : '/api/v1';
    const response = await fetch(origin + prefix + path, {
      method,
      headers,
      credentials: 'omit',
      cache: 'no-store',
      body: form ? body : body ? JSON.stringify(body) : undefined,
    });
    const raw = await response.text();
    const data =
      raw && response.headers.get('content-type')?.includes('json')
        ? JSON.parse(raw)
        : raw || undefined;
    if (!response.ok) {
      if (
        auth &&
        response.status === 401 &&
        session &&
        headers.get('Authorization') === 'Bearer ' + session.accessToken
      )
        clearSession();
      throw new ApiError(
        response.status,
        data,
        response.headers.get('Retry-After'),
      );
    }
    return data as T;
  }
  async function signIn(path: string, body: object) {
    session = await call<Session>('POST', path, body, false);
    return session;
  }
  return {
    clearSession,
    login: (email: string, password: string) =>
      signIn('/auth/login', { email, password }),
    register: (data: Registration) => signIn('/auth/register', data),
    sendCode: (data: Contact & { country?: string }) =>
      call<CodeResult>(
        'POST',
        '/auth/send-code',
        { ...data, type: 'register' },
        false,
      ),
    forgotPassword: (data: Contact) =>
      call<CodeResult>('POST', '/auth/forgot-password', data, false),
    resetPassword: (data: Contact & { code: string; newPassword: string }) =>
      call<Success>('POST', '/auth/reset-password', data, false),
    async logout() {
      try {
        return await call<Success>('POST', '/auth/logout');
      } finally {
        clearSession();
      }
    },
    me: () => call<User>('GET', '/users/me'),
    editMe: (data: UserEdit) => call<Success>('PATCH', '/users/me', data),
    changePassword: (data: PasswordChange) =>
      call<Success>('POST', '/users/me/change-password', data),
    setImage: (profileImage: string) =>
      call<ImageResult>('POST', '/users/me/profile-image', { profileImage }),
    upload(file: File) {
      const form = new FormData();
      form.append('file', file);
      return call<Upload>('POST', '/upload', form);
    },
    admin: () => call<Admin>('GET', '/admin'),
    editAdmin: (data: AdminEdit) => call<Success>('PATCH', '/admin', data),
    adminImage: (profileImage: string) =>
      call<ImageResult>('POST', '/admin/profile-image', { profileImage }),
    adminPassword: (data: PasswordChange) =>
      call<Success>('POST', '/admin/change-password', data),
    confirmAdmin: (password: string) =>
      call<Success>('POST', '/admin/authenticate', { password }),
    users: (skip = 0, take = 10, search = '') =>
      call<{ count: number; skip: number; take: number; data: User[] }>(
        'GET',
        '/users?' +
          new URLSearchParams({
            skip: String(skip),
            take: String(take),
            search,
          }),
      ),
    user: (id: number) => call<User>('GET', '/users/' + id),
    editUser: (id: number, data: UserEdit & { password?: string }) =>
      call<void>('PATCH', '/users/' + id, data),
    setUserStatus: (id: number, status: User['status']) =>
      call<Success>('POST', '/users/' + id + '/' + status),
    monitors: (page = 1, limit = 20) =>
      call<Monitor[]>('GET', '/monitors?page=' + page + '&limit=' + limit),
    monitor: (id: number) => call<Monitor>('GET', '/monitors/' + id),
    createMonitor: (data: MonitorInput) =>
      call<Monitor>('POST', '/monitors', data),
    editMonitor: (id: number, data: Partial<MonitorInput>) =>
      call<Monitor>('PATCH', '/monitors/' + id, data),
    pause: (id: number) => call<Monitor>('POST', '/monitors/' + id + '/pause'),
    resume: (id: number) =>
      call<Monitor>('POST', '/monitors/' + id + '/resume'),
    deleteMonitor: (id: number) => call<void>('DELETE', '/monitors/' + id),
    checkNow: (id: number) =>
      call<{ monitor: Monitor; check: Check }>(
        'POST',
        '/monitors/' + id + '/check',
      ),
    checks: (id: number, page = 1, limit = 20) =>
      call<Check[]>(
        'GET',
        '/monitors/' + id + '/checks?page=' + page + '&limit=' + limit,
      ),
    check: (id: number, checkId: number) =>
      call<Check>('GET', '/monitors/' + id + '/checks/' + checkId),
    alertSettings: () => call<AlertSettings>('GET', '/alert-settings'),
    editAlertSettings: (data: Partial<AlertSettings>) =>
      call<AlertSettings>('PATCH', '/alert-settings', data),
    health: () =>
      call<{ status: 'ok'; timestamp: string; uptime: number }>(
        'GET',
        '/health',
        undefined,
        false,
      ),
    ready: () => call<Readiness>('GET', '/ready', undefined, false),
  };
}
