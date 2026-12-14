import type { Client } from "@nomodesk/shared";

export interface ClientDangerZoneProps {
  client: Client;
}

/** Data controls at the foot of the card (export, deletion). Empty in wave 1: filled by the wave 3 card. */
export function ClientDangerZone(props: ClientDangerZoneProps) {
  void props;
  return null;
}
