import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { useDraftGuard } from "@/components/manage/unsaved-context";
import { useServerFn } from "@tanstack/react-start";
import {
  aiProviderSecretStatus,
  getAiProvider,
  listOpenAiModels,
  saveAiProvider,
  type AiProviderView,
} from "@/lib/ai-provider.functions";
import { OPENAI_BASE_URL, providerSecretName } from "@/lib/ai-provider-key";
import { AI_PROVIDERS } from "@/lib/ai-endpoint";
import { useI18n } from "@/lib/i18n";
import {
  AdvancedSettings,
  SettingRow,
  SettingsActions,
  SettingsCard,
  settingsInput,
} from "@/components/manage/settings-ui";
import { formatDateTime } from "@/lib/format-date";

const PRESETS = [
  {
    label: "OpenAI — GPT-6.2 Sol (ChatGPT, paid)",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-6.2-sol",
  },
  {
    label: "OpenAI — GPT-6.1 Terra (ChatGPT, paid)",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-6.1-terra",
  },
  {
    label: "OpenRouter — Llama 3.3 70B (free)",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "meta-llama/llama-3.3-70b-instruct:free",
  },
  {
    label: "OpenRouter — DeepSeek V3 (free)",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "deepseek/deepseek-chat-v3-0324:free",
  },
  {
    label: "OpenRouter — Qwen 2.5 72B (free)",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "qwen/qwen-2.5-72b-instruct:free",
  },
  {
    label: "OpenRouter — Claude Sonnet (paid on OpenRouter)",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "anthropic/claude-sonnet-4",
  },
  {
    label: "Groq — Llama 3.3 70B",
    baseUrl: "https://api.groq.com/openai/v1",
    model: "llama-3.3-70b-versatile",
  },
];

