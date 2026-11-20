/** Guest entry is an entry-screen choice, not a public-data authorization boundary. */
export function isGuestEntryEnabled(value: boolean | undefined): boolean {
  return value !== false;
}

export function canEnterHome(signedIn: boolean, guestEntered: boolean, enabled: boolean): boolean {
  return signedIn || (enabled && guestEntered);
}
