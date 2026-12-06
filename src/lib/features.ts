/** Service registry: display gates never replace the existing authorization rules. */
export type FeatureRole = "guest" | "signed_in" | "viewer" | "editor" | "admin";
export const AUDIENCES = ["everyone", "signed_in", "staff", "admins"] as const;
export type FeatureAudience = (typeof AUDIENCES)[number];
export interface FeatureDefinition {
  key: string;
  group: string;
  nameEn: string;
  descEn: string;
  routes: string[];
  serverFns: string[];
  apiRoutes: string[];
  jobs: string[];
  dependsOn?: string[];
  dependsOnAny?: string[];
  core?: boolean;
  defaultOn: boolean;
}
export const FEATURE_GROUPS = [
  ["explore", "Explore", "explore"],
  ["history", "History", "history"],
  ["governance", "Governance", "governance"],
  ["ai", "AI", "ai"],
  ["content", "Content & administration", "content"],
  ["integrations", "Integrations & sharing", "integrations"],
  ["identity", "Identity & access", "identity"],
  ["extras", "Extras", "extras"],
] as const;
const feature = (
  key: string,
  group: string,
  nameEn: string,
  routes: string[] = [],
  extra: Partial<FeatureDefinition> = {},
): FeatureDefinition => ({
  key,
  group,
  nameEn,
  descEn: nameEn,
  routes,
  serverFns: [],
  apiRoutes: [],
  jobs: [],
  defaultOn: true,
  ...extra,
});
export const FEATURES: readonly FeatureDefinition[] = [
  feature("radar_home", "explore", "Radar", ["/", "/help"], { core: true }),
  feature("tech_detail", "explore", "Technology details", ["/tech/$itemId"], {
    core: true,
    serverFns: [
      "getTechnologyPolicy",
      "getTechnologyPermissionAdmin",
      "setTechnologyOwner",
      "setCybersecurityApprover",
    ],
  }),
  feature("technologies_list", "explore", "Technologies", ["/technologies"]),
  feature("sections", "explore", "Sections", ["/sections/$sectionId"]),
  feature("search_palette", "explore", "Quick finder"),
  feature("compare", "explore", "Compare", ["/compare"]),
  feature("inspector", "explore", "Package inspector", ["/inspector"]),
  feature("radar_updates", "explore", "What's new strip", [], {
    descEn: "Strip under the main menu with recent changes, decisions and reviews due",
  }),
  feature("follows", "explore", "Follows & notifications", ["/notifications"], {
    jobs: ["/api/public/jobs/notification-email"],
  }),
  feature("discussion", "explore", "Questions & discussion", [], {
    serverFns: [
      "listItemComments",
      "addItemComment",
      "editItemComment",
      "hideItemComment",
      "unhideItemComment",
    ],
  }),
  feature("team_usage", "explore", "Team usage & Hold report", [], {
    serverFns: [
      "listItemTeams",
      "listTeams",
      "saveTeam",
      "setTeamUsage",
      "listTeamSuggestions",
      "getHoldReport",
    ],
  }),
  feature("history", "history", "History", ["/history"]),
  feature("timeline", "history", "Timeline", ["/timeline"]),
  feature("trends", "history", "Trends", ["/trends"]),
  feature(
    "requests",
    "governance",
    "Requests",
    ["/requests", "/requests/$requestId", "/manage/requests", "/cyber-review"],
    {
      serverFns: [
        "listTechnologyRequests",
        "getCyberWorklist",
        "withdrawRequest",
        "updateRequest",
        "sendRequestToCommittee",
        "getRequestCommittee",
        "submitTechnologyRequest",
        "replyTechnologyRequest",
        "getGovernance",
        "actOnRequest",
        "listReviewers",
        "getRequestWorkspaceAccess",
        "saveRequestWorkspaceDraft",
        "decideRequestWorkspace",
        "getRequestDepartmentGrants",
        "setRequestDepartmentGrants",
      ],
    },
  ),
  feature("assessments", "governance", "Assessments", [], {
    serverFns: [
      "listCriteria",
      "listAssessments",
      "saveAssessment",
      "setAssessmentStatus",
      "listApprovedForCompare",
    ],
  }),
  feature("reviews", "governance", "Team workspace & reviews", ["/reviews"]),
  feature("dashboard", "governance", "Dashboard", ["/dashboard", "/dashboard/technologies"]),
  feature("saved_views", "explore", "Saved views", [], { dependsOn: ["dashboard"] }),
  feature("dependencies", "governance", "Dependency map", ["/dependencies"]),
  feature("lifecycle_data", "governance", "Lifecycle data", [], {
    descEn:
      "End of support (endoflife.date), known advisories (OSV.dev) and licence watch on technology pages",
    defaultOn: false,
    serverFns: ["getLifecycle", "saveLifecycleSources"],
    jobs: ["/api/public/jobs/lifecycle-refresh"],
  }),
  feature("governance_center", "governance", "Governance center", ["/manage/governance"], {
    core: true,
    serverFns: ["listAdminActions", "decideAdminAction", "aiKeyStatus"],
  }),
  feature(
    "governance_committee",
    "governance",
    "Governance committee",
    ["/manage/committee", "/manage/committee/*", "/decisions"],
    {
      jobs: ["/api/public/jobs/committee-reminders"],
      serverFns: [
        "getGovAccess",
        "getGovBoard",
        "getGovMeeting",
        "getGovCirculation",
        "getGovMetrics",
        "getPublicDecisions",
        "govMutate",
        "govAiItemSummary",
        "govAiMinutesDraft",
        "govAiImpact",
        "govAiMeetingPrep",
      ],
    },
  ),
  feature("security_audit", "identity", "Security audit", ["/security"], {
    serverFns: [
      "getSecurityAccess",
      "getSecuritySummary",
      "searchSecurityEvents",
      "listSecurityViewers",
      "setSecurityViewer",
    ],
  }),
  feature("ops_monitoring", "identity", "Error & service monitoring", ["/monitoring"], {
    serverFns: [
      "getMonitoringAccess",
      "getErrorSummary",
      "searchErrors",
      "setErrorStatus",
      "getHealthSummary",
      "setServiceConfig",
      "runHealthChecksNow",
      "getJobStatus",
      "previewMonitoringPrune",
    ],
    apiRoutes: ["/api/public/client-error"],
    jobs: ["/api/public/jobs/health-checks"],
  }),
  feature(
    "dependency_monitoring",
    "identity",
    "Dependency vulnerability monitoring",
    ["/dependency-monitoring"],
    {
      serverFns: ["getDependencySummary"],
      apiRoutes: ["/api/public/dependency-scan"],
    },
  ),
  feature("ai", "ai", "AI services", ["/assistants"], {
    serverFns: ["getAiProvider", "saveAiProvider", "aiProviderSecretStatus"],
  }),
  feature("ai_insights", "ai", "AI insights", [], {
    dependsOn: ["ai"],
    serverFns: [
      "requestTechInsight",
      "aiItemAssist",
      "aiConsistencyCheck",
      "aiExecutiveBriefing",
      "aiFollowDigest",
      "aiMapImportColumns",
      "aiCyberBrief",
      "aiOwnerReview",
      "aiExitPlan",
      "aiTextFixes",
    ],
  }),
  feature("ai_trends", "ai", "AI technology trends", [], {
    dependsOn: ["ai", "trends"],
    defaultOn: false,
    serverFns: ["getAiTrends", "refreshAiTrendsNow", "getTrendsLastRun"],
    jobs: ["/api/public/jobs/ai-trends"],
  }),
  feature("ai_release_notes", "ai", "AI release-notes summary", [], {
    descEn:
      "On request, summarises a technology's public release notes: breaking changes, licence and security fixes",
    dependsOn: ["ai"],
    defaultOn: false,
    serverFns: ["aiReleaseNotes"],
  }),
  feature("ai_assistant", "ai", "Archy — intelligent assistant", [], {
    descEn: "Archy, welcome greeting, voice and assistant chat",
    dependsOn: ["ai"],
    serverFns: ["askAssistant", "rateAnswer", "aiSearch", "searchOfficialDocs"],
    apiRoutes: ["/api/assistant"],
  }),
  feature("ai_radar_changes", "ai", "Archy — change the radar", [], {
    descEn: "Archy prepares additions, moves and edits from a chat message; people confirm them",
    dependsOn: ["ai"],
    serverFns: ["proposeRadarChange"],
  }),
  feature("ai_analyst", "ai", "AI Suggest", ["/ai-suggest"], {
    dependsOn: ["ai"],
    serverFns: [
      "listAiSuggestions",
      "reviewSuggestItem",
      "approveSuggestedCandidate",
      "approveSuggestedMove",
      "aiExplainMove",
    ],
  }),
  feature("ai_monthly_review", "ai", "Monthly AI review", [], {
    dependsOn: ["ai"],
    serverFns: ["runMonthlyReviewNow"],
    jobs: ["/api/public/jobs/ai-monthly-review"],
  }),
  feature("ai_suggest_email", "ai", "AI Suggest monthly email", [], {
    dependsOn: ["ai_monthly_review"],
    defaultOn: false,
  }),
  feature("ai_classify", "ai", "Smart classification", [], {
    dependsOn: ["ai"],
    serverFns: [
      "suggestPlacement",
      "adviseOnRequest",
      "adviseOnDraft",
      "checkRequestDraft",
      "aiMoveReason",
      "aiTriageRequest",
    ],
  }),
  // Architecture assistants (Nov 2026): staged in drizzle/migrations/0154_ai_architecture_assistants.sql,
  // each off until the owner approves it. Cards live on /assistants.
  feature("ai_adr_review", "ai", "ADR review assistant", [], {
    descEn:
      "Critiques a draft architecture decision record against the radar and earlier decisions",
    dependsOn: ["ai"],
    defaultOn: false,
    serverFns: ["aiAdrReview"],
  }),
  feature("ai_impact_analysis", "ai", "Ring move impact analyzer", [], {
    descEn: "Lists the teams, requests and related technologies a ring move affects",
    dependsOn: ["ai"],
    defaultOn: false,
    serverFns: ["aiImpactAnalysis"],
  }),
  feature("ai_duplicate_check", "ai", "Duplicate detector", [], {
    descEn: "Flags proposed technologies that overlap radar items or open requests",
    dependsOn: ["ai"],
    defaultOn: false,
    serverFns: ["aiDuplicateCheck"],
  }),
  feature("ai_request_writer", "ai", "Request-writing assistant", [], {
    descEn: "Turns rough notes into a clear, complete technology request draft",
    dependsOn: ["ai"],
    defaultOn: false,
    serverFns: ["aiRequestWriter"],
  }),
  feature("ai_committee_questions", "ai", "Committee question prep", [], {
    descEn: "Drafts the questions the committee should ask about a request",
    dependsOn: ["ai"],
    defaultOn: false,
    serverFns: ["aiCommitteeQuestions"],
  }),
  feature("ai_owner_suggestion", "ai", "Owner suggestion", [], {
    descEn: "Proposes a likely steward for a technology from past activity (admins)",
    dependsOn: ["ai"],
    defaultOn: false,
    serverFns: ["aiOwnerSuggestion"],
  }),
  // AI report and dashboard builder (Nov 2026): added in drizzle/migrations/0156_ai_view_builder.sql
  // and switched on by 0157 (owner approved 2026-11-27). The AI returns a declarative spec; the server runs it.
  feature("ai_report_builder", "ai", "AI report builder", [], {
    descEn: "Ask for a report in plain language on the Reports screen; it is built from radar data",
    dependsOn: ["ai"],
    defaultOn: false,
    serverFns: ["aiBuildReport", "runAiReport"],
  }),
  feature("ai_dashboard_builder", "ai", "AI dashboard builder", [], {
    descEn: "Ask for dashboard tiles and charts, preview them and pin the ones that work",
    dependsOn: ["ai"],
    defaultOn: false,
    serverFns: [
      "aiBuildDashboard",
      "runAiDashboard",
      "listAiPanels",
      "saveAiPanel",
      "setAiPanelPinned",
      "deleteAiPanel",
    ],
  }),
  feature("excel_import", "content", "Excel import"),
  feature("demo_data", "content", "Demo data snapshots & import"),
  feature("git_sync", "content", "Git sync", [], {
    serverFns: ["getGitSyncStatus", "setGitSyncMode"],
  }),
  feature("reports_activity", "content", "Reports & activity", ["/manage/report"], {
    serverFns: [
      "downloadFullCsv",
      "getQuarterlyReport",
      "getQuarterlyReportSchedule",
      "saveQuarterlyReportSchedule",
    ],
    // Quarterly report email: also needs the staged schedule switch (off by default).
    jobs: ["/api/public/jobs/quarterly-report"],
  }),
  feature("monthly_report_email", "content", "Monthly report email", [], {
    // Off until the owner approves email and a schedule (matches the database default).
    defaultOn: false,
    dependsOn: ["reports_activity"],
    jobs: ["/api/public/jobs/monthly-report"],
  }),
  feature("appearance", "content", "Appearance", [], {
    core: true,
    apiRoutes: ["/brand/$file"],
    serverFns: ["getHomeLayout", "saveHomeLayout"],
  }),
  feature("backups", "content", "Backups", [], {
    core: true,
    serverFns: ["dataCleanup"],
    jobs: ["/api/public/jobs/data-cleanup"],
  }),
  feature("scheduled_backup", "content", "Scheduled weekly backup", [], {
    // Off until the owner approves the schedule (matches the database default).
    defaultOn: false,
    dependsOn: ["backups"],
    jobs: ["/api/public/jobs/radar-backup"],
  }),
  feature("settings_access", "content", "Settings & menu administration", ["/manage"], {
    core: true,
    // System health -> Architecture & diagrams (admin-only; snapshot table staged in supabase/pending)
    // and Component map (admin-only; map built from the code at build time, no database).
    serverFns: ["getArchitecture", "refreshArchitecture", "rebuildDiagrams", "getCodeMap"],
    jobs: ["/api/public/jobs/architecture-snapshot"],
  }),
  feature(
    "identity_security",
    "identity",
    "Sign-in, permissions & security protection",
    ["/auth", "/reset-password"],
    { core: true },
  ),
  feature("help", "extras", "Help", ["/manage/help"], { core: true }),
  feature("first_visit_tour", "extras", "Show first-visit tour"),
  feature("evaluation_reminder", "governance", "Monthly evaluation reminder", [], {
    defaultOn: false,
    dependsOn: ["reviews", "follows"],
    serverFns: ["getEvaluationReminder", "previewEvaluationReminder", "saveEvaluationReminder"],
    jobs: ["/api/public/jobs/evaluation-reminder"],
  }),
  feature("public_api", "integrations", "Public API", ["/api-docs"], {
    apiRoutes: ["/api/public/v1/*"],
  }),
  feature("public_export_feed", "integrations", "Public export & feed", [], {
    apiRoutes: ["/api/public/radar"],
  }),
  feature("embed", "integrations", "Embed", ["/embed"]),
  feature("integrations_center", "integrations", "Integration center", ["/manage/integrations"], {
    serverFns: ["connectorSecretStatus", "saveConnector", "testConnector"],
  }),
  feature("webhooks", "integrations", "Webhooks", [], {
    serverFns: [
      "getTeamWebhooks",
      "saveTeamWebhook",
      "deleteTeamWebhook",
      "flushTeamWebhooksNow",
      "retryDeadWebhook",
      "testTeamWebhook",
    ],
    jobs: ["/api/public/jobs/team-webhooks"],
  }),
  feature("usage_discovery", "integrations", "Technology usage discovery", ["/usage"], {
    descEn:
      "Reads dependency manifests in connected GitHub organizations and shows which repositories use each technology",
    // Off until the owner approves the GitHub token and the schedule (matches the staged SQL).
    defaultOn: false,
    serverFns: [
      "getUsageReport",
      "saveUsageOrg",
      "removeUsageOrg",
      "scanUsageOrgNow",
      "saveUsageAlias",
      "removeUsageAlias",
    ],
    jobs: ["/api/public/jobs/usage-discovery"],
  }),
  feature("adr_viewer", "integrations", "ADR viewer", [], {
    serverFns: ["fetchAdr", "adrSourceInfo"],
  }),
  feature("ticketing", "integrations", "Tickets for committee decisions", [], {
    descEn:
      "Creates a Jira Cloud or Azure DevOps ticket when the committee decides or a technology moves to Hold",
    defaultOn: false,
    serverFns: ["getTicketing", "saveTicketing", "testTicketing", "retryTicket", "discardTicket"],
    jobs: ["/api/public/jobs/ticketing"],
  }),
  feature("chat_bot", "integrations", "Slack and Teams radar lookup", [], {
    descEn: "Answers /radar <technology> in Slack or Teams from public radar data only",
    defaultOn: false,
    apiRoutes: ["/api/public/chat/slack", "/api/public/chat/teams"],
  }),
  feature("sso", "identity", "Single sign-on", [], {
    serverFns: ["getSsoDomain"],
  }),
  feature("api_keys", "identity", "API keys", [], {
    dependsOnAny: ["public_api", "git_sync"],
    serverFns: ["listApiKeys", "createApiKey", "revokeApiKey"],
  }),
  feature("weekly_digest", "identity", "Weekly digest", [], {
    dependsOn: ["follows"],
    jobs: ["/api/public/jobs/weekly-digest"],
    serverFns: ["previewWeeklyDigest", "testWeeklyDigest", "weeklyDigestEmailAvailable"],
  }),
  feature("qr_share", "extras", "QR sharing"),
  feature("print_pdf", "extras", "Print & PDF"),
  feature("intro_video", "extras", "Introduction video"),
  feature("help_booklet", "extras", "Help booklet", [], {
    apiRoutes: ["/downloads/e20e-tech-radar-help-booklet.pdf"],
  }),
  feature("visitor_analytics", "extras", "Visitor analytics", [], {
    apiRoutes: ["/api/public/track"],
  }),
  feature("unmet_searches", "extras", "Unmet searches report", [], {
    dependsOn: ["visitor_analytics"],
    serverFns: ["getUnmetSearches", "dismissUnmetSearch", "restoreUnmetSearch"],
  }),
  feature("tech_feedback", "explore", "Technology page feedback widget", [], {
    apiRoutes: ["/api/public/feedback"],
    serverFns: ["getFeedbackReport", "getFeedbackSummaryPreview"],
  }),
  feature("tech_feedback_summary", "governance", "Monthly feedback summary", [], {
    defaultOn: false,
    dependsOn: ["tech_feedback", "follows"],
    jobs: ["/api/public/jobs/evaluation-reminder"],
  }),
  // Threaded request comments (Nov 2026): drizzle/migrations/0163_request_comments.sql, applied and
  // switched on 2026-11-28 (owner approved). Database functions check this switch too.
  feature("request_comments", "governance", "Request comments", [], {
    descEn: "Threaded comments with mentions and resolve on each request",
    dependsOn: ["requests"],
    defaultOn: false,
  }),
  feature("request_sla", "governance", "Request response-time targets", [], {
    dependsOn: ["requests"],
    serverFns: [
      "getRequestSla",
      "saveRequestSla",
      "escalateOverdueRequests",
      "savePublicHoliday",
      "removePublicHoliday",
    ],
    jobs: ["/api/public/jobs/request-escalation"],
  }),
  feature("request_update_email", "governance", "Request update emails", [], {
    defaultOn: false,
    dependsOn: ["requests"],
    jobs: ["/api/public/jobs/request-update-email"],
  }),
  feature("teams_notifications", "integrations", "Microsoft Teams notifications", [], {
    defaultOn: false,
    dependsOn: ["webhooks"],
  }),
  // Added 24 Nov 2026: switches for services that previously had none. All on by default,
  // so adding them changes nothing until an admin switches one off.
  feature("review_cover", "governance", "Reviewer cover while away", [], {
    descEn: "An admin names a backup reviewer for dates they are away; reviews go to the backup",
    dependsOn: ["requests"],
    serverFns: ["getReviewCover", "setReviewCover"],
  }),
  feature("job_alerts", "identity", "Scheduled job alerts", [], {
    descEn:
      "In-app alerts to admins when a scheduled job fails or the weekly trends report is late",
  }),
  feature("trends_changes", "ai", "Trends: changes since the last report", [], {
    descEn: "Lists suggested-ring changes between the current and previous AI trends report",
    dependsOn: ["ai_trends"],
  }),
  feature("move_note", "explore", "Latest move on technology pages", [], {
    descEn: "Signed-in users see when and why a technology last moved ring",
  }),
  feature("stale_reviews", "governance", "Stale technology reminders", [], {
    descEn: "Dashboard list of technologies 12 months or more in Trial or Assess without a move",
    dependsOn: ["dashboard"],
  }),
  // Governance health batch (staged, all off): derived score, tracked exit plans and a read-only
  // comparison with another radar export (drizzle/migrations/0150_exit_plan_tracking.sql).
  feature("health_score", "governance", "Technology health score", [], {
    descEn: "0–100 score with a breakdown on technology pages and a sortable dashboard list",
    defaultOn: false,
  }),
  feature("exit_plan_tracking", "governance", "Tracked exit plans", [], {
    descEn: "Hold technologies get an owned exit plan with steps, due dates and reminders",
    defaultOn: false,
    dependsOn: ["reviews"],
    serverFns: [
      "getExitPlan",
      "openExitPlan",
      "saveExitPlan",
      "saveExitPlanStep",
      "previewExitPlanReminders",
    ],
    jobs: ["/api/public/jobs/exit-plan-reminders"],
  }),
  feature("radar_comparison", "governance", "Radar comparison", ["/radar-comparison"], {
    descEn: "Admins compare another radar export with this radar; read-only, nothing is merged",
    defaultOn: false,
    serverFns: ["fetchComparisonRadar"],
  }),
];
export interface FeatureFlag {
  key: string;
  enabled: boolean;
  audience: FeatureAudience;
}
export type FeatureFlags = Record<string, FeatureFlag>;
export const FEATURE_DISABLED = "This service is currently disabled by the administrator";
export function featureState(key: string, flags: FeatureFlags): FeatureFlag {
  const def = FEATURES.find((f) => f.key === key);
  if (def?.core) return { key, enabled: true, audience: "everyone" };
  return flags[key] ?? { key, enabled: def?.defaultOn ?? false, audience: "everyone" };
}
export function isFeatureAllowed(
  key: string,
  flags: FeatureFlags,
  role: FeatureRole,
  seen: string[] = [],
): boolean {
  const def = FEATURES.find((f) => f.key === key);
  if (!def || seen.includes(key)) return false;
  if (def.core) return true;
  const state = featureState(key, flags);
  if (!state.enabled) return false;
  const audienceOk =
    state.audience === "everyone" ||
    (state.audience === "signed_in" && role !== "guest" && role !== "signed_in") ||
    (state.audience === "staff" && (role === "editor" || role === "admin")) ||
    (state.audience === "admins" && role === "admin");
  if (!audienceOk) return false;
  const chain = [...seen, key];
  return (
    (def.dependsOn ?? []).every((k) => isFeatureAllowed(k, flags, role, chain)) &&
    (!def.dependsOnAny?.length ||
      def.dependsOnAny.some((k) => isFeatureAllowed(k, flags, role, chain)))
  );
}
/**
 * Features that work now but would stop if `key` were switched off: every feature whose
 * requirements (directly or through others) need it. Nothing else is affected.
 */
