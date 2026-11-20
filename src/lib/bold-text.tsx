import type { ReactNode } from "react";
import { splitBold } from "./split-bold";

export function BoldText({ text }: { text: string }): ReactNode {
  return splitBold(text).map((p, i) =>
    p.bold ? (
      <strong key={i} className="font-semibold">
        {p.text}
      </strong>
    ) : (
      <span key={i}>{p.text}</span>
    ),
  );
}
