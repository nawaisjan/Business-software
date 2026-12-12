import * as React from "react";
import { Delete } from "lucide-react";
import { cn } from "../lib/cn";

/*
 * Entering money on a phone the way khata apps do (DigiKhata, Khatabook): a big "Rs" box and a
 * calculator keypad on screen instead of the phone's keyboard, so "1200 + 350" can be added up
 * while typing (plans/research/mobile-web.md).
 */

const OPS = ["+", "−", "×", "÷"] as const;
type Op = (typeof OPS)[number];
const isOp = (c: string | undefined): c is Op => !!c && (OPS as readonly string[]).includes(c);

/** The last number being typed in an expression ("12.5" in "100+12.5"). */
const lastNumber = (expr: string) => expr.split(/[+−×÷]/).pop() ?? "";

/**
 * The value of a keypad expression: × and ÷ before + and −, "%" divides its number by 100, a
 * trailing operator is ignored. Undefined while there's nothing to add up or on dividing by zero.
 * Rounded to paisa.
 */
export function evaluateAmount(expr: string): number | undefined {
  const tokens = expr.match(/\d*\.?\d+%?|[+−×÷]/g);
  if (!tokens) return undefined;
  if (isOp(tokens[tokens.length - 1])) tokens.pop();
  const value = (t: string) => (t.endsWith("%") ? Number(t.slice(0, -1)) / 100 : Number(t));
  // Multiply and divide first, keeping the + and − terms.
  const terms: number[] = [];
  const signs: Op[] = [];
  let current = value(tokens[0]!);
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i] as Op;
    const next = value(tokens[i + 1]!);
    if (op === "×") current *= next;
    else if (op === "÷") {
      if (next === 0) return undefined;
      current /= next;
    } else {
      terms.push(current);
      signs.push(op);
      current = next;
    }
  }
  terms.push(current);
  const total = terms.reduce((sum, term, i) => (i === 0 ? term : signs[i - 1] === "+" ? sum + term : sum - term), 0);
  return Number.isFinite(total) ? Math.round(total * 100) / 100 : undefined;
}

/** What one key does to the expression. */
export function pressAmountKey(expr: string, key: string): string {
  const last = expr.at(-1);
  if (key === "AC") return "";
  if (key === "⌫") return expr.slice(0, -1);
  if (key === "=") {
    const total = evaluateAmount(expr);
    return total == null ? expr : String(total);
  }
  if (isOp(key)) {
    if (!expr) return expr;
    return isOp(last) ? expr.slice(0, -1) + key : expr + key;
  }
  const number = lastNumber(expr);
  if (key === "%") return number && !number.endsWith("%") ? expr + "%" : expr;
  if (number.endsWith("%")) return expr; // a number ends at its %
  if (key === ".") return number.includes(".") ? expr : expr + (number ? "." : "0.");
  // Digits: at most two after the point (paisa), no leading zeros.
  if (/\.\d{2}$/.test(number)) return expr;
  if (number === "0") return expr.slice(0, -1) + key;
  return expr + key;
}

/** The keypad's state, shared by the amount box and the keys. `clear` starts again (the next payment), `set` from an amount. */
export function useAmountPad(onChange: (amount: number | undefined) => void) {
  const [expr, setExpr] = React.useState("");
  const press = (key: string) => {
    const next = pressAmountKey(expr, key);
    setExpr(next);
    onChange(evaluateAmount(next));
  };
  return {
    expr,
    total: evaluateAmount(expr),
    press,
    clear: () => setExpr(""),
    /** Starts from an amount (rupees), e.g. a deleted payment brought back. */
    set: (amount: number) => {
      setExpr(String(amount));
      onChange(amount);
    },
  };
}

export type AmountPadState = ReturnType<typeof useAmountPad>;

const shown = (expr: string) => expr.replace(/[+−×÷]/g, (op) => ` ${op} `);
const formatted = (n: number) => n.toLocaleString("en-PK", { maximumFractionDigits: 2 });

/** The big "Rs" box: the sum being typed, its total under it once there's an operator. */
export function AmountDisplay({
  pad,
  label,
  error,
  active,
  onActivate,
  className,
}: {
  pad: AmountPadState;
  label: string;
  /** Shown under the box; "" marks it wrong without words. */
  error?: string;
  /** The keys are showing for this box. */
  active?: boolean;
  /** Tapped: bring the keys back (they step aside while another field is typed in). */
  onActivate?: () => void;
  className?: string;
}) {
  const sum = /[+−×÷]/.test(pad.expr);
  return (
    <div className={className}>
      <div
        role="textbox"
        tabIndex={0}
        aria-readonly="true"
        aria-label={label}
        aria-invalid={error != null || undefined}
        onClick={onActivate}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") onActivate?.();
        }}
        className={cn(
          "flex min-h-16 cursor-text items-center gap-3 rounded-2xl border-2 bg-white px-4 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500",
          error != null ? "border-danger-500" : active ? "border-neutral-400" : "border-neutral-200",
        )}
      >
        <span className="text-headline font-semibold text-neutral-400">Rs</span>
        <span className="min-w-0 flex-1 break-all text-[1.75rem] font-semibold tabular-nums leading-tight text-neutral-900">
          {pad.expr ? shown(pad.expr) : <span className="text-neutral-300">0</span>}
        </span>
        {pad.expr && (
          <button
            type="button"
            aria-label="Clear"
            onClick={(e) => {
              e.stopPropagation();
              pad.press("AC");
            }}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100"
          >
            <Delete className="h-5 w-5 rtl:rotate-180" aria-hidden="true" />
          </button>
        )}
      </div>
      {sum && pad.total != null && (
        <p className="mt-1 text-end text-body font-medium tabular-nums text-neutral-600">= Rs {formatted(pad.total)}</p>
      )}
      {error && (
        <p role="alert" className="mt-1 text-caption text-danger-600">
          {error}
        </p>
      )}
    </div>
  );
}

const KEYS: { key: string; aria?: string; tone?: "op" | "wide" }[] = [
  { key: "AC", tone: "op" },
  { key: "%", tone: "op", aria: "Percent" },
  { key: "÷", tone: "op", aria: "Divide" },
  { key: "⌫", tone: "op", aria: "Delete" },
  { key: "7" },
  { key: "8" },
  { key: "9" },
  { key: "×", tone: "op", aria: "Times" },
  { key: "4" },
  { key: "5" },
  { key: "6" },
  { key: "−", tone: "op", aria: "Minus" },
  { key: "1" },
  { key: "2" },
  { key: "3" },
  { key: "+", tone: "op", aria: "Plus" },
  { key: "0", tone: "wide" },
  { key: ".", aria: "Point" },
  { key: "=", tone: "op", aria: "Equals" },
];

/** The calculator keys, at the bottom of the screen. */
export function AmountKeys({ pad }: { pad: AmountPadState }) {
  return (
    <div className="grid grid-cols-4 gap-2 bg-neutral-100 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]" dir="ltr">
      {KEYS.map((k) => (
        <button
          key={k.key}
          type="button"
          aria-label={k.aria ?? k.key}
          onClick={() => pad.press(k.key)}
          className={cn(
            "flex h-12 select-none items-center justify-center rounded-xl text-[1.25rem] font-medium shadow-sm active:scale-95 motion-reduce:active:scale-100",
            k.tone === "op" ? "bg-neutral-200 text-neutral-800" : "bg-white text-neutral-900",
            k.tone === "wide" && "col-span-2",
          )}
        >
          {k.key === "⌫" ? <Delete className="h-5 w-5" aria-hidden="true" /> : k.key}
        </button>
      ))}
    </div>
  );
}
