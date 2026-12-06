import type { ProductType } from "../../api/contracts";

export function ProductIllustration({
  productType,
  variant,
}: {
  productType: ProductType;
  variant?: string | null;
}) {
  const isOutdoor = (variant ?? "").toLowerCase().includes("outdoor");

  if (productType === "hub") {
    return (
      <svg
        viewBox="0 0 64 48"
        className="h-12 w-16 text-forest"
        fill="none"
        aria-hidden="true"
      >
        <rect x="10" y="12" width="44" height="24" rx="5" fill="#E6F6F4" stroke="#123C35" strokeWidth="2" />
        <circle cx="20" cy="24" r="3" fill="#0D9488" />
        <line x1="28" y1="21" x2="46" y2="21" stroke="#123C35" strokeWidth="2" strokeLinecap="round" />
        <line x1="28" y1="27" x2="40" y2="27" stroke="#0D9488" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 64 48"
      className="h-12 w-16 text-forest"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="10"
        y="10"
        width="36"
        height="26"
        rx={isOutdoor ? "6" : "12"}
        fill="#E6F6F4"
        stroke="#123C35"
        strokeWidth="2"
      />
      <circle cx="28" cy="23" r="8" fill="#FFFFFF" stroke="#123C35" strokeWidth="2" />
      <circle cx="28" cy="23" r="3.5" fill="#0D9488" />
      <path d="M46 18l8-4v18l-8-4V18z" fill="#123C35" opacity="0.2" stroke="#123C35" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}
