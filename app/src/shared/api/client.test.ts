import { ApiError, createApi, type Fetch } from './client';

function fakeFetch(status: number, body: unknown = {}) {
  return jest.fn(async (_url: string, _init?: RequestInit) => ({
    ok: status < 400,
    status,
    statusText: '',
    json: async () => body,
  })) as unknown as jest.Mock & Fetch;
}

it('sends the session token only when there is one', async () => {
  const signedIn = fakeFetch(200, { changes: [], cursor: 0, has_more: false });
  await createApi({ baseUrl: 'https://s/', token: 'abc' }, signedIn).pull(0);
  expect(signedIn.mock.calls[0][0]).toBe('https://s/api/v1/sync/pull?since=0&limit=500');
  expect(signedIn.mock.calls[0][1].headers.Authorization).toBe('Bearer abc');

  const open = fakeFetch(200, { token: 't', user: { id: 'u', username: 'olena' } });
  await createApi({ baseUrl: 'https://s', token: null }, open).login('olena', 'pw');
  expect(open.mock.calls[0][1].headers.Authorization).toBeUndefined();
  expect(JSON.parse(open.mock.calls[0][1].body)).toMatchObject({ username: 'olena', password: 'pw' });
});

it('reports a refused session once, and not for a failed login', async () => {
  const onUnauthorized = jest.fn();
  const refused = fakeFetch(401, { detail: 'Увійдіть в акаунт' });
  await expect(createApi({ baseUrl: 'https://s', token: 'old', onUnauthorized }, refused).pull(0)).rejects.toEqual(
    new ApiError('Увійдіть в акаунт', 401),
  );
  expect(onUnauthorized).toHaveBeenCalledTimes(1);

  const wrongPassword = fakeFetch(401, { detail: 'Невірний логін або пароль' });
  await expect(createApi({ baseUrl: 'https://s', token: null, onUnauthorized }, wrongPassword).login('o', 'x')).rejects.toThrow(
    'Невірний логін або пароль',
  );
  expect(onUnauthorized).toHaveBeenCalledTimes(1);
});

it('logout has no response body', async () => {
  await expect(createApi({ baseUrl: 'https://s', token: 't' }, fakeFetch(204)).logout()).resolves.toBeUndefined();
});
