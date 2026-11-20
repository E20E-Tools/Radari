import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { getGovBoard, govMutate, type GovOp } from "@/lib/gov.functions";
import { govErrorText } from "@/lib/gov";

export const govBoardQuery = () =>
  queryOptions({
    queryKey: ["gov-board"],
    queryFn: () => getGovBoard(),
    staleTime: 15_000,
  });

/** One write helper for every committee screen: toast, refresh the board, report errors in words. */
export function useGovMutate() {
  const send = useServerFn(govMutate);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async (op: GovOp, success?: string): Promise<string | null | false> => {
    setBusy(true);
    try {
      const r = await send({ data: op });
      if (success) toast.success(success);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["gov-board"] }),
        qc.invalidateQueries({ queryKey: ["gov-meeting"] }),
        qc.invalidateQueries({ queryKey: ["gov-circulation"] }),
        qc.invalidateQueries({ queryKey: ["gov-metrics"] }),
      ]);
      return r.id;
    } catch (e) {
      toast.error(govErrorText(e instanceof Error ? e.message : String(e)));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}
