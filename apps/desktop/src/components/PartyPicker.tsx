import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@business-suite/ui";

export interface PickedParty {
  id: string;
  name: string;
  phone?: string | null;
  address?: string | null;
}

/** Shared by New Sale and Purchases — the "none selected" option's label is the only thing that differs. */
export function PartyPicker({
  label,
  noneLabel,
  value,
  onChange,
}: {
  label: string;
  noneLabel: string;
  value: PickedParty | null;
  onChange: (party: PickedParty | null) => void;
}) {
  const [search, setSearch] = React.useState("");
  const [open, setOpen] = React.useState(false);

  const { data: results = [] } = useQuery({
    queryKey: ["parties", "picker", search],
    queryFn: () => window.api.listParties(search || undefined),
    enabled: open,
  });

  return (
    <div className="relative max-w-sm">
      <Input
        label={label}
        placeholder={noneLabel}
        value={open ? search : (value?.name ?? "")}
        onFocus={() => {
          setOpen(true);
          setSearch("");
        }}
        onChange={(e) => setSearch(e.target.value)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded border border-neutral-200 bg-white shadow-lg">
          <li>
            <button
              type="button"
              className="w-full px-3 py-2 text-start text-body text-neutral-700 hover:bg-accent-50"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
            >
              {noneLabel}
            </button>
          </li>
          {results.map((party) => (
            <li key={party.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-start text-body hover:bg-accent-50"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange({ id: party.id, name: party.name, phone: party.phone, address: party.address });
                  setOpen(false);
                }}
              >
                {party.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
