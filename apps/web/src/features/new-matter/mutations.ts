"use client";
// "Άνοιγμα φακέλου": POST /matters. The server builds the steps from the template itself (the request carries none) and
// answers with the matter and its chain; the code in the answer is the one that counts, not the previewed one. After the
// write every cached read is marked stale (the register, the client card, Σήμερα, the lookup, the next code).
import type { ApiError } from "@nomodesk/api-client";
import type { MatterOpenedResponse, OpenMatterRequest } from "@nomodesk/shared";
import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { api } from "@/lib/api";

export function useOpenMatter(): UseMutationResult<MatterOpenedResponse, ApiError, OpenMatterRequest> {
  const queryClient = useQueryClient();
  return useMutation<MatterOpenedResponse, ApiError, OpenMatterRequest>({
    mutationKey: ["matter-open"],
    mutationFn: (body) => api.request("matterOpen", { body }),
    onSettled: () => {
      void queryClient.invalidateQueries();
    },
  });
}
