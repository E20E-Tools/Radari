import { useI18n } from "@/lib/i18n";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { RotateCcw, Save, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import { useDraftGuard } from "./unsaved-context";
import { DangerZone, SettingsCard } from "./settings-ui";
import { HomeBlockProperties, HomeGlobalProperties } from "./HomeBlockProperties";
import { EntryScreen } from "@/components/WelcomeGate";
import { HomePreviewContext } from "@/components/home/home-layout-context";
import { RadarPage } from "@/routes/index";
import { useRadarStore } from "@/lib/radar-store";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import { getHomeLayout, saveHomeLayout, type HomeAction } from "@/lib/home-layout.functions";
import {
  CRITICAL_BLOCKS,
  defaultHomeLayout,
  emptyHomeConfig,
  moveHomeBlock,
  sanitizeHomeLayout,
  assertHomeImagesAllowed,
  isDefaultHomeScreen,
  type HomeBlock,
  type HomeConfig,
  type HomeLayout,
  type HomeScreenId,
} from "@/lib/home-layout";
import { runSave } from "@/lib/mutation";
import { BRAND_BUCKET, BRAND_PATH, checkLogoUpload, newBrandFileName } from "@/lib/brand-logo";
import { resizeLogo } from "@/lib/logo-resize";
import { supabase } from "@/integrations/supabase/client";
import { useTheme } from "@/lib/theme";
import { useBeforeUnloadGuard, useCanvasZoom } from "./home-builder-hooks";
import { HomeBlockList, HomeCanvasBlock } from "./HomeBuilderBlocks";
import { HomeHistoryDialog, HomeResetDialog } from "./HomeBuilderDialogs";
import { HomeBuilderToolbar } from "./HomeBuilderToolbar";
import { ALL_THEME_FONTS, loadFonts } from "@/lib/theme-fonts";

export function HomePageBuilder() {
  // The canvas previews themes and block fonts the page itself may not use; load them all here.
  useEffect(() => loadFonts(ALL_THEME_FONTS), []);
  const { tx } = useI18n();
  const { isAdmin, user } = useAuth();
  const features = useFeatures();
  const { refresh } = useRadarStore();
  const loadFn = useServerFn(getHomeLayout);
  const saveFn = useServerFn(saveHomeLayout);
  const [config, setConfig] = useState<HomeConfig>(emptyHomeConfig);
  const [layout, setLayout] = useState<HomeLayout>(defaultHomeLayout);
  const [baseline, setBaseline] = useState<HomeLayout>(defaultHomeLayout);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [screen, setScreen] = useState<HomeScreenId>("entry");
  const [device, setDevice] = useState<"desktop" | "tablet" | "mobile">("desktop");
  // Preview starts in the site's current light/dark mode until the admin switches it.
  const siteTheme = useTheme().theme;
  const [darkChoice, setDark] = useState<boolean | null>(null);
  const dark = darkChoice ?? siteTheme === "dark";
  const [visitor, setVisitor] = useState(false);
  const [originalView, setOriginalView] = useState(false);
  const [panel, setPanel] = useState("blocks");
  const canvasRef = useRef<HTMLElement>(null);
  const [zoom, setZoom] = useCanvasZoom(canvasRef, device, panel);
  const [selected, setSelected] = useState<string | null>("entry-title");
  const [past, setPast] = useState<HomeLayout[]>([]);
  const [future, setFuture] = useState<HomeLayout[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetText, setResetText] = useState("");
  const [previewVersion, setPreviewVersion] = useState<HomeLayout | null>(null);
  const stamp = useRef<string | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const actor = useRef(user?.id);
  actor.current = user?.id;
  const loadRef = useRef(loadFn);
  loadRef.current = loadFn;
  const uploads = useRef(new Set<string>());
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const { confirm, confirmationDialog } = useConfirmDialog();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  useEffect(() => {
    let active = true;
    setLoading(true);
    loadRef
      .current()
      .then((r) => {
        if (!active) return;
        setReady(r.ready);
        stamp.current = r.stamp;
        setConfig(r.config);
        const next = r.config.draft ?? r.config.published ?? defaultHomeLayout();
        setLayout(next);
        setBaseline(next);
      })
      .catch(() => {
        if (active)
          setError(
            "Could not load saved layouts. The default preview is available; saving is disabled.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id]);
  useEffect(
    () => () => {
      if (uploads.current.size)
        void supabase.storage.from(BRAND_BUCKET).remove([...uploads.current]);
    },
    [],
  );
  const dirty = JSON.stringify(layout) !== JSON.stringify(baseline);
  const discard = () => {
    setLayout(baseline);
    setPast([]);
    setFuture([]);
    setError("");
    if (uploads.current.size) {
      void supabase.storage.from(BRAND_BUCKET).remove([...uploads.current]);
      uploads.current.clear();
    }
  };
  useDraftGuard("home-page", dirty, discard);
  useBeforeUnloadGuard(dirty);
  if (!isAdmin || !features.allowed("appearance")) return null;
  const edit = (next: HomeLayout) => {
    setPast((p) => [...p.slice(-49), layout]);
    setFuture([]);
    setLayout(next);
    setPreviewVersion(null);
    setError("");
  };
  const updateBlock = (block: HomeBlock) =>
    edit({
      ...layout,
      screens: {
        ...layout.screens,
        [screen]: {
          ...layout.screens[screen],
          blocks: layout.screens[screen].blocks.map((b) => (b.id === block.id ? block : b)),
        },
      },
    });
  const blocks = [...layout.screens[screen].blocks].sort((a, b) => a.order - b.order);
  const active = blocks.filter((b) => !b.removed);
  const selectedBlock = blocks.find((b) => b.id === selected);
  const move = (b: HomeBlock, step: number) =>
    edit(moveHomeBlock(layout, screen, b.id, blocks.findIndex((x) => x.id === b.id) + step));
  const dragEnd = ({ active: dragged, over }: DragEndEvent) => {
    if (!over || dragged.id === over.id) return;
    const id = String(dragged.id).split(":")[1],
      target = String(over.id).split(":")[1];
    if (id)
      edit(
        moveHomeBlock(
          layout,
          screen,
          id,
          blocks.findIndex((b) => b.id === target),
        ),
      );
  };
  const visibility = async (b: HomeBlock, removed = false) => {
    if (
      (b.visible || removed) &&
      CRITICAL_BLOCKS.includes(b.id) &&
      !(await confirm(
        tx(
          "This is a critical home-page control. Hide it? Sign-in remains reachable and guest access rules remain unchanged.",
        ),
        { title: tx("Hide critical block"), reversible: true, confirmLabel: tx("Hide block") },
      ))
    )
      return;
    updateBlock({ ...b, visible: removed ? false : !b.visible, removed });
  };
  const add = (type: HomeBlock["type"], copy?: HomeBlock) => {
    if (blocks.length >= 60) {
      setError("Maximum 60 blocks per screen, including removed blocks.");
      return;
    }
    const id = `custom-${crypto.randomUUID()}`;
    const block: HomeBlock = copy
      ? {
          ...copy,
          id,
          type: copy.type === "builtin" ? "card" : copy.type,
          props: { ...copy.props },
          visible: true,
          removed: false,
          order: blocks.length,
        }
      : {
          id,
          type,
          visible: true,
          removed: false,
          order: blocks.length,
          desktop: { span: 12, align: "stretch" },
          tablet: { span: 12, align: "stretch" },
          mobile: { span: 12, align: "stretch" },
          style: {},
          props:
            type === "image"
              ? { alt: "", src: "" }
              : {
                  title: `New ${type}`,
                  text: type === "text" || type === "card" || type === "callout" ? "" : undefined,
                },
        };
    edit({
      ...layout,
      screens: {
        ...layout.screens,
        [screen]: { ...layout.screens[screen], blocks: [...blocks, block] },
      },
    });
    setSelected(id);
  };
  const save = async (action: HomeAction, next = layout, version?: string) => {
    if (!ready || busy) return;
    let clean: HomeLayout;
    try {
      clean = sanitizeHomeLayout(next);
      if (action !== "reset") assertHomeImagesAllowed(clean);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid layout");
      return;
    }
    const origin = actor.current;
    setBusy(true);
    setError("");
    const work = queue.current.then(async () => {
      if (actor.current !== origin) return;
      const r = await runSave(
        async () => ({
          data: await saveFn({
            data: {
              layout: clean,
              stamp: stamp.current,
              action,
              version,
              confirmation: action === "reset" ? resetText : undefined,
            },
          }),
          error: null,
        }),
        { idempotent: false },
      );
      if (actor.current !== origin) return;
      if (!r.ok) {
        setError(r.failure.message);
        return;
      }
      const result = r.value;
      stamp.current = result.updated_at;
      setConfig(result.value);
      setLayout(clean);
      setBaseline(clean);
      setPast([]);
      setFuture([]);
      uploads.current.clear();
      toast.success(
        action === "draft" || action === "import"
          ? tx("Draft saved — visitors are unchanged.")
          : tx("Home layout published."),
      );
      await refresh();
    });
    queue.current = work;
    try {
      await work;
    } finally {
      setBusy(false);
    }
  };
  const publish = async () => {
    if (
      await confirm(
        tx(
          "Publish this home layout for all visitors? Technology data and access settings are unchanged.",
        ),
        { title: tx("Publish home layout"), reversible: true, confirmLabel: tx("Publish layout") },
      )
    )
      await save("publish");
  };
  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedBlock) return;
    const id = selectedBlock.id;
    try {
      const image = await resizeLogo(file);
      const problem = checkLogoUpload(image);
      if (problem) throw new Error(problem);
      const name = newBrandFileName(image.type);
      const { error: uploadError } = await supabase.storage
        .from(BRAND_BUCKET)
        .upload(name, image, { contentType: image.type, upsert: false });
      if (uploadError) throw new Error("Image upload failed");
      uploads.current.add(name);
      const current = layoutRef.current;
      edit({
        ...current,
        screens: {
          ...current.screens,
          [screen]: {
            ...current.screens[screen],
            blocks: current.screens[screen].blocks.map((b) =>
              b.id === id ? { ...b, props: { ...b.props, src: `${BRAND_PATH}${name}` } } : b,
            ),
          },
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    }
  };
  const exportLayout = () => {
    const blob = new Blob([JSON.stringify(sanitizeHomeLayout(layout), null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "home-layout.json";
    a.click();
    URL.revokeObjectURL(url);
  };
  const importLayout = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 256000) throw new Error("Layout JSON must be below 256 KB");
      const next = sanitizeHomeLayout(JSON.parse(await file.text()));
      edit(next);
      if (ready) await save("import", next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid JSON");
    }
  };
  const shownLayout = previewVersion ?? layout;
  const decorate = (b: HomeBlock, content: ReactNode) => (
    <HomeCanvasBlock
      block={b}
      selected={selected === b.id}
      device={device}
      onSelect={() => setSelected(b.id)}
      onChange={updateBlock}
    >
      {content}
    </HomeCanvasBlock>
  );
  return (
    <SettingsCard
      layout="stack"
      title={tx("Layout builder")}
      description={
        <>
          {tx(
            "Arrange the Entry and Radar screens; drafts stay private until you publish. Logo and footer live in",
          )}{" "}
          <Link
            to="/manage"
            search={{ section: "site-look", tab: "identity" }}
            className="underline"
          >
            {tx("Name, logo & About")}
          </Link>
          {tx(", the header menu in")}{" "}
          <Link to="/manage" search={{ section: "site-look", tab: "menu" }} className="underline">
            {tx("Top menu")}
          </Link>
          .
        </>
      }
      actions={
        <>
          <Button variant="outline" size="sm" disabled={busy || !dirty} onClick={discard}>
            <Undo2 className="size-4" />
            {tx("Discard")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!ready || busy || loading}
            onClick={() => save("draft")}
          >
            <Save className="size-4" />
            {tx("Save draft")}
          </Button>
          <Button size="sm" disabled={!ready || busy || loading} onClick={publish}>
            {tx("Publish")}
          </Button>
        </>
      }
    >
      {confirmationDialog}
      {!ready && !loading && (
        <p role="status" className="rounded-md border border-border bg-muted p-3 text-sm">
          {tx(
            "Preview only — saving drafts and publishing need approval to activate the staged database changes.",
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="break-words text-sm text-destructive">
          {error}
        </p>
      )}
      <HomeBuilderToolbar
        screen={screen}
        onScreenChange={(v) => {
          setScreen(v);
          setSelected(null);
        }}
        device={device}
        onDeviceChange={setDevice}
        dark={dark}
        onToggleDark={() => setDark(!dark)}
        canUndo={past.length > 0}
        onUndo={() => {
          const prior = past.at(-1);
          if (!prior) return;
          setFuture((f) => [layout, ...f]);
          setPast((p) => p.slice(0, -1));
          setLayout(prior);
        }}
        canRedo={future.length > 0}
        onRedo={() => {
          const next = future[0];
          if (!next) return;
          setPast((p) => [...p, layout]);
          setFuture((f) => f.slice(1));
          setLayout(next);
        }}
        zoom={zoom}
        onZoom={setZoom}
        visitor={visitor}
        onToggleVisitor={() => setVisitor(!visitor)}
        showCompare={isDefaultHomeScreen(shownLayout, screen)}
        originalView={originalView}
        onToggleCompare={() => {
          setOriginalView(!originalView);
          setVisitor(true);
        }}
        onHistory={() => setHistoryOpen(true)}
        onExport={exportLayout}
        onImport={importLayout}
      />
      <div className="home-builder-switch flex-wrap gap-2">
        {["blocks", "canvas", "properties", "preview"].map((p) => (
          <Button
            key={p}
            variant="outline"
            aria-pressed={panel === p}
            onClick={() => setPanel(p)}
            className={p === "canvas" ? "hidden md:inline-flex" : ""}
          >
            {p === "preview" ? tx("Read-only preview") : p[0]?.toUpperCase() + p.slice(1)}
          </Button>
        ))}
      </div>
      <DndContext sensors={sensors} onDragEnd={dragEnd}>
        <div className="home-builder-panes" data-panel={panel}>
          <section
            aria-label={tx("Block list")}
            className="min-w-0 space-y-2 border-e border-border pe-3"
          >
            <HomeBlockList
              blocks={blocks}
              active={active}
              selected={selected}
              onSelect={setSelected}
              onAdd={add}
              onMove={move}
              onVisibility={visibility}
              onChange={updateBlock}
              onDelete={(b) =>
                edit({
                  ...layout,
                  screens: {
                    ...layout.screens,
                    [screen]: {
                      ...layout.screens[screen],
                      blocks: blocks
                        .filter((x) => x.id !== b.id)
                        .map((x, order) => ({ ...x, order })),
                    },
                  },
                })
              }
            />
          </section>
          <section
            ref={canvasRef}
            aria-label={tx("Live home canvas")}
            className="home-builder-canvas min-w-0 overflow-auto bg-muted p-2"
          >
            <HomePreviewContext.Provider
              value={{
                layout: shownLayout,
                device,
                dark,
                decorate: visitor || panel === "preview" ? undefined : decorate,
                exact: originalView,
              }}
            >
              <div
                className={`${dark ? "dark" : ""} home-builder-preview bg-background text-foreground`}
                data-device={device}
                data-preview-dark={dark}
                dir="ltr"
                style={{
                  width: device === "desktop" ? 1100 : device === "tablet" ? 768 : 375,
                  zoom: zoom / 100,
                }}
              >
                <SortableContext items={active.map((b) => `canvas:${b.id}`)}>
                  {screen === "entry" ? <EntryScreen /> : <RadarPage preview />}
                </SortableContext>
              </div>
            </HomePreviewContext.Provider>
          </section>
          <section
            aria-label={tx("Block properties")}
            className="min-w-0 border-s border-border ps-3"
          >
            {selectedBlock ? (
              <HomeBlockProperties
                block={selectedBlock}
                device={device}
                onChange={updateBlock}
                onUpload={upload}
              />
            ) : (
              <HomeGlobalProperties
                value={layout.screens[screen].global}
                onChange={(global) =>
                  edit({
                    ...layout,
                    screens: { ...layout.screens, [screen]: { ...layout.screens[screen], global } },
                  })
                }
              />
            )}
          </section>
        </div>
      </DndContext>
      <HomeHistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        history={config.history}
        userId={user?.id}
        restoreDisabled={!ready || busy}
        onPreview={(v) => {
          setPreviewVersion(v.layout);
          setHistoryOpen(false);
        }}
        onRestore={async (v) => {
          if (
            await confirm(tx("Restore this published version for visitors?"), {
              title: tx("Restore version"),
              reversible: true,
            })
          ) {
            await save("restore", v.layout, v.id);
            setHistoryOpen(false);
          }
        }}
      />
      <HomeResetDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        value={resetText}
        onValueChange={setResetText}
        busy={busy}
        onReset={async () => {
          const next = defaultHomeLayout();
          if (ready) await save("reset", next);
          else edit(next);
          setResetOpen(false);
        }}
      />
      <DangerZone
        description={tx("Replaces the published home page with today's default layout right away.")}
      >
        <Button variant="destructive" size="sm" onClick={() => setResetOpen(true)}>
          <RotateCcw className="size-4" /> {tx("Reset to default layout")}
        </Button>
      </DangerZone>
    </SettingsCard>
  );
}
