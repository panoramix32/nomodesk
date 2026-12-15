import { ClientCard } from "@/features/client/ClientCard";
import { NewMatterButton } from "@/features/new-client/EntryButtons";

export default async function ClientPage({ params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = await params;
  return <ClientCard clientId={clientId} emptyAction={<NewMatterButton clientId={clientId} variant="primary" />} />;
}
