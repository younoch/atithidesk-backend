// Smoke test for a deployed API: logs in as the super admin, creates a
// "ZZ smoke test" organization (with its admin, one tank and one reading)
// in whatever API is set — only point it at an environment where that is
// acceptable. It never takes the password as an argument and never prints it.
// Every login is tagged deviceName "smoke test" and the sessions it creates
// are ended again in a finally block, so repeated runs cannot fill the
// account's session slots (MAX_SESSIONS_PER_USER).
// Usage: API=<base url, no /api> SA_USER=... SA_PASS=... node scripts/smoke.mjs
const API = process.env.API;
const { SA_USER, SA_PASS } = process.env;
if (!API || !SA_USER || !SA_PASS) {
  console.error('Set API, SA_USER and SA_PASS first');
  process.exit(1);
}
const S = Date.now();
const TEMP = `Tmp${crypto.randomUUID()}`;
const FINAL = `Fin${crypto.randomUUID()}`;

const WAKE_STATUSES = new Set([502, 503, 504]);
const MAX_ATTEMPTS = 8;
const WAIT_MS = 15_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// One request with the wake-up retries; resolves { status, json } and never
// exits on an HTTP error status (callers decide).
async function request(method, path, token, body) {
  let res;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      res = await fetch(API + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (error) {
      if (attempt === MAX_ATTEMPTS) {
        console.error(method, path, 'network error', error?.message ?? error);
        process.exit(1);
      }
      console.log(`waiting for the server to wake up (attempt ${attempt}/${MAX_ATTEMPTS})`);
      await sleep(WAIT_MS);
      continue;
    }
    if (!WAKE_STATUSES.has(res.status) || attempt === MAX_ATTEMPTS) break;
    console.log(`waiting for the server to wake up (attempt ${attempt}/${MAX_ATTEMPTS})`);
    await sleep(WAIT_MS);
  }
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function call(method, path, token, body) {
  const { status, json } = await request(method, path, token, body);
  if (status < 200 || status >= 300) {
    console.error(method, path, status, JSON.stringify(json));
    process.exit(1);
  }
  return json.data;
}

// Login tagged as a smoke-test device. When the account is at its session
// limit, ends the oldest listed session once and retries.
async function login(username, password) {
  let revokeSessionId;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { status, json } = await request('POST', '/auth/login', null, {
      username,
      password,
      deviceName: 'smoke test',
      ...(revokeSessionId ? { revokeSessionId } : {}),
    });
    if (status >= 200 && status < 300) {
      return json.data;
    }
    const sessions = json?.errors?.[0]?.params?.sessions;
    if (
      status === 409 &&
      json?.code === 'session_limit_reached' &&
      !revokeSessionId &&
      Array.isArray(sessions) &&
      sessions.length > 0
    ) {
      const oldest = [...sessions].sort(
        (a, b) => new Date(a.lastUsedAt) - new Date(b.lastUsedAt),
      )[0];
      if (oldest?.id) {
        console.log(
          `session limit reached; ending oldest session "${oldest.deviceName}" (${oldest.id})`,
        );
        revokeSessionId = oldest.id;
        continue;
      }
    }
    console.error('POST /auth/login', status, JSON.stringify(json));
    process.exit(1);
  }
  console.error('POST /auth/login still refused after ending a session');
  process.exit(1);
}

// Best effort: ends the session behind an access token. Never prints tokens
// and never changes the run's outcome.
async function endSession(accessToken) {
  try {
    const res = await fetch(`${API}/auth/sessions`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      console.error('session cleanup: GET /auth/sessions ->', res.status);
      return;
    }
    const json = await res.json().catch(() => ({}));
    const current = (json?.data ?? []).find((session) => session.current);
    if (!current?.id) {
      return;
    }
    const del = await fetch(`${API}/auth/sessions/${current.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!del.ok) {
      console.error('session cleanup: DELETE /auth/sessions ->', del.status);
    }
  } catch (error) {
    console.error('session cleanup failed:', error?.message ?? error);
  }
}

// Access tokens of the sessions this run must end. The org admin's password
// change replaces its login session, so only the token returned by the
// change is tracked.
const accessTokens = [];
try {
  const sa = await login(SA_USER, SA_PASS);
  accessTokens.push(sa.access_token);
  const org = await call('POST', '/organizations', sa.access_token, {
    name: `ZZ smoke test ${S}`,
    admin: { username: `smoke${S}`, email: `smoke${S}@example.com`, temporaryPassword: TEMP },
  });
  console.log('organization:', org.name);

  const t0 = await login(`smoke${S}`, TEMP);
  const ad = await call('PATCH', '/users/me/password', t0.access_token, {
    currentPassword: TEMP,
    newPassword: FINAL,
  });
  accessTokens.push(ad.access_token);
  const tank = await call('POST', '/tanks', ad.access_token, { name: 'Tank A' });
  const sync = await call('POST', '/readings/sync', ad.access_token, {
    items: [{
      id: crypto.randomUUID(),
      tankId: tank.id,
      recordedAt: new Date(Date.now() - 3600_000).toISOString(),
      ph: 7.5, temperatureC: 29, salinityPpt: 30, oxygenMgL: 5,
    }],
  });
  console.log('sync totals:', JSON.stringify(sync.totals));
  const readings = await call('GET', '/readings', ad.access_token);
  console.log('readings:', readings.items.length);
  const state = await call('GET', '/sync/state', ad.access_token);
  console.log('state keys:', JSON.stringify(Object.keys(state)));
  const noToken = await fetch(API + '/tanks');
  console.log('no token status:', noToken.status);
} finally {
  for (const token of accessTokens) {
    await endSession(token);
  }
}
