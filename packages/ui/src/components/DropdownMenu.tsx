import * as React from "react";
import * as RadixDropdownMenu from "@radix-ui/react-dropdown-menu";
import { cn } from "../lib/cn";
import { OnColor } from "./Button";

export interface DropdownMenuItemProps {
  onSelect?: () => void;
  asChild?: boolean;
  children: React.ReactNode;
  className?: string;
  /** Shown greyed out and can't be picked (say why in its text). */
  disabled?: boolean;
}

export function DropdownMenu({
  children,
  open,
  onOpenChange,
}: {
  children: React.ReactNode;
  /** Optional: to close it from inside (a pick that settles it). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <RadixDropdownMenu.Root open={open} onOpenChange={onOpenChange}>
      {children}
    </RadixDropdownMenu.Root>
  );
}

export function DropdownMenuTrigger({ asChild, children }: { asChild?: boolean; children: React.ReactNode }) {
  return <RadixDropdownMenu.Trigger asChild={asChild}>{children}</RadixDropdownMenu.Trigger>;
}

export function DropdownMenuContent({
  children,
  align = "end",
  className,
}: {
  children: React.ReactNode;
  align?: "start" | "end";
  className?: string;
}) {
  return (
    <RadixDropdownMenu.Portal>
      <RadixDropdownMenu.Content
        align={align}
        sideOffset={6}
        className={cn(
          "z-50 min-w-[12rem] overflow-hidden rounded-lg border border-neutral-200 bg-white p-1 shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:zoom-in-95",
          className,
        )}
      >
        <OnColor on={false}>{children}</OnColor>
      </RadixDropdownMenu.Content>
    </RadixDropdownMenu.Portal>
  );
}

export function DropdownMenuItem({ onSelect, asChild, children, className, disabled }: DropdownMenuItemProps) {
  return (
    <RadixDropdownMenu.Item
      onSelect={onSelect}
      asChild={asChild}
      disabled={disabled}
      className={cn(
        "flex cursor-pointer select-none items-center gap-2 rounded px-3 py-2 text-body text-neutral-700 outline-none data-[highlighted]:bg-neutral-50 data-[highlighted]:text-neutral-900 data-[disabled]:cursor-default data-[disabled]:text-neutral-400",
        className,
      )}
    >
      {children}
    </RadixDropdownMenu.Item>
  );
}
