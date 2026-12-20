import * as React from "react";
import { MoreHorizontal, Plus, UsersRound } from "lucide-react";
import {
  Button,
  ConfirmDialog,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Input,
  Select,
  useToast,
  type DataTableColumn,
} from "@business-suite/ui";
import type { AdminRole, SendLink, TeamMember } from "@business-suite/api/admin";
import { FormModal } from "../components/FormModal";
import { Page, QueryView } from "../components/Page";
import { SendLinkModal } from "../components/SendLink";
import { Badge } from "../components/ShopStatus";
import { errorText, useCall, useChange } from "../lib/api";
import { ROLE_LABEL, timeAgo } from "../lib/format";

/** Who in our team may open this panel. */
export function TeamPage() {
  const team = useCall("teamList", {});
  const toast = useToast();
  const [inviting, setInviting] = React.useState(false);
  const [sending, setSending] = React.useState<{ link: SendLink; name: string } | null>(null);
  const [removing, setRemoving] = React.useState<TeamMember | null>(null);
  const setRole = useChange("teamSetRole", { done: "Role changed" });
  const newLink = useChange("teamNewLink");
  const failed = (error: unknown) => toast.error("Couldn't do that", { description: errorText(error) });

  const columns: DataTableColumn<TeamMember>[] = [
    {
      key: "name",
      header: "Name",
      render: (m) => (
        <>
          <span className="flex items-center gap-2 font-medium">
            {m.name}
            {m.isYou && <Badge>You</Badge>}
            {m.invited && <Badge className="bg-info-50 text-info-700">Invited</Badge>}
          </span>
          <span className="block text-caption font-normal text-neutral-500">{m.email}</span>
        </>
      ),
    },
    { key: "role", header: "Role", render: (m) => ROLE_LABEL[m.role] },
    { key: "seen", header: "Last seen", render: (m) => timeAgo(m.lastSeenAt) },
    {
      key: "actions",
      header: "",
      align: "end",
      render: (m) =>
        m.isYou ? null : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" aria-label={`More for ${m.name}`}>
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem
                onSelect={() =>
                  setRole.mutate({ adminId: m.id, role: m.role === "admin" ? "support" : "admin" }, { onError: failed })
                }
              >
                {m.role === "admin" ? "Change to Support" : "Change to Admin"}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  newLink.mutate({ adminId: m.id }, { onSuccess: (link) => setSending({ link, name: m.name }), onError: failed })
                }
              >
                New sign-in link
              </DropdownMenuItem>
              <DropdownMenuItem className="text-danger-600" onSelect={() => setRemoving(m)}>
                Remove from team
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
    },
  ];

  return (
    <Page
      title="Team"
      actions={
        <Button size="sm" onClick={() => setInviting(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add person
        </Button>
      }
    >
      <p className="text-body text-neutral-500">
        Admin can do everything. Support can see shops, write notes and send password links, but can't touch payments, stop a shop
        or change settings.
      </p>
      <QueryView query={team}>
        {(rows) => (
          <DataTable
            columns={columns}
            rows={rows}
            getRowId={(m) => m.id}
            emptyState={<EmptyState icon={UsersRound} title="Nobody yet" description="Add the people who help shops." />}
          />
        )}
      </QueryView>
      {inviting && (
        <Invite
          onClose={() => setInviting(false)}
          onDone={(link, name) => {
            setInviting(false);
            setSending({ link, name });
          }}
        />
      )}
      {sending && (
        <SendLinkModal
          link={sending.link}
          title={`Send this link to ${sending.name}`}
          description="They open it, choose a password and set up their phone app. Send it only to them."
          message={(url) => `Open this link to join the Business Suite team: ${url}`}
          onClose={() => setSending(null)}
        />
      )}
      {removing && <Remove member={removing} onClose={() => setRemoving(null)} />}
    </Page>
  );
}

function Invite({ onClose, onDone }: { onClose: () => void; onDone: (link: SendLink, name: string) => void }) {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<AdminRole>("support");
  const invite = useChange("teamInvite", { onSuccess: (link) => onDone(link, name.trim()) });
  return (
    <FormModal
      title="Add person"
      description="You get a link to send them."
      saveLabel="Make link"
      isSaving={invite.isPending}
      error={invite.error}
      onSubmit={() => invite.mutate({ name, email, role })}
      onClose={onClose}
    >
      <Input label="Name" required data-autofocus value={name} onChange={(e) => setName(e.target.value)} />
      <Input label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <Select
        label="Role"
        value={role}
        onValueChange={(value) => setRole(value as AdminRole)}
        options={(["support", "admin"] as const).map((value) => ({ value, label: ROLE_LABEL[value] }))}
      />
    </FormModal>
  );
}

function Remove({ member, onClose }: { member: TeamMember; onClose: () => void }) {
  const remove = useChange("teamRemove", { done: `${member.name} removed`, onSuccess: onClose });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Remove ${member.name}?`}
      description="They are signed out now and can't open the panel any more. What they did stays in the activity list."
      confirmLabel="Remove"
      cancelLabel="Back"
      onConfirm={() => remove.mutate({ adminId: member.id })}
      isLoading={remove.isPending}
      error={remove.error && errorText(remove.error)}
    />
  );
}
