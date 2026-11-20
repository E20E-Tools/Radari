-- Governance committee V2 rehearsal (migrations 0124 + 0125). Run against a disposable copy of the
-- schema with three auth users a0000000-0000-4000-8000-00000000000{1,2,3} as admin, editor and viewer:
--   psql -d <disposable> -f supabase/tests/gov-v2-flow.sql
-- Lines marked "expect error" must print the quoted database message; the rest print their state.
-- Covers: requirements gate, quorum to open, observer cannot vote, quorum and majority on decide,
-- minutes approval, request hand-off and sync, automatic requester recusal, circulation, permissions,
-- fast track, metrics and applying a ring change through radar_mutate_item.
\pset format unaligned
\pset tuples_only on
\set ON_ERROR_STOP off
\set VERBOSITY terse
insert into public.feature_registry(key,core,default_on,depends_on,depends_on_any) values ('governance_committee',false,true,'{}','{}') on conflict do nothing;
insert into public.radar_items(id,data) values ('grafana','{"id":"grafana","name":"Grafana","ring":"adopt","quadrant":"tools"}') on conflict do nothing;
create temp table ids(k text primary key, v uuid);
grant all on ids to authenticated;
-- act as admin a1
set role authenticated;
select set_config('request.jwt.claims','{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}',false) \g /dev/null
insert into ids values ('m1', public.gov_member_save(null,'{"user_id":"a0000000-0000-4000-8000-000000000001","name":"Admin Chair","role":"chair"}'));
insert into ids values ('m2', public.gov_member_save(null,'{"user_id":"a0000000-0000-4000-8000-000000000002","name":"Editor Member","role":"member"}'));
insert into ids values ('m3', public.gov_member_save(null,'{"user_id":"a0000000-0000-4000-8000-000000000003","name":"Viewer Member","role":"member"}'));
insert into ids values ('m4', public.gov_member_save(null,'{"name":"Observer","role":"observer"}'));
insert into ids values ('i1', public.gov_item_save(null,'{"kind":"ring_move","title":"Move Grafana to Hold","technology_id":"grafana","proposed_ring":"hold","risk":"medium"}'));
insert into ids values ('mt', public.gov_meeting_save(null,'{"title":"November review","scheduled_at":"2026-11-27T10:00:00Z"}'));
select '1 schedule before requirements -> expect error';
select public.gov_item_schedule((select v from ids where k='i1'),(select v from ids where k='mt'));
select public.gov_item_set_status((select v from ids where k='i1'),'in_review');
select public.gov_item_requirement((select v from ids where k='i1'),r->>'key',true) from public.gov_items, jsonb_array_elements(requirements) r where id=(select v from ids where k='i1');
select public.gov_item_schedule((select v from ids where k='i1'),(select v from ids where k='mt'));
select '2 item status: '||status||' req done: '||public.gov_requirements_done(requirements) from public.gov_items where id=(select v from ids where k='i1');
select public.gov_meeting_advance((select v from ids where k='mt'),'prepared');
select '3 start without quorum -> expect error';
select public.gov_meeting_advance((select v from ids where k='mt'),'in_session');
select public.gov_attendance_set((select v from ids where k='mt'),(select v from ids where k=x),'present') from unnest(array['m1','m2']) x;
select public.gov_meeting_advance((select v from ids where k='mt'),'in_session');
select '4 stage: '||stage||' quorum: '||quorum_required from public.gov_meetings where id=(select v from ids where k='mt');
select public.gov_vote_record((select v from ids where k='i1'),(select v from ids where k='m1'),'approve');
select '5 observer vote -> expect error';
select public.gov_vote_record((select v from ids where k='i1'),(select v from ids where k='m4'),'approve');
select '6 decide with 1 vote (quorum 2) -> expect error';
select public.gov_decide((select v from ids where k='i1'),'{"outcome":"approved","decision":"Move Grafana to Hold now."}');
select public.gov_vote_record((select v from ids where k='i1'),(select v from ids where k='m2'),'approve');
select '7 tally: '||public.gov_tally((select v from ids where k='i1'))::text;
select '8 reject while votes approve -> expect error';
select public.gov_decide((select v from ids where k='i1'),'{"outcome":"rejected","decision":"No."}');
insert into ids values ('d1', public.gov_decide((select v from ids where k='i1'),'{"outcome":"approved","context":"Licensing","decision":"Move Grafana to Hold now.","review_on":"2027-03-01"}'));
select '9 decision: '||outcome||' '||votes_for||'-'||votes_against||' item='||(select status from public.gov_items where id=item_id) from public.gov_decisions where id=(select v from ids where k='d1');
select public.gov_meeting_advance((select v from ids where k='mt'),'minutes');
select '10 approve empty minutes -> expect error';
select public.gov_minutes_approve((select v from ids where k='mt'));
select public.gov_minutes_save((select v from ids where k='mt'),'Grafana moved to Hold.');
select public.gov_minutes_approve((select v from ids where k='mt'));
select public.gov_meeting_advance((select v from ids where k='mt'),'closed');
select '11 meeting: '||stage from public.gov_meetings where id=(select v from ids where k='mt');
insert into ids values ('a1', public.gov_action_save(null,jsonb_build_object('title','Plan Grafana exit','decision_id',(select v from ids where k='d1'),'owner_member',(select v from ids where k='m2'),'due_on','2026-11-01')));
reset role;
-- a request from the viewer goes by circulation; the viewer is recused automatically
insert into public.technology_requests(id,user_id,kind,payload,status,conversation) values ('b0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000003','add','{"name":"Temporal","ring":"trial"}','pending','[]');
set role authenticated;
insert into ids values ('i2', public.gov_item_from_request('b0000000-0000-4000-8000-000000000001','Please review'));
select '12 request outcome: '||committee_outcome from public.technology_requests where id='b0000000-0000-4000-8000-000000000001';
select public.gov_item_set_status((select v from ids where k='i2'),'in_review');
select public.gov_item_requirement((select v from ids where k='i2'),r->>'key',true) from public.gov_items, jsonb_array_elements(requirements) r where id=(select v from ids where k='i2');
select public.gov_circulation_open((select v from ids where k='i2'),3);
select '13 voters after recusal: '||(public.gov_tally((select v from ids where k='i2'))->>'voters');
select public.gov_vote_cast((select v from ids where k='i2'),'approve');
-- the editor votes reject
select set_config('request.jwt.claims','{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}',false) \g /dev/null
select public.gov_vote_cast((select v from ids where k='i2'),'reject');
select '14 editor (not manager) creates item -> expect error';
select public.gov_item_save(null,'{"title":"Sneaky item"}');
select '15 editor updates own action progress: ';
select public.gov_action_progress((select v from ids where k='a1'),60,null);
select set_config('request.jwt.claims','{"sub":"a0000000-0000-4000-8000-000000000003","role":"authenticated"}',false) \g /dev/null
select '16 recused viewer votes -> expect error';
select public.gov_vote_cast((select v from ids where k='i2'),'approve');
select '17 viewer reads public log rows: '||count(*) from public.gov_public_decisions();
select set_config('request.jwt.claims','{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}',false) \g /dev/null
select '18 approve on a 1-1 tie -> expect error';
select public.gov_decide((select v from ids where k='i2'),'{"outcome":"approved","decision":"Adopt Temporal"}');
select public.gov_decide((select v from ids where k='i2'),'{"outcome":"rejected","decision":"Not now, tie on the vote."}');
select '19 request after decision: '||status||' / '||committee_outcome||' / msgs='||jsonb_array_length(conversation) from public.technology_requests where id='b0000000-0000-4000-8000-000000000001';
insert into ids values ('i3', public.gov_item_save(null,'{"title":"Adopt Renovate bot config","risk":"low","fast_track":true}'));
insert into ids values ('d3', public.gov_fast_track((select v from ids where k='i3'),'{"outcome":"approved","decision":"Low risk config change approved."}'));
select '20 fast track: '||outcome||' via '||channel from public.gov_decisions where id=(select v from ids where k='d3');
select '21 metrics: '||(select jsonb_build_object('decisions',m->'decisions','channels',m->'channels','overdue',m->'actions_overdue','waiting',m->'waiting','reviews_due',m->'reviews_due')::text from (select public.gov_metrics(now()-interval '30 days', now()+interval '1 day') m) x);
select '22 apply ring change: ';
select public.gov_decision_apply((select v from ids where k='d1'));
select '23 grafana ring now: '||(select data->>'ring' from public.radar_items where id='grafana');
reset role;
