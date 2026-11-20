-- Governance committee training scenario (owner request 2026-11-20). Runs every step through the
-- gov_* functions as the admin account (so every rule and audit entry applies), then back-dates the
-- records so the story spans September–November 2026. Remove with gov-training-cleanup.sql.
DO $$
DECLARE
  adm uuid := '034d865a-2cc1-4d5b-8217-1c2872a6f65c';
  m_chair uuid; m_sara uuid; m_khalid uuid; m_noura uuid; m_faisal uuid; m_reem uuid; m_omar uuid;
  mt_sep uuid; mt_oct uuid; mt_nov uuid;
  i1 uuid; i2 uuid; i3 uuid; i4 uuid; i5 uuid; i6 uuid; i7 uuid; i8 uuid; i9 uuid; i10 uuid; i11 uuid; i12 uuid; i13 uuid;
  d1 uuid; d2 uuid; d3 uuid; d4 uuid; d5 uuid; d6 uuid; d7 uuid; d8 uuid;
  a uuid; k text; it uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM public.gov_items) THEN RAISE EXCEPTION 'Committee already has data; run the cleanup first.'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);

  -- Team (5 voters -> quorum 3)
  m_chair := public.gov_member_save(null, jsonb_build_object('user_id', adm, 'name', 'You (Admin)', 'title', 'Committee chair', 'role', 'chair', 'term_start', '2026-01-01', 'term_end', '2027-12-31'));
  m_sara := public.gov_member_save(null, '{"name":"Sara Al-Qahtani","title":"Enterprise architect, CIO office","role":"member","is_manager":true,"term_start":"2026-01-01","term_end":"2027-12-31"}');
  m_khalid := public.gov_member_save(null, '{"name":"Khalid Al-Otaibi","title":"Head of infrastructure","role":"member","term_start":"2026-01-01","term_end":"2027-12-31"}');
  m_noura := public.gov_member_save(null, '{"name":"Noura Al-Harbi","title":"Information security lead","role":"member","term_start":"2026-01-01","term_end":"2027-12-31"}');
  m_faisal := public.gov_member_save(null, '{"name":"Faisal Al-Dosari","title":"Head of software development","role":"member","term_start":"2026-01-01","term_end":"2027-12-31"}');
  m_reem := public.gov_member_save(null, '{"name":"Reem Al-Shehri","title":"Governance officer","role":"secretary","term_start":"2026-01-01","term_end":"2027-12-31"}');
  m_omar := public.gov_member_save(null, '{"name":"Omar Al-Zahrani","title":"IT finance partner","role":"observer","term_start":"2026-01-01","term_end":"2027-12-31"}');

  -- Items
  i1 := public.gov_item_save(null, jsonb_build_object('kind','ring_move','title','Move Apache Iceberg from Assess to Trial','technology_id','apache-iceberg','proposed_ring','trial','risk','medium','presenter_member',m_khalid,
    'summary','The analytics team ran a 6-week proof of concept: 40% cheaper storage than the current lake and time-travel queries for audits. Trial means two production pilots with support from the data platform team.'));
  i2 := public.gov_item_save(null, jsonb_build_object('kind','retire','title','Put Jenkins on Hold and move pipelines to Argo CD','technology_id','jenkins','proposed_ring','hold','risk','medium','presenter_member',m_faisal,
    'summary','Jenkins runs 12 remaining pipelines on unsupported plugins. Argo CD is already Adopt. No new Jenkins jobs; migrate the rest and decommission the servers.'));
  i3 := public.gov_item_save(null, jsonb_build_object('kind','policy','title','Open-source licence policy v1','risk','low','presenter_member',m_noura,
    'summary','Defines allowed (MIT, Apache-2.0, BSD), review-needed (LGPL, MPL) and forbidden (AGPL, SSPL, BSL for products we ship) licences, plus an SBOM check in every pipeline.'));
  i4 := public.gov_item_save(null, jsonb_build_object('kind','new_technology','title','Pilot GitHub Copilot Enterprise for 30 developers','risk','high','presenter_member',m_faisal,
    'summary','Three-month pilot with two teams to measure delivery speed and code quality. Data stays in the enterprise tenant; no training on our code.'));
  i5 := public.gov_item_save(null, jsonb_build_object('kind','ring_move','title','Move Terraform from Assess to Adopt','technology_id','terraform','proposed_ring','adopt','risk','medium','presenter_member',m_khalid,
    'summary','Infrastructure team wants Terraform as the standard for all cloud provisioning.'));
  i6 := public.gov_item_save(null, jsonb_build_object('kind','exception','title','Exception: keep MongoDB 4.x for Finance reporting until migration','technology_id','mongodb-legacy','risk','high','presenter_member',m_omar,
    'summary','The Finance reporting system cannot move off MongoDB 4.x before the year-end close. Requests a time-limited exception while the migration to Apache Iceberg is planned.'));
  i7 := public.gov_item_save(null, jsonb_build_object('kind','new_technology','title','Adopt Backstage as the internal developer portal','technology_id','backstage','proposed_ring','trial','risk','medium','presenter_member',m_sara,
    'summary','One portal for service catalogue, docs and golden-path templates. Integrates with Argo CD, Grafana and Keycloak.'));
  i8 := public.gov_item_save(null, jsonb_build_object('kind','other','title','Update the Renovate configuration preset to v38','technology_id','renovate','risk','low','fast_track',true,
    'summary','Routine upgrade of the shared Renovate preset; no change to who approves merges.'));
  i9 := public.gov_item_save(null, jsonb_build_object('kind','ring_move','title','Move Falco from Assess to Trial','technology_id','falco','proposed_ring','trial','risk','medium','presenter_member',m_noura,
    'summary','Runtime threat detection for containers. Assessment found 3 real incidents in a month of shadow mode with a low false-positive rate.'));
  i10 := public.gov_item_save(null, jsonb_build_object('kind','ring_move','title','Move Keycloak to Trial for internal single sign-on','technology_id','keycloak','proposed_ring','trial','risk','medium','presenter_member',m_noura,
    'summary','Replace three separate login systems for internal tools with one Keycloak realm connected to Active Directory.'));
  i11 := public.gov_item_save(null, jsonb_build_object('kind','retire','title','Put Docker Engine on Hold in favour of containerd','technology_id','docker','proposed_ring','hold','risk','high','presenter_member',m_khalid,
    'summary','Kubernetes no longer needs Docker Engine. Proposal: new clusters use containerd only; existing hosts migrate over 2027.'));
  i12 := public.gov_item_save(null, jsonb_build_object('kind','new_technology','title','Pilot LangChain for the internal knowledge chatbot','technology_id','langchain','proposed_ring','trial','risk','high',
    'summary','Customer service wants a chatbot over internal policies. Needs a data-protection review first.'));
  i13 := public.gov_item_save(null, jsonb_build_object('kind','ring_move','title','Move Dagger from Assess to Trial for CI pipelines','technology_id','dagger','proposed_ring','trial','risk','low',
    'summary','Portable CI pipelines written as code; two teams want to try it on new services.'));

  -- Requirements complete for everything that reaches a decision or an agenda
  FOREACH it IN ARRAY ARRAY[i1,i2,i3,i4,i5,i6,i7,i9,i10] LOOP
    PERFORM public.gov_item_set_status(it, 'in_review');
    FOREACH k IN ARRAY ARRAY['owner','security','assessment','summary'] LOOP
      PERFORM public.gov_item_requirement(it, k, true);
    END LOOP;
  END LOOP;
  PERFORM public.gov_item_set_status(i11, 'in_review');
  PERFORM public.gov_item_requirement(i11, 'owner', true);
  PERFORM public.gov_item_requirement(i11, 'summary', true);

  -- September meeting: all present
  mt_sep := public.gov_meeting_save(null, '{"title":"Q3 2026 technology review","scheduled_at":"2026-09-15T07:00:00Z","location":"Board room 3 and Microsoft Teams"}');
  PERFORM public.gov_item_schedule(i1, mt_sep); PERFORM public.gov_item_schedule(i2, mt_sep); PERFORM public.gov_item_schedule(i3, mt_sep);
  PERFORM public.gov_meeting_advance(mt_sep, 'prepared');
  PERFORM public.gov_attendance_set(mt_sep, x, 'present') FROM unnest(ARRAY[m_chair,m_sara,m_khalid,m_noura,m_faisal,m_reem]) x;
  PERFORM public.gov_attendance_set(mt_sep, m_omar, 'absent');
  PERFORM public.gov_meeting_advance(mt_sep, 'in_session');
  PERFORM public.gov_vote_record(i1, x, 'approve') FROM unnest(ARRAY[m_chair,m_sara,m_khalid,m_faisal]) x;
  PERFORM public.gov_vote_record(i1, m_noura, 'abstain');
  d1 := public.gov_decide(i1, '{"outcome":"approved","context":"Storage costs of the current lake grew 60% this year and audits need point-in-time queries.","options":"Stay on the current lake; Delta Lake; Apache Iceberg.","decision":"Apache Iceberg moves to Trial for two production pilots run by the data platform team.","consequences":"Data platform team supports the pilots; MongoDB 4.x reporting is the first migration candidate.","review_on":"2026-11-01"}');
  PERFORM public.gov_vote_record(i2, x, 'approve') FROM unnest(ARRAY[m_chair,m_sara,m_khalid,m_noura,m_faisal]) x;
  d2 := public.gov_decide(i2, '{"outcome":"approved","context":"Jenkins depends on unsupported plugins with two open critical vulnerabilities.","options":"Patch and keep Jenkins; move to Argo CD; move to a hosted CI service.","decision":"Jenkins moves to Hold: no new jobs, the 12 remaining pipelines move to Argo CD and the servers are decommissioned by January 2027.","consequences":"Development teams spend about 3 days per pipeline; licence and server costs drop in 2027.","review_on":"2026-11-15"}');
  PERFORM public.gov_vote_record(i3, x, 'approve') FROM unnest(ARRAY[m_chair,m_sara,m_noura,m_faisal]) x;
  PERFORM public.gov_vote_record(i3, m_khalid, 'reject');
  d3 := public.gov_decide(i3, '{"outcome":"approved","context":"Two audit findings on unknown open-source licences in shipped products.","options":"Case-by-case legal review; a published policy with automated checks.","decision":"The open-source licence policy v1 is approved; SBOM licence checks become mandatory in every pipeline.","consequences":"Pipelines fail on forbidden licences from 1 November 2026.","review_on":"2026-11-10"}');
  PERFORM public.gov_meeting_advance(mt_sep, 'minutes');
  PERFORM public.gov_minutes_save(mt_sep, E'Q3 2026 technology review — 15 September 2026\n\nAttendance: You (Admin, chair), Sara Al-Qahtani, Khalid Al-Otaibi, Noura Al-Harbi, Faisal Al-Dosari, Reem Al-Shehri (secretary). Absent: Omar Al-Zahrani. Quorum 3 of 5 voters: met.\n\n1. GOV-1 Move Apache Iceberg to Trial — approved 4 for, 0 against, 1 abstention (Noura asked for the security review of the pilot buckets first). Two production pilots; impact review on 1 November.\n\n2. GOV-2 Put Jenkins on Hold — approved unanimously. No new Jenkins jobs; 12 pipelines move to Argo CD; servers decommissioned by January 2027.\n\n3. GOV-3 Open-source licence policy v1 — approved 4 for, 1 against (Khalid: the schedule for existing products is too short). SBOM checks mandatory from 1 November.\n\nActions: see the follow-up list for each decision.');
  PERFORM public.gov_minutes_approve(mt_sep);
  PERFORM public.gov_meeting_advance(mt_sep, 'closed');

  -- October meeting: Noura excused; Faisal recused from the Copilot pilot
  mt_oct := public.gov_meeting_save(null, '{"title":"October 2026 committee meeting","scheduled_at":"2026-10-20T07:00:00Z","location":"Board room 3 and Microsoft Teams"}');
  PERFORM public.gov_item_schedule(x, mt_oct) FROM unnest(ARRAY[i4,i5,i6,i7]) x;
  PERFORM public.gov_meeting_advance(mt_oct, 'prepared');
  PERFORM public.gov_attendance_set(mt_oct, x, 'present') FROM unnest(ARRAY[m_chair,m_sara,m_khalid,m_faisal,m_reem,m_omar]) x;
  PERFORM public.gov_attendance_set(mt_oct, m_noura, 'excused');
  PERFORM public.gov_recusal_set(i4, m_faisal, true, 'Leads the pilot team');
  PERFORM public.gov_meeting_advance(mt_oct, 'in_session');
  PERFORM public.gov_vote_record(i4, m_chair, 'approve'); PERFORM public.gov_vote_record(i4, m_sara, 'approve'); PERFORM public.gov_vote_record(i4, m_khalid, 'reject');
  d4 := public.gov_decide(i4, '{"outcome":"approved_with_conditions","context":"Development teams asked for AI coding assistants; unmanaged use of free tools was found in two teams.","options":"Ban AI assistants; allow a managed enterprise tool in a pilot; allow any tool.","decision":"A three-month pilot of GitHub Copilot Enterprise for 30 developers in two teams is approved with conditions.","consequences":"Licences for 30 seats until March 2027; the pilot report decides whether to extend.","conditions":"No code from regulated client projects in the pilot; monthly security review of tenant settings; usage report to the committee each month.","condition_expires":"2027-03-31","review_on":"2027-01-15"}');
  PERFORM public.gov_vote_record(i5, m_chair, 'reject'); PERFORM public.gov_vote_record(i5, m_sara, 'reject'); PERFORM public.gov_vote_record(i5, m_faisal, 'reject');
  PERFORM public.gov_vote_record(i5, m_khalid, 'approve');
  d5 := public.gov_decide(i5, '{"outcome":"rejected","context":"Terraform changed its licence to BSL in 2023; OpenTofu is the open-source fork.","options":"Adopt Terraform; adopt OpenTofu; keep both in Assess.","decision":"Terraform stays in Assess until legal confirms the BSL licence fits our products and OpenTofu is compared.","consequences":"Infrastructure team prepares a Terraform vs OpenTofu comparison for Q1 2027."}');
  PERFORM public.gov_vote_record(i6, x, 'approve') FROM unnest(ARRAY[m_chair,m_sara,m_khalid,m_faisal]) x;
  d6 := public.gov_decide(i6, '{"outcome":"approved_with_conditions","context":"MongoDB 4.x is on Hold and out of vendor support; Finance reporting cannot move before the year-end close.","options":"Migrate now; exception until the migration; buy extended support.","decision":"Finance reporting may keep MongoDB 4.x until 30 June 2027 while it migrates to Apache Iceberg.","consequences":"No new data sets on MongoDB 4.x; the security team monitors the hosts weekly.","conditions":"Network-isolated hosts only; weekly vulnerability scan; migration plan approved by February 2027.","condition_expires":"2027-06-30","review_on":"2027-03-01"}');
  d7 := public.gov_decide(i7, '{"outcome":"deferred","decision":"Deferred to November: the committee asked for the hosting cost estimate and the single sign-on plan first."}');
  PERFORM public.gov_meeting_advance(mt_oct, 'minutes');
  PERFORM public.gov_minutes_save(mt_oct, E'October 2026 committee meeting — 20 October 2026\n\nAttendance: You (Admin, chair), Sara Al-Qahtani, Khalid Al-Otaibi, Faisal Al-Dosari, Reem Al-Shehri (secretary), Omar Al-Zahrani (observer). Excused: Noura Al-Harbi. Quorum 3 of 5 voters: met.\n\n1. GOV-4 GitHub Copilot Enterprise pilot — Faisal declared a conflict (leads the pilot) and did not vote. Approved with conditions 2 for, 1 against (Khalid: data residency). Conditions until 31 March 2027.\n\n2. GOV-5 Terraform to Adopt — rejected 1 for, 3 against: wait for the licence review and an OpenTofu comparison.\n\n3. GOV-6 MongoDB 4.x exception for Finance reporting — approved with conditions until 30 June 2027, unanimously.\n\n4. GOV-7 Backstage — deferred to November for the hosting cost and sign-on plan.\n\nActions: see the follow-up list for each decision.');
  PERFORM public.gov_minutes_approve(mt_oct);
  PERFORM public.gov_meeting_advance(mt_oct, 'closed');

  -- Fast track (chair decides alone)
  PERFORM public.gov_item_set_status(i8, 'in_review');
  d8 := public.gov_fast_track(i8, '{"outcome":"approved","decision":"Renovate preset v38 approved by fast track; reported at the November meeting.","consequences":"No process change; teams get the new preset automatically."}');

  -- Apply / carry out
  PERFORM public.gov_decision_apply(d1);
  PERFORM public.gov_decision_apply(d2);
  PERFORM public.gov_decision_apply(d3);
  PERFORM public.gov_decision_apply(d6);
  PERFORM public.gov_decision_apply(d8);
  PERFORM public.gov_decision_review(d1, 'achieved', 'Both pilots live; storage cost down 38% on the pilot tables.');
  PERFORM public.gov_decision_review(d3, 'partly', 'New pipelines comply; 4 older products still fail the licence check.');

  -- Exceptions
  PERFORM public.gov_exception_save(null, jsonb_build_object('technology_id','mongodb-legacy','title','MongoDB 4.x for Finance reporting','standard','Hold-ring technologies are not used in production','rationale','Year-end close; migration to Apache Iceberg in progress.','decision_id',d6,'granted_on','2026-10-20','expires_on','2027-06-30'));
  PERFORM public.gov_exception_save(null, '{"technology_id":"sha1-tls10","title":"TLS 1.1 on the legacy payment gateway","standard":"TLS 1.2 or newer everywhere","rationale":"Vendor patch for the gateway ships in December; the endpoint is reachable only from the bank network.","granted_on":"2026-06-01","expires_on":"2026-12-10"}');

  -- Actions
  a := public.gov_action_save(null, jsonb_build_object('title','Publish the Iceberg pilot guide','decision_id',d1,'item_id',i1,'owner_member',m_khalid,'due_on','2026-09-30'));
  PERFORM public.gov_action_progress(a, 100, 'done');
  UPDATE public.gov_actions SET created_at = '2026-09-15 10:00+00', done_at = '2026-09-28 09:00+00' WHERE id = a;
  a := public.gov_action_save(null, jsonb_build_object('title','Migrate the analytics pilot tables to Iceberg','decision_id',d1,'item_id',i1,'owner_member',m_khalid,'due_on','2026-10-15'));
  PERFORM public.gov_action_progress(a, 100, 'done');
  UPDATE public.gov_actions SET created_at = '2026-09-15 10:00+00', done_at = '2026-10-22 13:00+00' WHERE id = a;
  a := public.gov_action_save(null, jsonb_build_object('title','Migrate the 12 remaining Jenkins pipelines to Argo CD','decision_id',d2,'item_id',i2,'owner_member',m_faisal,'due_on','2026-12-15'));
  PERFORM public.gov_action_progress(a, 70, null);
  UPDATE public.gov_actions SET created_at = '2026-09-15 10:00+00' WHERE id = a;
  a := public.gov_action_save(null, jsonb_build_object('title','Decommission the Jenkins servers','decision_id',d2,'item_id',i2,'owner_member',m_khalid,'due_on','2027-01-31'));
  UPDATE public.gov_actions SET created_at = '2026-09-15 10:00+00' WHERE id = a;
  a := public.gov_action_save(null, jsonb_build_object('title','Publish the licence policy on the intranet','decision_id',d3,'item_id',i3,'owner_member',m_reem,'due_on','2026-09-25'));
  PERFORM public.gov_action_progress(a, 100, 'done');
  UPDATE public.gov_actions SET created_at = '2026-09-15 10:00+00', done_at = '2026-09-22 08:00+00' WHERE id = a;
  a := public.gov_action_save(null, jsonb_build_object('title','Add the SBOM licence check to all pipelines','decision_id',d3,'item_id',i3,'owner_member',m_noura,'due_on','2026-10-31'));
  PERFORM public.gov_action_progress(a, 100, 'done');
  UPDATE public.gov_actions SET created_at = '2026-09-15 10:00+00', done_at = '2026-10-30 15:00+00' WHERE id = a;
  a := public.gov_action_save(null, jsonb_build_object('title','Security review of the Copilot tenant settings','decision_id',d4,'item_id',i4,'owner_member',m_noura,'due_on','2026-10-31'));
  PERFORM public.gov_action_progress(a, 100, 'done');
  UPDATE public.gov_actions SET created_at = '2026-10-20 10:00+00', done_at = '2026-10-29 11:00+00' WHERE id = a;
  a := public.gov_action_save(null, jsonb_build_object('title','Run the Copilot pilot and report productivity','decision_id',d4,'item_id',i4,'owner_member',m_faisal,'due_on','2026-12-31'));
  PERFORM public.gov_action_progress(a, 40, null);
  UPDATE public.gov_actions SET created_at = '2026-10-20 10:00+00' WHERE id = a;
  a := public.gov_action_save(null, jsonb_build_object('title','Draft the AI coding assistant guideline','decision_id',d4,'item_id',i4,'owner_member',m_sara,'due_on','2026-11-10'));
  UPDATE public.gov_actions SET created_at = '2026-10-20 10:00+00' WHERE id = a;
  a := public.gov_action_save(null, jsonb_build_object('title','Compare Terraform and OpenTofu for Q1 2027','decision_id',d5,'item_id',i5,'owner_member',m_khalid,'due_on','2027-01-31'));
  PERFORM public.gov_action_progress(a, 10, null);
  UPDATE public.gov_actions SET created_at = '2026-10-20 10:00+00' WHERE id = a;
  a := public.gov_action_save(null, jsonb_build_object('title','Plan the MongoDB 4.x to Iceberg migration','decision_id',d6,'item_id',i6,'owner_member',m_omar,'due_on','2027-02-28'));
  PERFORM public.gov_action_progress(a, 25, null);
  UPDATE public.gov_actions SET created_at = '2026-10-20 10:00+00' WHERE id = a;
  a := public.gov_action_save(null, jsonb_build_object('title','Weekly vulnerability scan of the MongoDB 4.x hosts','decision_id',d6,'item_id',i6,'owner_member',m_noura,'due_on','2026-11-15'));
  PERFORM public.gov_action_progress(a, 60, null);
  UPDATE public.gov_actions SET created_at = '2026-10-20 10:00+00' WHERE id = a;

  -- November meeting: prepared, agenda of two items with briefings
  mt_nov := public.gov_meeting_save(null, '{"title":"November 2026 committee meeting","scheduled_at":"2026-11-27T07:00:00Z","location":"Board room 3 and Microsoft Teams"}');
  PERFORM public.gov_item_schedule(i7, mt_nov);
  PERFORM public.gov_item_schedule(i9, mt_nov);
  PERFORM public.gov_meeting_advance(mt_nov, 'prepared');
  PERFORM public.gov_attendance_set(mt_nov, m_omar, 'excused');
  PERFORM public.gov_item_ai_summary(i7, 'Asks to move Backstage to Trial as the internal developer portal. Deferred in October for two answers: hosting cost (now estimated at about 9,000 SAR a month on the existing cluster) and sign-on (via Keycloak, GOV-10, now in circulation). Risks: plugin maintenance and catalogue data going stale. Open question: which team owns the portal after the trial?');
  PERFORM public.gov_item_ai_summary(i9, 'Asks to move Falco to Trial for runtime threat detection on containers. A month in shadow mode found 3 real incidents with a low false-positive rate. Falco depends on Docker, so GOV-11 (Docker on Hold) affects it. Open questions: who handles alerts out of hours, and does it run on every cluster or only production?');

  -- Circulation: Keycloak, closing in 3 days; two members already voted (recorded for them as training data)
  PERFORM public.gov_circulation_open(i10, 5);
  PERFORM public.gov_vote_write(i10, m_sara, 'approve', adm);
  PERFORM public.gov_vote_write(i10, m_khalid, 'approve', adm);
  PERFORM public.gov_vote_write(i10, m_noura, 'abstain', adm);

  -- Targets
  PERFORM public.gov_target_save(null, jsonb_build_object('period','2026-Q4','title','Decide within 14 days on average','metric','decision_lead_time','target',14,'owner_member',m_reem));
  PERFORM public.gov_target_save(null, jsonb_build_object('period','2026-Q4','title','90% of decisions within the deadline','metric','decisions_on_time','target',90,'owner_member',m_reem));
  PERFORM public.gov_target_save(null, jsonb_build_object('period','2026-Q4','title','Complete 80% of follow-up actions','metric','execution_rate','target',80,'owner_member',m_sara));
  PERFORM public.gov_target_save(null, jsonb_build_object('period','2026-Q4','title','70% of reviewed decisions achieve their aim','metric','impact_achieved','target',70,'owner_member',m_sara));
  PERFORM public.gov_target_save(null, jsonb_build_object('period','2026-Q4','title','Teams onboarded to the radar','metric','manual','target',12,'manual_value',9,'owner_member',m_chair));
  PERFORM public.gov_target_save(null, jsonb_build_object('period','2026-Q3','title','Decide within 21 days on average','metric','decision_lead_time','target',21,'owner_member',m_reem));
  PERFORM public.gov_target_save(null, jsonb_build_object('period','2026-Q3','title','Complete 70% of follow-up actions','metric','execution_rate','target',70,'owner_member',m_sara));

  -- Back-date the story (direct updates: dates only)
  UPDATE public.gov_members SET created_at = '2026-01-05 08:00+00';
  UPDATE public.gov_items SET submitted_at = v.s::timestamptz, due_at = v.s::timestamptz + interval '14 days', updated_at = v.s::timestamptz
    FROM (VALUES (i1,'2026-09-01 08:00+00'),(i2,'2026-09-03 08:00+00'),(i3,'2026-08-25 08:00+00'),(i4,'2026-10-06 08:00+00'),
                 (i5,'2026-10-08 08:00+00'),(i6,'2026-10-12 08:00+00'),(i7,'2026-10-01 08:00+00'),(i8,'2026-11-02 08:00+00'),
                 (i9,'2026-11-09 08:00+00'),(i10,'2026-11-10 08:00+00'),(i11,'2026-11-12 08:00+00'),(i12,'2026-10-28 08:00+00'),
                 (i13,'2026-11-19 08:00+00')) v(id, s)
   WHERE gov_items.id = v.id;
  UPDATE public.gov_items SET due_at = '2026-12-01 08:00+00' WHERE id = i7;
  UPDATE public.gov_items SET decided_at = '2026-09-15 09:00+00' WHERE id IN (i1, i2, i3);
  UPDATE public.gov_items SET decided_at = '2026-10-20 09:00+00' WHERE id IN (i4, i5, i6);
  UPDATE public.gov_items SET decided_at = '2026-11-05 10:00+00' WHERE id = i8;
  UPDATE public.gov_decisions SET decided_at = '2026-09-15 09:00+00', applied_at = CASE WHEN applied_at IS NULL THEN NULL ELSE '2026-09-20 09:00+00'::timestamptz END WHERE id IN (d1, d2, d3);
  UPDATE public.gov_decisions SET decided_at = '2026-10-20 09:00+00', applied_at = CASE WHEN applied_at IS NULL THEN NULL ELSE '2026-10-25 09:00+00'::timestamptz END WHERE id IN (d4, d5, d6, d7);
  UPDATE public.gov_decisions SET decided_at = '2026-11-05 10:00+00', applied_at = '2026-11-06 09:00+00' WHERE id = d8;
  UPDATE public.gov_decisions SET impact_recorded_at = '2026-11-03 09:00+00' WHERE id = d1;
  UPDATE public.gov_decisions SET impact_recorded_at = '2026-11-12 09:00+00' WHERE id = d3;
  UPDATE public.gov_meetings SET created_at = '2026-08-28 08:00+00', opened_at = '2026-09-15 07:05+00', closed_at = '2026-09-18 12:00+00' WHERE id = mt_sep;
  UPDATE public.gov_meetings SET created_at = '2026-10-02 08:00+00', opened_at = '2026-10-20 07:05+00', closed_at = '2026-10-23 12:00+00' WHERE id = mt_oct;
  UPDATE public.gov_meetings SET created_at = '2026-11-01 08:00+00' WHERE id = mt_nov;
  UPDATE public.gov_minutes SET approved_at = '2026-09-18 11:00+00', updated_at = '2026-09-17 15:00+00' WHERE meeting_id = mt_sep;
  UPDATE public.gov_minutes SET approved_at = '2026-10-23 11:00+00', updated_at = '2026-10-22 15:00+00' WHERE meeting_id = mt_oct;
  UPDATE public.gov_votes SET cast_at = '2026-09-15 08:30+00' WHERE item_id IN (i1, i2, i3);
  UPDATE public.gov_votes SET cast_at = '2026-10-20 08:30+00' WHERE item_id IN (i4, i5, i6);
  UPDATE public.gov_votes SET cast_at = '2026-11-19 10:00+00' WHERE item_id = i10;
  UPDATE public.gov_recusals SET created_at = '2026-10-19 12:00+00' WHERE item_id = i4;
  UPDATE public.gov_circulations SET opened_at = '2026-11-18 08:00+00', closes_at = '2026-11-23 20:00+00' WHERE item_id = i10;
  UPDATE public.gov_exceptions SET created_at = granted_on::timestamptz;
  UPDATE public.gov_targets SET created_at = '2026-10-01 08:00+00';
END $$;
