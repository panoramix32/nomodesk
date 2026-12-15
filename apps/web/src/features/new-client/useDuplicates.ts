"use client";
// The hint "already exists": clients whose name looks like the one typed. GET /clients/duplicates is audited, so it is asked
// 300 ms after the last key, only for a name of at least 4 normalised characters, and once per distinct name.
import type { ClientDuplicatesResponse } from "@nomodesk/shared";
import { normalizeGreek } from "@nomodesk/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { DUPLICATES_QUERY_ROOT } from "./mutations";
import { cleanName } from "./form";

export const DUPLICATES_DEBOUNCE_MS = 300;
/** The API answers an empty list below this many normalised characters; asking would only write an audit row. */
export const DUPLICATES_MIN_LENGTH = 4;
const NAME_MAX = 200;

export function duplicatesQueryKey(name: string) {
  return [...DUPLICATES_QUERY_ROOT, name] as const;
}

/** The name as it is asked about, or null when it is too short to ask. */
export function duplicateProbe(value: string): string | null {
  const name = cleanName(value).slice(0, NAME_MAX);
  return normalizeGreek(name).length >= DUPLICATES_MIN_LENGTH ? name : null;
}

export interface DuplicateHint {
  /** The hits for the name typed now; empty while the answer for it is on its way or the name is too short. */
  hits: ClientDuplicatesResponse["clients"];
  failed: boolean;
  retry: () => void;
}

export function useDuplicates(typed: string): DuplicateHint {
  const probe = duplicateProbe(typed);
  const [settled, setSettled] = useState<string | null>(probe);
  useEffect(() => {
    if (probe === settled) return undefined;
    const timer = setTimeout(() => setSettled(probe), DUPLICATES_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [probe, settled]);
  const query = useQuery({
    queryKey: duplicatesQueryKey(settled ?? ""),
    queryFn: () => api.request("clientDuplicates", { query: { name: settled as string } }),
    enabled: settled !== null,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const current = probe !== null && probe === settled;
  return {
    hits: current ? (query.data?.clients ?? []) : [],
    failed: current && query.isError,
    retry: () => void query.refetch(),
  };
}
