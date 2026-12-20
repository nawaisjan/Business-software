import * as React from "react";
import { Button, Card, Textarea } from "@business-suite/ui";
import type { ShopNote } from "@business-suite/api/admin";
import { FormError } from "../../components/Page";
import { useChange } from "../../lib/api";
import { formatWhen } from "../../lib/format";

/** What our team wants to remember about a shop. The shop never sees it. */
export function ShopNotes({ shopId, notes }: { shopId: string; notes: ShopNote[] }) {
  const [text, setText] = React.useState("");
  const add = useChange("noteAdd", { done: "Note saved", onSuccess: () => setText("") });
  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <Card>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim() && !add.isPending) add.mutate({ shopId, text });
          }}
        >
          <Textarea
            aria-label="New note"
            rows={3}
            maxLength={1000}
            placeholder="e.g. Called the owner, will pay on Friday"
            hint="Only our team sees notes."
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <FormError error={add.error} />
          <Button type="submit" size="sm" className="self-end" isLoading={add.isPending} disabled={!text.trim()}>
            Save note
          </Button>
        </form>
      </Card>
      {notes.length > 0 && (
        <ul className="flex flex-col gap-3">
          {notes.map((note) => (
            <li key={note.id}>
              <Card className="py-4">
                <p className="whitespace-pre-wrap break-words text-body text-neutral-900">{note.text}</p>
                <p className="mt-1.5 text-caption text-neutral-500">
                  {note.adminName} · {formatWhen(note.createdAt)}
                </p>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
