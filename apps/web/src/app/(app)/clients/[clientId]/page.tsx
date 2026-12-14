import { ClientCard } from "@/features/client/ClientCard";

export default async function ClientPage({ params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = await params;
  return <ClientCard clientId={clientId} />;
}
