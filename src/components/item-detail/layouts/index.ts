import type { ComponentType } from "react";
import type { DetailStyleId } from "@/lib/detail-style";
import type { LayoutProps } from "../parts";
import { ClassicLayout } from "./classic";
import { DrawerLayout } from "./drawer";
import { MissionLayout } from "./mission";
import { GlassLayout } from "./glass";
import { BentoLayout } from "./bento";
import { BoardLayout, BriefLayout, DossierLayout } from "./signature";

const fade =
  "detail-anim data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 motion-reduce:animate-none";
const centred = `fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2 flex flex-col overflow-hidden outline-none data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95 ${fade}`;
const print = "item-detail-shell";

export const DETAIL_LAYOUTS: Record<
  DetailStyleId,
  { Layout: ComponentType<LayoutProps>; content: string; overlay: string; dark?: boolean }
> = {
  classic: {
    Layout: ClassicLayout,
    content: `${centred} ${print} w-[min(94vw,760px)] max-h-[min(92vh,760px)] rounded-xl border border-border bg-card shadow-2xl`,
    overlay: "bg-background/70 backdrop-blur-sm",
  },
  drawer: {
    Layout: DrawerLayout,
    content: `${fade} ${print} fixed inset-y-0 end-0 z-50 flex h-full w-full flex-col overflow-hidden border-s border-border bg-card shadow-2xl outline-none sm:w-[520px] data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right`,
    overlay: "bg-background/25",
  },
  mission: {
    Layout: MissionLayout,
    content: `${centred} ${print} w-[min(96vw,980px)] max-h-[92vh] rounded-xl border border-border bg-card shadow-2xl`,
    overlay: "bg-background/80 backdrop-blur-sm",
  },
  glass: {
    Layout: GlassLayout,
    content: `${centred} ${print} w-[min(94vw,720px)] max-h-[90vh] rounded-2xl border border-border/60 bg-card/70 shadow-2xl backdrop-blur-xl`,
    overlay: "bg-background/50 backdrop-blur-md",
  },
  bento: {
    Layout: BentoLayout,
    content: `${centred} ${print} w-[min(96vw,1100px)] max-h-[92vh] rounded-xl border border-border bg-card shadow-2xl`,
    overlay: "bg-background/70 backdrop-blur-sm",
  },
  brief: {
    Layout: BriefLayout,
    content: `${fade} ${print} fixed inset-y-0 end-0 z-50 flex h-full w-full flex-col overflow-hidden border-s border-border bg-background shadow-2xl outline-none sm:w-[480px] data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right`,
    overlay: "bg-background/30",
  },
  dossier: {
    Layout: DossierLayout,
    content: `${fade} ${print} fixed inset-y-0 end-0 z-50 flex h-full w-full flex-col overflow-hidden border-s border-border bg-card shadow-2xl outline-none sm:w-[500px] data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right`,
    overlay: "bg-background/30",
  },
  board: {
    Layout: BoardLayout,
    content: `${centred} ${print} w-[min(96vw,960px)] max-h-[92vh] rounded-2xl border border-border bg-card shadow-2xl`,
    overlay: "bg-background/70 backdrop-blur-sm",
  },
};
