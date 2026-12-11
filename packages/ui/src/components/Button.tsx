import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "../lib/cn";

/**
 * One accent color for every primary action in the app (project brief §5) — "primary"
 * is always accent-600. Don't add a second "primary-looking" variant for a different
 * screen; that's exactly the inconsistency this component exists to prevent.
 */
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium text-body transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-accent-600 text-white hover:bg-accent-700",
        secondary: "bg-neutral-100 text-neutral-900 hover:bg-neutral-200",
        outline: "border border-neutral-300 bg-transparent text-neutral-900 hover:bg-neutral-50",
        ghost: "bg-transparent text-neutral-700 hover:bg-neutral-100",
        destructive: "bg-danger-500 text-white hover:bg-danger-600",
        success: "bg-success-500 text-white hover:bg-success-600",
      },
      size: {
        default: "h-10 px-4",
        sm: "h-9 px-3 text-caption",
        lg: "h-12 px-6 text-headline",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  },
);

type Variant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;

/** The same buttons on the brand colour (a phone page's header band): white instead of red, light outlines. */
const ON_COLOR: Record<Variant, string> = {
  primary: "bg-white text-accent-700 hover:bg-white/90",
  secondary: "bg-white/15 text-white hover:bg-white/25",
  outline: "border-white/50 bg-white/10 text-white hover:bg-white/20",
  ghost: "text-white hover:bg-white/15",
  destructive: "",
  success: "",
};

const OnColorContext = React.createContext(false);

/** Buttons inside sit on the brand colour. Panels that open from them (menus, sheets) set `on={false}` again. */
export function OnColor({ on = true, children }: { on?: boolean; children: React.ReactNode }) {
  return <OnColorContext.Provider value={on}>{children}</OnColorContext.Provider>;
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  isLoading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, isLoading = false, children, disabled, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    const onColor = React.useContext(OnColorContext);
    return (
      <Comp
        className={cn(buttonVariants({ variant, size }), onColor && ON_COLOR[variant ?? "primary"], className)}
        ref={ref}
        disabled={disabled || isLoading}
        aria-busy={isLoading || undefined}
        {...props}
      >
        {asChild ? (
          children
        ) : (
          <>
            {isLoading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {children}
          </>
        )}
      </Comp>
    );
  },
);
Button.displayName = "Button";
