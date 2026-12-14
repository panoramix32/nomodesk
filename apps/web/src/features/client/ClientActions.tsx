import type { Client } from "@nomodesk/shared";

export interface ClientActionsProps {
  client: Client;
  /** True when the client has at least one active matter. */
  hasActiveMatter: boolean;
}

/** Buttons beside the client name (new matter, new entry, edit). Empty in wave 1: filled by the wave 2 card. */
export function ClientActions(props: ClientActionsProps) {
  void props;
  return null;
}
