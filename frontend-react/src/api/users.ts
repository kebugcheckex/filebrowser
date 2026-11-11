// Copied from frontend/src/api/users.ts as far as the UI uses it. Keep the
// copies in step.
import { fetchJSON, fetchURL } from "./utils";

export async function getAll() {
  return fetchJSON<IUser[]>(`/api/users`, {});
}

/**
 * Saves the `which` fields of `user`. Send only the fields being changed:
 * the server writes what `which` names from `data`, and a non-admin may
 * change only their own preferences. Sensitive fields need `currentPassword`.
 */
export async function update(
  user: Partial<IUser> & { id: number },
  which = ["all"],
  currentPassword: string | null = null
) {
  await fetchURL(`/api/users/${user.id}`, {
    method: "PUT",
    body: JSON.stringify({
      what: "user",
      which: which,
      ...(currentPassword != null ? { current_password: currentPassword } : {}),
      data: user,
    }),
  });
}
