"use client";
// The reads of the users section. An administrator reads GET /users (users active and inactive, open invitations, and the
// external associates); anyone else is refused there, so a colleague reads the people list of the shell (GET /people,
// active people only) through `usePeopleList`, the one owner of that key. Neither request is sent while the role is unknown.
import type { MeResponse, UserListResponse } from "@nomodesk/shared";
import { useQuery, type QueryClient, type UseQueryResult } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { ME_QUERY_KEY } from "@/lib/me";
import { PEOPLE_LIST_KEY } from "@/lib/people";

export const SETTINGS_ROOT = ["settings"] as const;
export const USERS_QUERY_KEY = [...SETTINGS_ROOT, "users", "list"] as const;

export function fetchUsers(): Promise<UserListResponse> {
  return api.request("usersList");
}

export function useUsersList(enabled: boolean): UseQueryResult<UserListResponse> {
  return useQuery({ queryKey: USERS_QUERY_KEY, queryFn: fetchUsers, enabled });
}

/** Reads the list again now, bypassing the cache (after a write nobody answered). */
export function reloadUsers(queryClient: QueryClient): Promise<UserListResponse> {
  return queryClient.fetchQuery({ queryKey: USERS_QUERY_KEY, queryFn: fetchUsers, staleTime: 0 });
}

/**
 * After a write on a person: this list, the people pickers of every other screen (names, rates, the external associates of
 * a matter) and, when the signed-in person changed herself, her role.
 *
 * `ownRole`: the signed-in person changed her own administrator or active flag. Her role is read first and the admin-only
 * list is read again only if she is still an administrator; otherwise GET /users would answer 403 and the section would
 * show an error before it switches to the read-only view. The list is then only marked stale (never refetched here).
 */
export async function refreshAfterPersonWrite(
  queryClient: QueryClient,
  options: { self?: boolean; ownRole?: boolean } = {},
): Promise<unknown> {
  if (options.ownRole) {
    await queryClient.cancelQueries({ queryKey: USERS_QUERY_KEY, exact: true });
    await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY, exact: true });
    const me = queryClient.getQueryData<MeResponse>(ME_QUERY_KEY);
    const stillAdmin = me?.person.isAdmin === true && me.person.active;
    return Promise.all([
      queryClient.invalidateQueries({
        queryKey: USERS_QUERY_KEY,
        exact: true,
        refetchType: stillAdmin ? "active" : "none",
      }),
      queryClient.invalidateQueries({ queryKey: PEOPLE_LIST_KEY, exact: true }),
    ]);
  }
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: USERS_QUERY_KEY, exact: true }),
    queryClient.invalidateQueries({ queryKey: PEOPLE_LIST_KEY, exact: true }),
    options.self ? queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY, exact: true }) : Promise.resolve(),
  ]);
}
