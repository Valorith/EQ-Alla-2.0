import { IconImage } from "./icon-image";

type SpellIconProps = {
  icon: string;
  name: string;
  size?: "sm" | "md" | "lg";
};

const iconSizes = {
  sm: { className: "size-9 rounded-xl text-[10px]", pixels: 36 },
  md: { className: "size-10 rounded-xl text-xs", pixels: 40 },
  lg: { className: "size-14 rounded-2xl text-base", pixels: 56 }
} as const;

export function SpellIcon({ icon, name, size = "sm" }: SpellIconProps) {
  return (
    <IconImage
      src={/^\d+$/.test(icon) ? `/assets/spell-icons/${icon}.png` : null}
      name={name}
      pixelSize={iconSizes[size].pixels}
      className={iconSizes[size].className}
    />
  );
}
