import type { LoginStyle } from "@/lib/login-style";
import { RINGS, RING_COLOR_VAR, type Category } from "@/lib/radar-types";

export default function LoginBackdrop({
  style,
  categories,
}: {
  style: LoginStyle;
  categories: Category[];
}) {
  if (style === "blueprint")
    return (
      <div className="login-blueprint-bg" aria-hidden="true">
        {categories.slice(0, 4).map((category) => (
          <span key={category.id}>{category.name}</span>
        ))}
      </div>
    );
  if (style === "orbit")
    return (
      <div className="login-orbit-layer" aria-hidden="true">
        <svg className="login-orbits" viewBox="0 0 800 800">
          {RINGS.map((ring, index) => (
            <g key={ring} className={`login-orbit-ring login-orbit-${index}`}>
              <circle
                cx="400"
                cy="400"
                r={140 + index * 65}
                fill="none"
                stroke={RING_COLOR_VAR[ring]}
                strokeOpacity="0.25"
              />
              <circle cx={540 + index * 65} cy="400" r="5" fill={RING_COLOR_VAR[ring]} />
            </g>
          ))}
        </svg>
      </div>
    );
  if (style === "glass") return <div className="login-aurora" aria-hidden="true" />;
  return null;
}