export function affectedBy(
  key: string,
  flags: FeatureFlags,
  role: FeatureRole = "admin",
): string[] {
  const off: FeatureFlags = {
    ...flags,
    [key]: { ...featureState(key, flags), key, enabled: false },
  };
  return FEATURES.filter(
    (f) =>
      f.key !== key && isFeatureAllowed(f.key, flags, role) && !isFeatureAllowed(f.key, off, role),
  ).map((f) => f.key);
}
export function featureForPath(path: string): FeatureDefinition | undefined {
  const clean = path === "/" ? path : path.replace(/\/$/, "");
  return FEATURES.find((f) =>
    [...f.routes, ...f.apiRoutes, ...f.jobs].some((pattern) => {
      const regex = pattern
        .split("/")
        .map((part) =>
          part === "*"
            ? ".*"
            : part.startsWith("$")
              ? "[^/]+"
              : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        )
        .join("/");
      return new RegExp(`^${regex}$`).test(clean);
    }),
  );
}
export function stageFeature(
  flags: FeatureFlags,
  key: string,
  patch: Partial<FeatureFlag>,
): FeatureFlags {
  const def = FEATURES.find((f) => f.key === key);
  if (!def || def.core) return flags;
  return { ...flags, [key]: { ...featureState(key, flags), ...patch, key } };
}
export function changedFeatures(saved: FeatureFlags, staged: FeatureFlags): FeatureFlag[] {
  return FEATURES.filter((f) => !f.core)
    .map((f) => featureState(f.key, staged))
    .filter((f) => {
      const old = featureState(f.key, saved);
      return old.enabled !== f.enabled || old.audience !== f.audience;
    });
}
