"use client";
import type { Client } from "@nomodesk/shared";
import { ClientDataControls } from "@/features/privacy/ClientDataControls";

export interface ClientDangerZoneProps {
  client: Client;
}

/**
 * Data controls at the foot of the card: the export of the client and its deletion (S-WEB-22). Administrators only;
 * nothing is rendered for anyone else or while the role is not known yet.
 */
export function ClientDangerZone({ client }: ClientDangerZoneProps) {
  return <ClientDataControls client={client} />;
}
