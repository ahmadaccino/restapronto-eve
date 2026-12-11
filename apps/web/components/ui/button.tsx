import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { Slot } from "radix-ui";

/**
 * Button
 *
 * Same shapes as the landing page: a pill for anything that floats, a soft
 * rounded rect for anything inside a card.
 */
const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center border border-transparent bg-clip-padding font-medium whitespace-nowrap outline-none select-none focus-visible:ring-3 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "rounded-lg bg-primary text-primary-foreground transition-colors hover:bg-primary/80",
        secondary:
          "rounded-lg bg-secondary text-secondary-foreground transition-colors hover:bg-secondary/70",
        outline:
          "rounded-lg border-border bg-background transition-colors hover:bg-secondary",
        ghost: "rounded-lg transition-colors hover:bg-secondary",
        destructive:
          "rounded-lg bg-destructive/10 text-destructive transition-colors hover:bg-destructive/20",
        link: "text-primary underline-offset-4 hover:underline",
        /*
         * The floating pill the landing page uses in its header. Sizes are
         * fixed px and the icon sits 2px above the label baseline box, so it
         * ignores `size`.
         */
        pill: "items-start gap-[7px] rounded-pill border-0 bg-background px-[22px] py-[16px] text-[14px] leading-[20px] tracking-pill text-foreground shadow-pill mobile:px-[18px] mobile:py-[12px] mobile:leading-[18px] [&_svg]:h-[20px] [&_svg]:w-[17px] mobile:[&_svg]:h-[18px] mobile:[&_svg]:w-[15.3px] [&>[data-slot=button-label]]:mt-[2px]",
      },
      size: {
        default: "h-8 gap-1.5 px-2.5 text-sm [&_svg:not([class*='size-'])]:size-4",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-3 text-sm [&_svg:not([class*='size-'])]:size-4",
        icon: "size-8 [&_svg:not([class*='size-'])]:size-4",
        none: "",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      className={cn(
        buttonVariants({
          variant,
          size: size ?? (variant === "pill" ? "none" : "default"),
          className,
        }),
      )}
      {...props}
    />
  );
}

export { Button, buttonVariants };
