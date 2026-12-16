"use client";
// The writes on an entry. Each one refreshes exactly the queries that show it (invalidate.ts). The callers guard
// against a second request while one is in flight; `isPending` is only for what the button says.
import { isApiError, type ApiError } from "@nomodesk/api-client";
import type { CreateEventRequest, EventCreatedResponse, TimelineEvent, UpdateEventRequest } from "@nomodesk/shared";
import { useMutation, useQueryClient, type QueryClient, type UseMutationResult } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { timelineQueryKey, type TimelinePages } from "@/features/matter/queries";
import { invalidateAfterEventWrite } from "./invalidate";
import { uploadsOf } from "./uploads";

/** The entry was changed or removed by somebody else (404, 409): the timeline is read again so the stale entry does not linger. */
function readAgainWhenStale(queryClient: QueryClient, matterId: string, error: ApiError): void {
  if (error.status === 404 || error.status === 409) void invalidateAfterEventWrite(queryClient, matterId);
}

/** One save: the request and the Idempotency-Key of this draft (the composer keeps the key, see keys.ts). */
export interface CreateEventCall {
  body: CreateEventRequest;
  idempotencyKey: string;
}

export function useCreateEvent(
  matterId: string,
): UseMutationResult<EventCreatedResponse, ApiError, CreateEventCall> {
  const queryClient = useQueryClient();
  return useMutation<EventCreatedResponse, ApiError, CreateEventCall>({
    mutationFn: ({ body, idempotencyKey }) => api.request("eventCreate", { params: { matterId }, body, idempotencyKey }),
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

/** The cached timeline without the file: the entry shows the removal at once, and the read that follows changes nothing visible. */
export function dropAttachmentFromTimeline(queryClient: QueryClient, matterId: string, attachmentId: string): void {
  queryClient.setQueryData<TimelinePages>(timelineQueryKey(matterId), (data) =>
    data && {
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        events: page.events.map((event) =>
          event.attachments.some((file) => file.id === attachmentId)
            ? { ...event, attachments: event.attachments.filter((file) => file.id !== attachmentId) }
            : event,
        ),
      })),
    },
  );
}

/**
 * Removes one stored file (`DELETE /attachments/:id`), once per call: a failure is never repeated by itself. A 404 means the
 * file is already gone (removed by somebody else, or by an earlier request whose answer was lost) and counts as removed.
 */
export function useRemoveAttachment(matterId: string): UseMutationResult<null, ApiError, string> {
  const queryClient = useQueryClient();
  return useMutation<null, ApiError, string>({
    mutationFn: async (attachmentId) => {
      try {
        return await api.request("attachmentDelete", { params: { attachmentId } });
      } catch (error) {
        if (isApiError(error) && error.status === 404) return null;
        throw error;
      }
    },
    onSuccess: (_, attachmentId) => {
      dropAttachmentFromTimeline(queryClient, matterId, attachmentId);
      void invalidateAfterEventWrite(queryClient, matterId);
    },
  });
}
