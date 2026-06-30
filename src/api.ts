import { firebaseAuth } from "./firebase";

export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const headers = new Headers(init.headers || {});
  const currentUser = firebaseAuth?.currentUser;

  if (currentUser && !headers.has("Authorization")) {
    const token = await currentUser.getIdToken();
    headers.set("Authorization", `Bearer ${token}`);
  }

  return fetch(input, {
    ...init,
    headers
  });
}
