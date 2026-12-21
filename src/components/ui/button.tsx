import { Spinner } from "./spinner";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type ButtonHTMLAttributes } from "react";
import { twMerge } from "tailwind-merge";
const variants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-none px-6 py-2.5 text-sm font-medium transition-colors disabled:pointer-events-none [&_svg]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-white transition-[filter] hover:brightness-95 active:brightness-90",
        outline:
          "bg-white border border-gray-200 hover:bg-gray-100 active:bg-gray-200",
        ghost: "px-3 hover:bg-gray-100 active:bg-gray-200",
      },
    },
    defaultVariants: { variant: "default" },
  },
);
type Props = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof variants> & { asChild?: boolean; loading?: boolean };
export const Button = forwardRef<HTMLButtonElement, Props>(
  ({ asChild, loading, variant, className, children, ...props }, ref) => {
    const classes = twMerge(variants({ variant }), className);
    if (asChild)
      return (
        <Slot ref={ref} className={classes} {...props}>
          {children}
        </Slot>
      );
    return (
      <button
        ref={ref}
        {...props}
        className={twMerge(classes, loading && "relative")}
        disabled={loading || props.disabled}
        aria-busy={loading || undefined}
      >
        {loading ? (
          <>
            <span className="inline-flex items-center gap-2 opacity-0">
              {children}
            </span>
            <Spinner className="absolute" aria-hidden="true" />
          </>
        ) : (
          children
        )}
      </button>
    );
  },
);
