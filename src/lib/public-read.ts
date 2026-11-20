/** Full (role-holder) data is read only with a session and never on the embed page. */
export function readsFullData(pathname: string, hasSession: boolean): boolean {
  return hasSession && !/^\/embed\/?$/.test(pathname);
}
