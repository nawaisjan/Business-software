const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

/** 0–99 in words ("" for 0). */
function belowHundred(n: number): string {
  return n < 20 ? ONES[n]! : [TENS[Math.floor(n / 10)]!, ONES[n % 10]!].filter(Boolean).join(" ");
}

/** 0–999 in words ("" for 0). */
function belowThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  return [hundreds ? `${ONES[hundreds]} Hundred` : "", belowHundred(n % 100)].filter(Boolean).join(" ");
}

/** A whole number in words with crore and lakh, as bills in Pakistan write it ("Twelve Lakh Fifty Thousand"). */
export function numberInWords(n: number): string {
  if (n === 0) return "Zero";
  const crore = Math.floor(n / 10_000_000);
  const rest = n % 10_000_000;
  const parts = [
    // Above 99 crore the crores are themselves written out ("One Hundred Twenty Crore").
    crore ? `${numberInWords(crore)} Crore` : "",
    belowHundred(Math.floor(rest / 100_000)) && `${belowHundred(Math.floor(rest / 100_000))} Lakh`,
    belowHundred(Math.floor((rest % 100_000) / 1000)) && `${belowHundred(Math.floor((rest % 100_000) / 1000))} Thousand`,
    belowThousand(rest % 1000),
  ];
  return parts.filter(Boolean).join(" ");
}

/** A bill total in words: "Rupees Two Thousand Three Hundred Ninety and Fifty Paisa Only". Paisa in, a credit shows its size. */
export function amountInWords(paisa: number): string {
  const abs = Math.abs(Math.round(paisa));
  const rupees = Math.floor(abs / 100);
  const rest = abs % 100;
  return `Rupees ${numberInWords(rupees)}${rest ? ` and ${belowHundred(rest)} Paisa` : ""} Only`;
}
