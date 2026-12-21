import { LoaderCircle } from "lucide-react";
import type { ComponentProps } from "react";
import { twMerge } from "tailwind-merge";

export function Spinner({ className, ...props }: ComponentProps<"svg">) {
  return (
    <LoaderCircle
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={twMerge(
        "size-4 animate-spin motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}