export function AiProviderSection() {
  const { tx, tl } = useI18n();
  const load = useServerFn(getAiProvider);
  const save = useServerFn(saveAiProvider);
  const loadSecrets = useServerFn(aiProviderSecretStatus);
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [info, setInfo] = useState<AiProviderView | null>(null);
  const [secrets, setSecrets] = useState<Record<string, boolean>>({});
  const [speed, setSpeed] = useState<"fast" | "balanced" | "detailed">("balanced");
  const [msg, setMsg] = useState("");
  const listModels = useServerFn(listOpenAiModels);
  const [openAiModels, setOpenAiModels] = useState<string[]>([]);
  const [modelsMsg, setModelsMsg] = useState("");
  const [loadingModels, setLoadingModels] = useState(false);

  async function onLoadModels() {
    setModelsMsg("");
    setLoadingModels(true);
    try {
      const r = await listModels();
      if (r.ok) {
        setOpenAiModels(r.models);
        setModelsMsg(`${r.models.length} models found, newest first.`);
      } else setModelsMsg(r.error);
    } catch {
      setModelsMsg("Could not load the model list. Try again.");
    } finally {
      setLoadingModels(false);
    }
  }

  useEffect(() => {
    load()
      .then((r) => {
        setInfo(r);
        setBaseUrl(r.baseUrl);
        setModel(r.model);
        setSpeed(r.speed);
      })
      .catch(() =>
        setMsg("Could not load the current AI provider settings. Refresh the page to try again."),
      );
    loadSecrets()
      .then(setSecrets)
      .catch(() =>
        setMsg("Could not check which AI keys are configured. Refresh the page to try again."),
      );
  }, [load, loadSecrets]);

  useDraftGuard(
    "ai-provider",
    !!info && (baseUrl !== info.baseUrl || model !== info.model || speed !== info.speed),
    () => {
      if (!info) return;
      setBaseUrl(info.baseUrl);
      setModel(info.model);
      setSpeed(info.speed);
    },
  );

  async function onSave() {
    setMsg("");
    try {
      const r = await save({ data: { baseUrl, model, speed } });
      if (r.ok) {
        const fresh = await load();
        setInfo(fresh);
        setBaseUrl(fresh.baseUrl);
        setMsg("Saved.");
      } else setMsg(r.error);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Error");
    }
  }

  return (
    <SettingsCard
      title={tx("AI model for the assistant")}
      description={tx(
        "Any OpenAI-compatible service works (e.g. OpenRouter or Groq with free open models). The key is read only from the project secret named below, never stored here.",
      )}
    >
      <SettingRow label={tx("Quick presets")} hint={tx("Fills in the address and model.")} wide>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <Button
              variant="outline"
              size="sm"
              key={p.label}
              type="button"
              onClick={() => {
                setBaseUrl(p.baseUrl);
                setModel(p.model);
              }}
            >
              {tl(p.label)}
            </Button>
          ))}
        </div>
      </SettingRow>
      <SettingRow
        label={tx("Provider address")}
        htmlFor="ai-base-url"
        wide
        hint={(() => {
          const name = providerSecretName(baseUrl);
          if (!name) return tx("This provider has no project secret — it cannot be used.");
          return tx("Required project secret: {name} — {state}", {
            name,
            state: secrets[name] ? tx("present") : tx("missing (add it in project secrets)"),
          });
        })()}
      >
        <select
          id="ai-base-url"
          className={settingsInput}
          dir="ltr"
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
        >
          {!AI_PROVIDERS.some((p) => p.baseUrl === baseUrl) && (
            <option value={baseUrl}>{tx("{v} (not approved)", { v: baseUrl || "—" })}</option>
          )}
          {AI_PROVIDERS.map((p) => (
            <option key={p.id} value={p.baseUrl}>
              {tl(p.label)} — {p.baseUrl}
            </option>
          ))}
        </select>
      </SettingRow>
      <SettingRow
        label={tx("Model")}
        hint={tx("Exact model name at the provider.")}
        htmlFor="ai-model"
        wide
      >
        <input
          id="ai-model"
          className={settingsInput}
          dir="ltr"
          value={model}
          list={baseUrl === OPENAI_BASE_URL ? "ai-openai-models" : undefined}
          onChange={(e) => setModel(e.target.value)}
        />
        {baseUrl === OPENAI_BASE_URL && (
          <div className="mt-2 space-y-2">
            <datalist id="ai-openai-models">
              {openAiModels.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={onLoadModels}
                disabled={loadingModels || !secrets["OPENAI_API_KEY"]}
              >
                {loadingModels ? "Loading…" : "Load latest OpenAI models"}
              </Button>
              {modelsMsg && (
                <p className="text-xs text-muted-foreground" role="status">
                  {modelsMsg}
                </p>
              )}
            </div>
            {openAiModels.length > 0 && (
              <select
                aria-label="Choose an OpenAI model"
                className={settingsInput}
                dir="ltr"
                value={openAiModels.includes(model) ? model : ""}
                onChange={(e) => e.target.value && setModel(e.target.value)}
              >
                <option value="">Choose from your OpenAI account…</option>
                {openAiModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </SettingRow>
      <SettingRow label={tx("Response speed & length")} htmlFor="ai-speed" wide>
        <select
          id="ai-speed"
          className={settingsInput}
          value={speed}
          onChange={(e) => setSpeed(e.target.value as typeof speed)}
        >
          <option value="fast">{tx("Fast — very short answers")}</option>
          <option value="balanced">{tx("Balanced")}</option>
          <option value="detailed">{tx("Detailed — slower, longer answers")}</option>
        </select>
      </SettingRow>
      {info && (
        <AdvancedSettings label={tx("Current saved provider")}>
          <dl className="grid gap-1 rounded-md border border-border bg-background p-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="inline text-muted-foreground">{tl("Provider: ")}</dt>
              <dd className="inline text-foreground" dir="ltr">
                {info.baseUrl || "—"} {info.urlValid ? "" : "⚠ not approved — will not be used"}
              </dd>
            </div>
            <div>
              <dt className="inline text-muted-foreground">{tl("Key: ")}</dt>
              <dd className="inline text-foreground" dir="ltr">
                {info.secretName
                  ? `${info.secretName} ${info.hasKey ? "(present)" : "(missing)"}`
                  : tx("none for this provider")}
              </dd>
            </div>
            <div>
              <dt className="inline text-muted-foreground">{tx("Last change:")} </dt>
              <dd className="inline text-foreground">
                {info.updatedAt ? formatDateTime(info.updatedAt) : "—"}
                {info.updatedBy ? ` — ${info.updatedBy}` : ""}
              </dd>
            </div>
          </dl>
        </AdvancedSettings>
      )}
      <SettingsActions>
        {msg && <p className="me-auto text-sm text-muted-foreground">{msg}</p>}
        <Button onClick={onSave} type="button">
          {tx("Save")}
        </Button>
      </SettingsActions>
    </SettingsCard>
  );
}
