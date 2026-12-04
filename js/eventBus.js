
// Tiny publish/subscribe hub: modules talk through named events, never by importing each other's internals.
const handlers = {};

// Passwords and emails must never appear in the browser console.
const SECRET = ['p', 'p2', 'e'];
const safe = data => data && typeof data === 'object' && !Array.isArray(data)
  ? Object.fromEntries(Object.entries(data).map(([k, v]) => [k, SECRET.includes(k) ? '(hidden)' : v]))
  : data;

export const bus = {
  on(name, fn) { (handlers[name] ||= []).push(fn); },
  emit(name, data) {
    console.log('EVENT:', name, safe(data));          // press F12 to watch the events while playing
    // One broken handler must not stop the other handlers of the same event.
    (handlers[name] || []).forEach(fn => { try { fn(data); } catch (e) { console.error('Handler for ' + name + ' failed:', e); } });
  }
};
