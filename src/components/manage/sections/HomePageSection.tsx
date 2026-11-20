import { useAuth } from "@/lib/auth";
import { FeatureGate } from "@/lib/feature-provider";
import { HomePageBuilder } from "../HomePageBuilder";
export default function HomePageSection() {
  const { isAdmin } = useAuth();
  return isAdmin ? (
    <FeatureGate feature="appearance">
      <HomePageBuilder />
    </FeatureGate>
  ) : null;
}
