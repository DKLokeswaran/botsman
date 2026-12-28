import { router } from "expo-router";
import { Note, Page } from "../src/ui/page";
import { ProviderList } from "../src/ui/provider-list";

// Every model provider with its status, each opening its own screen.
export default function ProvidersScreen() {
  return (
    <Page title="Model providers">
      <Note>Keys and sign-ins are stored on the server, sealed, and can't be viewed again.</Note>
      <ProviderList onOpen={(providerId) => router.push({ pathname: "/provider/[providerId]", params: { providerId } })} />
    </Page>
  );
}
