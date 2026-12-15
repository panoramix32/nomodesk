"use client";
// The three writes on an entry. Each one refreshes exactly the queries that show it (invalidate.ts). The callers guard
// against a second request while one is in flight; `isPending` is only for what the button says.
import type { ApiError } from "@nomodesk/api-client";
import type { CreateEventRequest, EventCreatedResponse, TimelineEvent, UpdateEventRequest } from "@nomodesk/shared";
import { useMutation, useQueryClient, type QueryClient, type UseMutationResult } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { invalidateAfterEventWrite } from "./invalidate";
import { uploadsOf } from "./uploads";

/** The entry was changed or removed by somebody else (404, 409): the timeline is read again so the stale entry does not linger. */
function readAgainWhenStale(queryClient: QueryClient, matterId: string, error: ApiError): void {
  if (error.status === 404 || error.status === 409) void invalidateAfterEventWrite(queryClient, matterId);
}

export function useCreateEvent(
  matterId: string,
): UseMutationResult<EventCreatedResponse, ApiError, CreateEventRequest> {
  const queryClient = useQueryClient();
  return useMutation<EventCreatedResponse, ApiError, CreateEventRequest>({
    mutationFn: (body) => api.request("eventCreate", { params: { matterId }, body }),
    // A failed save changes nothing on any screen, so only a saved entry refreshes anything.
    onSuccess: () => {
      void invalidateAfterEventWrite(queryClient, matterId);
    },
  });
}

export function useUpdateEvent(
  matterId: string,
  eventId: string,
): UseMutationResult<TimelineEvent, ApiError, UpdateEventRequest> {
  const queryClient = useQueryClient();
  return useMutation<TimelineEvent, ApiError, UpdateEventRequest>({
    mutationFn: (body) => api.request("eventUpdate", { params: { eventId }, body }),
    onSuccess: () => {
      void invalidateAfterEventWrite(queryClient, matterId);
    },
    onError: (error) => readAgainWhenStale(queryClient, matterId, error),
  });
}

export function useDeleteEvent(matterId: string, eventId: string): UseMutationResult<null, ApiError, void> {
  const queryClient = useQueryClient();
  return useMutation<null, ApiError, void>({
    mutationFn: () => api.request("eventDelete", { params: { eventId } }),
    onSuccess: () => {
      // Its files went with it; a file still waiting to be retried has no entry to go back to.
      uploadsOf(queryClient).clear(eventId);
      void invalidateAfterEventWrite(queryClient, matterId);
    },
    onError: (error) => readAgainWhenStale(queryClient, matterId, error),
  });
}
