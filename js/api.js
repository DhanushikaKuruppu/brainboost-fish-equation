
// The ONLY file in the browser that talks to the network. It calls OUR backend (JSON over HTTP).
// The backend is the one that talks to the Fish API (see server/fish.js).
// The login cookie is HttpOnly, so this code never sees it: the browser sends it by itself.
async function call(method, url, body) {
  const res = await fetch(url, {
    method, credentials: 'same-origin',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let data = null;
  try { data = await res.json(); } catch { /* the reply had no JSON */ }
  // Any error status becomes an error with the server's message, so the screens can show it.
  if (!res.ok) throw Object.assign(new Error((data && data.error) || 'Request failed (HTTP ' + res.status + ').'), { status: res.status });
  return data;
}
export const get = url => call('GET', url);
export const post = (url, body = {}) => call('POST', url, body);
