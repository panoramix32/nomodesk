"use client";
// The writes of the client forms and what they refresh. A create may be answered by nobody (network failure, 5xx) while the
// server did write: the screen therefore never repeats a create by itself (see NewClientScreen).
import type { ApiError } from "@nomodesk/api-client";
import type { Client, CreateClientRequest, UpdateClientRequest } from "@nomodesk/shared";
import { useMutation, useQueryClient, type QueryClient, type UseMutationResult } from "@tanstack/react-query";
import { clientCardKey } from "@/features/client/queries";
import { LOOKUP_QUERY_ROOT } from "@/features/lookup/queries";
import { CLIENTS_QUERY_KEY } from "@/features/new-matter/queries";
import { REGISTER_QUERY_KEY } from "@/features/register/queries";
import { api } from "@/lib/api";

/** Prefix of the cached answers of the duplicate hint (typed names; they would miss a client created since). */
export const DUPLICATES_QUERY_ROOT = ["clients", "duplicates"] as const;

/**
 * Everything that shows a client reads again: Φάκελοι (names, the clients without an active matter), the client list of the
 * pickers, the client's own card and the lookup. After an edit the matter pages and Σήμερα, which write the client's
 * name, are marked stale as well (`named`). Nothing else.
 */
export function refreshAfterClientWrite(queryClient: QueryClient, clientId: string | null, named: boolean): Promise<unknown> {
  queryClient.removeQueries({ queryKey: DUPLICATES_QUERY_ROOT });
  const stale = [
    queryClient.invalidateQueries({ queryKey: REGISTER_QUERY_KEY }),
    queryClient.invalidateQueries({ queryKey: CLIENTS_QUERY_KEY, exact: true }),
    queryClient.invalidateQueries({ queryKey: LOOKUP_QUERY_ROOT }),
  ];
  if (clientId) stale.push(queryClient.invalidateQueries({ queryKey: clientCardKey(clientId) }));
  if (named) {
    stale.push(queryClient.invalidateQueries({ queryKey: ["matter"] }), queryClient.invalidateQueries({ queryKey: ["today"] }));
  }
  return Promise.all(stale);
}

export function useCreateClient(): UseMutationResult<Client, ApiError, CreateClientRequest> {
  const queryClient = useQueryClient();
  return useMutation<Client, ApiError, CreateClientRequest>({
    mutationKey: ["client-create"],
    mutationFn: (body) => api.request("clientCreate", { body }),
    onSuccess: (client) => refreshAfterClientWrite(queryClient, client.id, false),
  });
}

export function useUpdateClient(clientId: string): UseMutationResult<Client, ApiError, UpdateClientRequest> {
  const queryClient = useQueryClient();
  return useMutation<Client, ApiError, UpdateClientRequest>({
    mutationKey: ["client-update", clientId],
    mutationFn: (body) => api.request("clientUpdate", { params: { clientId }, body }),
    onSuccess: () => refreshAfterClientWrite(queryClient, clientId, true),
  });
}
