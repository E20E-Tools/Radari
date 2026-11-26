-- AI architecture assistants (staged 2026-11-26; NOT applied to hosted, awaiting owner approval).
--
-- Six on-demand AI assistants, each behind its own switch that depends on the AI master switch:
--   ai_adr_review          ADR draft critique against the radar and the public decision log
--   ai_impact_analysis     teams, requests and relations a ring move affects (owner/editors)
--   ai_duplicate_check     overlap of a proposed technology with radar items and open requests
--   ai_request_writer      turns rough notes into a complete request draft (never submits it)
--   ai_committee_questions questions the committee should ask about a request (committee readers)
--   ai_owner_suggestion    likely steward from past activity (admins; ids/emails never sent to AI)
--
-- The assistants store nothing and write no table: every reply is an unstored draft, every call
-- goes through the existing budgeted runner (ai_begin / ai_finish_observed, daily limit, abuse
-- guards). So this file only registers the switches, installed OFF.
-- Additive only: no existing table, row, policy or function body is changed. Idempotent.

INSERT INTO public.feature_registry(key,core,default_on,depends_on,depends_on_any) VALUES
 ('ai_adr_review',false,false,ARRAY['ai'],'{}'),
 ('ai_impact_analysis',false,false,ARRAY['ai'],'{}'),
 ('ai_duplicate_check',false,false,ARRAY['ai'],'{}'),
 ('ai_request_writer',false,false,ARRAY['ai'],'{}'),
 ('ai_committee_questions',false,false,ARRAY['ai'],'{}'),
 ('ai_owner_suggestion',false,false,ARRAY['ai'],'{}')
ON CONFLICT(key) DO NOTHING;

INSERT INTO public.feature_flags(key,enabled,audience,reason) VALUES
 ('ai_adr_review',false,'signed_in','ADR review assistant (staged, off)'),
 ('ai_impact_analysis',false,'signed_in','Ring move impact analyzer (staged, off)'),
 ('ai_duplicate_check',false,'signed_in','Duplicate detector (staged, off)'),
 ('ai_request_writer',false,'signed_in','Request-writing assistant (staged, off)'),
 ('ai_committee_questions',false,'signed_in','Committee question prep (staged, off)'),
 ('ai_owner_suggestion',false,'admins','Owner suggestion (staged, off)')
ON CONFLICT(key) DO NOTHING;
