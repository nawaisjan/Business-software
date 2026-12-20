import {
  MutationCache,
  QueryCache,
  QueryClient,
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useToast } from "@business-suite/ui";
import { validationMessages } from "@business-suite/core/client";
import {
  ADMIN_API_PREFIX,
  ADMIN_HEADER,
  ADMIN_SIGNED_OUT,
  type AdminCall,
  type AdminCalls,
  type AdminSession,
} from "@business-suite/api/admin";

/** A refusal or failure from the server; `message` is ready to show. */
class PanelError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "PanelError";
  }
}

const readable = (text: string) => {
  const refused = validationMessages(text);
  return refused ? refused.join(" ") || "Something in the form isn't right. Check it and try again." : text;
};

/** One call to the server. The sign-in travels in a cookie this page can't read. */
export async function call<C extends AdminCall>(name: C, input: AdminCalls[C]["input"]): Promise<AdminCalls[C]["output"]> {
  let response: Response;
  try {
    response = await fetch(ADMIN_API_PREFIX + name, {
      method: "POST",
      headers: { "content-type": "application/json", [ADMIN_HEADER]: "1" },
      body: JSON.stringify(input),
    });
  } catch {
    throw new PanelError("Can't reach the server. Check your internet and try again.");
  }
  const data = (await response.json().catch(() => ({}))) as { result?: unknown; error?: string; code?: string };
  if (!response.ok) throw new PanelError(readable(data.error ?? "The server didn't answer. Try again."), data.code);
  return data.result as AdminCalls[C]["output"];
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.");

const SESSION_KEY = ["session", {}] as const;

/** Signed in or out: nothing read before stays, so the next person never sees it. */
export function setSession(client: QueryClient, session: AdminSession) {
  client.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== SESSION_KEY[0] });
  client.setQueryData(SESSION_KEY, session);
}

export function createQueryClient(): QueryClient {
  const onError = (error: unknown) => {
    if (error instanceof PanelError && error.code === ADMIN_SIGNED_OUT) setSession(client, { state: "signedOut" });
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: { retry: (count, error) => count < 1 && !(error instanceof PanelError && error.code), staleTime: 10_000 },
    },
  });
  return client;
}

/** What a page shows. `keep`: the old rows stay while the next page or search loads. */
export function useCall<C extends AdminCall>(
  name: C,
  input: AdminCalls[C]["input"],
  { keep, enabled }: { keep?: boolean; enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: [name, input],
    queryFn: () => call(name, input),
    enabled,
    placeholderData: keep ? keepPreviousData : undefined,
  });
}

/** Something the admin changes: every page shows the new state afterwards, with `done` as a short message. */
export function useChange<C extends AdminCall>(
  name: C,
  { done, onSuccess }: { done?: string; onSuccess?: (output: AdminCalls[C]["output"]) => void } = {},
) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (input: AdminCalls[C]["input"]) => call(name, input),
    onSuccess: (output) => {
      void client.invalidateQueries();
      if (done) toast.success(done);
      onSuccess?.(output);
    },
  });
}
