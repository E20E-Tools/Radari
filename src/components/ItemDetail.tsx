import { useRef } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import type { RadarItem, Category } from "@/lib/radar-types";
import { useItemDetailModel } from "@/components/item-detail/use-item-detail-model";
import { DETAIL_LAYOUTS } from "@/components/item-detail/layouts";
import { useDetailStyle } from "@/components/item-detail/use-detail-style";

/**
 * One Radix Dialog shell (focus trap, Esc, focus return to the opener) around
 * one of five layouts. All data, actions and gates come from useItemDetailModel.
 */
export function ItemDetail({
  item,
  onClose,
  frozen = false,
  categories,
}: {
  item: RadarItem | null;
  onClose: () => void;
  frozen?: boolean;
  categories?: Category[] | undefined;
}) {
  const opener = useRef<Element | null>(null);
  const m = useItemDetailModel(item, { frozen, categories });
  const style = useDetailStyle();
  const { Layout, content, overlay, dark } = DETAIL_LAYOUTS[style];

  return (
    <DialogPrimitive.Root
      open={!!item}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className={`detail-anim fixed inset-0 z-50 ${overlay} data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 motion-reduce:animate-none print:hidden`}
        />
        {m && (
          <DialogPrimitive.Content
            data-detail-style={style}
            onOpenAutoFocus={() => {
              opener.current = document.activeElement;
            }}
            onCloseAutoFocus={(event) => {
              const target = opener.current;
              if (
                target?.isConnected &&
                (target instanceof HTMLElement || target instanceof SVGElement)
              ) {
                event.preventDefault();
                target.focus();
              }
            }}
            className={`${content} ${dark ? "dark text-foreground" : ""}`}
          >
            <Layout m={m} onClose={onClose} />
          </DialogPrimitive.Content>
        )}
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
