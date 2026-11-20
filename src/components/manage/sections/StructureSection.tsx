import { QuadrantsEditor } from "@/components/QuadrantsEditor";
import { useAuth } from "@/lib/auth";

export default function StructureSection() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  return (
    <div className="manage-cards">
      <QuadrantsEditor />
    </div>
  );
}
