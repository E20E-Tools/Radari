import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { RotateCcw } from "lucide-react";
import { useUiText } from "@/lib/i18n";

export function SectionFailed({ onRetry }: { onRetry: () => void }) {
  const { tx } = useUiText();
  return (
    <div role="alert" className="space-y-3 border-s-2 border-destructive p-4">
      <p className="font-medium">{tx("This section could not load.")}</p>
      <Button variant="outline" onClick={onRetry}>
        <RotateCcw className="size-4" /> {tx("Retry")}
      </Button>
    </div>
  );
}

export class SectionBoundary extends Component<
  {
    children: ReactNode;
    onRetry: () => void;
  },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return <SectionFailed onRetry={this.props.onRetry} />;
  }
}
