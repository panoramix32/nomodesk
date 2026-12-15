import { NewClientButton, NewMatterButton } from "@/features/new-client/EntryButtons";
import { RegisterScreen } from "@/features/register/RegisterScreen";

export default function RegisterPage() {
  return (
    <RegisterScreen
      actions={
        <>
          <NewClientButton />
          <NewMatterButton />
        </>
      }
      emptyAction={<NewMatterButton variant="link" />}
    />
  );
}
