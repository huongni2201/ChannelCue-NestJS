// localStorage can throw (private mode, blocked storage); the UI must work without it.
export const readLocal = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
export const writeLocal = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* storage unavailable */ } };
