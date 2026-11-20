import { ExcelImport } from "@/components/ExcelImport";
import { ImportLocal } from "@/components/ImportLocal";
import { BackupSection } from "@/components/BackupSection";
import { DemoDataSection } from "@/components/DemoDataSection";
import { FeatureGate } from "@/lib/feature-provider";
import { useAuth } from "@/lib/auth";

/** Excel import (editors with the feature), browser import, backup and Demo snapshots (admins). */
export default function ImportSection() {
  const { isAdmin, canEdit } = useAuth();
  return (
    <div className="manage-cards space-y-6">
      {canEdit && (
        <FeatureGate feature="excel_import">
          <ExcelImport />
        </FeatureGate>
      )}
      {isAdmin && (
        <>
          <ImportLocal />
          <FeatureGate feature="demo_data">
            <DemoDataSection />
          </FeatureGate>
          {/* Last: its Danger zone (restore) belongs at the bottom of the section. */}
          <BackupSection />
        </>
      )}
    </div>
  );
}
