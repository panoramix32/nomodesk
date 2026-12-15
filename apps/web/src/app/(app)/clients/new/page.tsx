import { NewClientScreen } from "@/features/new-client/NewClientScreen";

/** The new-client page. `?name=` carries the name the lookup was asked about; the screen takes it as a prop. */
export default async function NewClientPage({ searchParams }: { searchParams: Promise<{ name?: string | string[] }> }) {
  const { name } = await searchParams;
  return <NewClientScreen {...(typeof name === "string" ? { initialName: name } : {})} />;
}
