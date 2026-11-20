insert into public.ai_price_versions (model, input_usd_per_mtok, output_usd_per_mtok, effective_at, reason)
values ('openai/gpt-oss-120b', 0, 0, now(), 'Owner chose Groq free tier only');
insert into public.ai_model_prices (model, input_usd_per_mtok, output_usd_per_mtok, updated_at)
values ('openai/gpt-oss-120b', 0, 0, now())
on conflict (model) do update set input_usd_per_mtok = 0, output_usd_per_mtok = 0, updated_at = now();