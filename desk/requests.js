export class Answer extends Error {
  constructor(status, data) {
    super(data.message);
    this.code = data.error;
    this.status = status;
  }
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw new Answer(response.status, data);
  return data;
}

export function read(path, signal, query = {}) {
  const url = new URL(path, location.origin);
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  return fetchJson(url, {signal});
}

export function post(action, op, data) {
  return fetchJson('/api/apply/' + action, {
    method: 'POST',
    headers: {'content-type': 'application/json', 'x-op': op},
    body: JSON.stringify(data),
  });
}
