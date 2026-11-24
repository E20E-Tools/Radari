import type * as React from "react";

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "model-viewer": React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
        src?: string;
        "animation-name"?: string;
        autoplay?: boolean | "";
        "interaction-prompt"?: string;
        "shadow-intensity"?: string;
        exposure?: string;
        "camera-orbit"?: string;
        "disable-zoom"?: boolean | "";
        "disable-pan"?: boolean | "";
        loading?: string;
      };
    }
  }
}
