import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { requestWorkspaceRpc } from "./request-workspace-rpc";
import { assertActiveAdmin } from "./admin-guard";
import {
  requestAccessSchema,
  workspaceDraftSchema,
  requestActionSchema,
} from "./request-workspace";

const base = [requireSupabaseAuth, featureGuard("requests")] as const;
export const getRequestDepartmentGrants = createServerFn({ method: "GET" })
  .middleware(base)
  .inputValidator((v: unknown) => z.object({ userId: z.string().uuid() }).parse(v))
  .handler(async ({ context, data }) => {
    const db = await assertActiveAdmin(context, "request.permissions");
    const { data: result, error } = await requestWorkspaceRpc(db, "request_workspace_grants", {
      _user: data.userId,
    });
    if (error) throw new Error("Could not load request permissions.");
    return z.object({ quadrants: z.array(z.string()), security: z.boolean() }).parse(result);
  });
export const setRequestDepartmentGrants = createServerFn({ method: "POST" })
  .middleware(base)
  .inputValidator((v: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        quadrants: z.array(z.string().min(1).max(120)).max(100),
        security: z.boolean(),
      })
      .parse(v),
  )
  .handler(async ({ context, data }) => {
    const db = await assertActiveAdmin(context, "request.permissions");
    const { error } = await requestWorkspaceRpc(db, "request_workspace_grant", {
      _user: data.userId,
      _quadrants: data.quadrants,
      _security: data.security,
    });
    if (error) throw new Error("Could not save request permissions.");
    return { ok: true };
  });
export const getRequestWorkspaceAccess = createServerFn({ method: "GET" })
  .middleware(base)
  .handler(async ({ context }) => {
    const { data, error } = await requestWorkspaceRpc(context.supabase, "request_workspace_access");
    if (error) {
      if (error.code === "42883" || error.code === "PGRST202")
        return {
          installed: false,
          admin: false,
          staff: false,
          cybersecurity: false,
          quadrants: [],
          editableItems: [],
        };
      throw new Error("Could not verify request permissions.");
    }
    return requestAccessSchema.parse(data);
  });
export const saveRequestWorkspaceDraft = createServerFn({ method: "POST" })
  .middleware(base)
  .inputValidator((v: unknown) => workspaceDraftSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { data: result, error } = await requestWorkspaceRpc(
      context.supabase,
      "request_workspace_save",
      {
        _id: data.id ?? null,
        _revision: data.revision ?? null,
        _item_id: data.itemId,
        _item: data.item,
        _name: data.requesterName,
        _opportunities: data.opportunities,
        _reason: data.reason,
      },
    );
    if (error)
      throw new Error(
        "Request could not be saved. Verify permissions and refresh if another person changed it.",
      );
    return z.string().uuid().parse(result);
  });
export const decideRequestWorkspace = createServerFn({ method: "POST" })
  .middleware(base)
  .inputValidator((v: unknown) => requestActionSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { data: result, error } = await requestWorkspaceRpc(
      context.supabase,
      "request_workspace_decide",
      {
        _id: data.id,
        _revision: data.revision,
        _action: data.action,
        _reason: data.reason,
      },
    );
    if (error)
      throw new Error(
        "Decision could not be applied. Verify access, request version and required approvals.",
      );
    return z
      .object({
        id: z.string().uuid(),
        revision: z.number().int(),
        status: z.string(),
        stage: z.string(),
        item_id: z.string().nullable(),
      })
      .parse(result);
  });
