import { router, useLocalSearchParams } from "expo-router";
import { ProviderSettings } from "../../src/ui/provider-settings";

// One provider's connection and models.
export default function ProviderScreen() {
  const { providerId } = useLocalSearchParams<{ providerId: string }>();
  return <ProviderSettings key={providerId} providerId={providerId} onBack={() => router.back()} />;
}
