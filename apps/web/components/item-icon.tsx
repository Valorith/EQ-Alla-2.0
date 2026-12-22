import { IconImage } from "./icon-image";

type ItemIconProps = {
  icon: string;
  name: string;
  size?: "xs" | "sm" | "md" | "lg";
  tooltipItemId?: number;
};

const iconSizes = {
  xs: { className: "size-8 rounded-lg text-[10px]", pixels: 32 },
  sm: { className: "size-9 rounded-xl text-xs", pixels: 36 },
  md: { className: "size-12 rounded-2xl text-sm", pixels: 48 },
  lg: { className: "size-16 rounded-[20px] text-lg", pixels: 64 }
} as const;

export function ItemIcon({ icon, name, size = "md", tooltipItemId }: ItemIconProps) {
  return (
    <IconImage
      src={/^\d+$/.test(icon) ? `/assets/item-icons/item_${icon}.png` : null}
      name={name}
      pixelSize={iconSizes[size].pixels}
      className={iconSizes[size].className}
      tooltipItemId={tooltipItemId}
    />
  );
}
