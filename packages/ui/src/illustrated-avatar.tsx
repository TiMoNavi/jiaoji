import type { ComponentProps, CSSProperties } from "react";
import { cn } from "./utils";

// 原创扁平插画，构图参考 references/homepage/docs/screenshots/v6/1440-top.png。
export const illustratedPortraits = [
  { background: "#ebe1ff", skin: "#d28a69", hair: "#281937", shirt: "#6847d5", style: "coil" },
  { background: "#ffedde", skin: "#9a5c40", hair: "#3c2224", shirt: "#ed9721", style: "bun" },
  { background: "#e4effb", skin: "#e9a977", hair: "#583b32", shirt: "#134a75", style: "cap" },
  { background: "#e3e4ff", skin: "#b47350", hair: "#181324", shirt: "#8d80df", style: "crop" },
  { background: "#f0e4ff", skin: "#f0b48e", hair: "#a74340", shirt: "#545bd1", style: "bob" },
  { background: "#e5efd9", skin: "#9c654f", hair: "#2e1832", shirt: "#507355", style: "coil" },
] as const;

type IllustratedAvatarProps = Omit<ComponentProps<"span">, "children" | "aria-label"> & {
  portrait?: number;
  label?: string;
};

type Portrait = (typeof illustratedPortraits)[number];

function PortraitDetails({ subject }: { subject: Portrait }) {
  return (
    <>
      <span
        className="absolute top-[19%] left-[28%] h-[49%] w-[45%] rounded-t-[60%] rounded-b-[40%]"
        style={{ background: subject.hair }}
      />
      {subject.style === "bun" && (
        <span
          className="absolute top-[10%] left-[25%] size-[26%] rounded-full"
          style={{ background: subject.hair }}
        />
      )}
      {subject.style === "coil" && (
        <span
          className="absolute top-[13%] left-[28%] size-[27%] rounded-full"
          style={{ background: subject.hair }}
        />
      )}
      <span
        className="absolute top-[29%] left-[37%] h-[36%] w-[34%] rounded-[48%]"
        style={{ background: subject.skin }}
      />
      <span
        className="absolute top-[21%] left-[32%] h-[16%] w-[39%] -rotate-12 rounded-t-full rounded-br-full"
        style={{ background: subject.style === "cap" ? "#f9ba53" : subject.hair }}
      />
      <span className="absolute top-[42%] left-[49%] h-[3%] w-[4%] rounded-full bg-night" />
      <span className="absolute top-[41%] left-[63%] h-[3%] w-[4%] rounded-full bg-night" />
      <span
        className="absolute top-[59%] left-[44%] h-[15%] w-[15%] rounded-b-full"
        style={{ background: subject.skin }}
      />
      <span
        className="absolute top-[69%] left-[13%] h-[53%] w-[74%] rounded-[45%_45%_0_0]"
        style={{ background: subject.shirt }}
      />
    </>
  );
}

export function IllustratedAvatar({
  portrait = 0,
  label,
  className,
  style,
  ...props
}: IllustratedAvatarProps) {
  const subject = illustratedPortraits[portrait] ?? illustratedPortraits[0];
  return (
    <span
      {...props}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? "img" : undefined}
      className={cn(
        "relative isolate inline-block size-12 shrink-0 overflow-hidden rounded-full",
        className,
      )}
      style={{ background: subject.background, ...style } satisfies CSSProperties}
    >
      <PortraitDetails subject={subject} />
    </span>
  );
}
