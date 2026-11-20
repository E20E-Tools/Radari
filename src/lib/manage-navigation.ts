/** Navigation affordance only; existing server and route gates still enforce access. */
export function canShowManage({
  signedIn,
  canEdit,
  loading,
}: {
  signedIn: boolean;
  canEdit: boolean;
  loading: boolean;
}) {
  return signedIn && canEdit && !loading;
}

/** Header/mobile/palette link: admins see "Settings", editors "Manage technologies". */
export function manageLink(access: {
  signedIn: boolean;
  canEdit: boolean;
  loading: boolean;
  isAdmin: boolean;
}): { to: "/manage"; label: string } | null {
  if (!canShowManage(access)) return null;
  return { to: "/manage", label: access.isAdmin ? "Settings" : "Manage technologies" };
}
