import { NewClientScreen } from "@/features/new-client/NewClientScreen";

/** Νέος πελάτης. `?name=` carries the name the lookup was asked about; the screen takes it as a prop. */
export default async function NewClientPage({ searchParams }: { searchParams: Promise<{ name?: string | string[] }> }) {
  const { name } = await searchParams;
  return <NewClientScreen {...(typeof name === "string" ? { initialName: name } : {})} />;
}
