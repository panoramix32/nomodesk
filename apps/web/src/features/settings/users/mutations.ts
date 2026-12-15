"use client";
// The writes of the users section. Mutation keys live under the `settings` root. A refusal for lack of rights means the role
// changed under an open page: the role is read again so the controls go.
import type { ApiError } from "@nomodesk/api-client";
import type {
  InviteUserRequest,
  InviteUserResponse,
  Person,
  SaveExternalRequest,
  UpdateUserRequest,
  User,
  UserListResponse,
} from "@nomodesk/shared";
import { useMutation, useQueryClient, type QueryClient, type UseMutationResult } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { ME_QUERY_KEY } from "@/lib/me";
import { SETTINGS_ROOT, USERS_QUERY_KEY, refreshAfterPersonWrite } from "./queries";

function refreshRoleOnForbidden(queryClient: QueryClient, error: ApiError): void {
  if (error.status === 403) void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
}

/** Puts the saved user into the cached list at once (the table shows the answer), before the list is read again. */
function storeUser(queryClient: QueryClient, user: User): void {
  queryClient.setQueryData<UserListResponse>(USERS_QUERY_KEY, (list) =>
    list ? { ...list, users: list.users.map((entry) => (entry.id === user.id ? user : entry)) } : list,
  );
}

function storeExternal(queryClient: QueryClient, person: Person): void {
  queryClient.setQueryData<UserListResponse>(USERS_QUERY_KEY, (list) => {
    if (!list) return list;
    const known = list.externals.some((entry) => entry.id === person.id);
    return {
      ...list,
      externals: known
        ? list.externals.map((entry) => (entry.id === person.id ? person : entry))
        : [...list.externals, person],
    };
  });
}

export function useInviteUser(): UseMutationResult<InviteUserResponse, ApiError, InviteUserRequest> {
  const queryClient = useQueryClient();
  return useMutation<InviteUserResponse, ApiError, InviteUserRequest>({
    mutationKey: [...SETTINGS_ROOT, "user-invite"],
    mutationFn: (body) => api.request("userInvite", { body }),
    onSuccess: () => refreshAfterPersonWrite(queryClient),
    onError: (error) => refreshRoleOnForbidden(queryClient, error),
  });
}

export function useUpdateUser(
  personId: string,
  selfId: string | undefined,
): UseMutationResult<User, ApiError, UpdateUserRequest> {
  const queryClient = useQueryClient();
  return useMutation<User, ApiError, UpdateUserRequest>({
    mutationKey: [...SETTINGS_ROOT, "user-update", personId],
    mutationFn: (body) => api.request("userUpdate", { params: { personId }, body }),
    onSuccess: (user, body) => {
      storeUser(queryClient, user);
      const self = personId === selfId;
      const ownRole = self && (body.isAdmin !== undefined || body.active !== undefined);
      return refreshAfterPersonWrite(queryClient, { self, ownRole });
    },
    onError: (error) => refreshRoleOnForbidden(queryClient, error),
  });
}

export function useResendInvite(personId: string): UseMutationResult<null, ApiError, void> {
  const queryClient = useQueryClient();
  return useMutation<null, ApiError, void>({
    mutationKey: [...SETTINGS_ROOT, "user-resend-invite", personId],
    mutationFn: () => api.request("userResendInvite", { params: { personId } }),
    onError: (error) => refreshRoleOnForbidden(queryClient, error),
  });
}

export function useCreateExternal(): UseMutationResult<Person, ApiError, SaveExternalRequest> {
  const queryClient = useQueryClient();
  return useMutation<Person, ApiError, SaveExternalRequest>({
    mutationKey: [...SETTINGS_ROOT, "external-create"],
    mutationFn: (body) => api.request("externalCreate", { body }),
    onSuccess: (person) => {
      storeExternal(queryClient, person);
      return refreshAfterPersonWrite(queryClient);
    },
    onError: (error) => refreshRoleOnForbidden(queryClient, error),
  });
}

export function useUpdateExternal(personId: string): UseMutationResult<Person, ApiError, SaveExternalRequest> {
  const queryClient = useQueryClient();
  return useMutation<Person, ApiError, SaveExternalRequest>({
    mutationKey: [...SETTINGS_ROOT, "external-update", personId],
    mutationFn: (body) => api.request("externalUpdate", { params: { personId }, body }),
    onSuccess: (person) => {
      storeExternal(queryClient, person);
      return refreshAfterPersonWrite(queryClient);
    },
    onError: (error) => refreshRoleOnForbidden(queryClient, error),
  });
}
