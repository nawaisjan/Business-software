import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useIsPhone } from "@business-suite/ui";

/**
 * A record opened over its list, kept in the address (?party=<id>, ?invoice=<id>), so links, the
 * command palette and a reload open it. On a phone it is a page of its own: opening it is a history
 * step and Back closes it (plans/research/mobile-web.md). Wider screens swap it in place.
 */
export function useOpenParam(name: string) {
  const isPhone = useIsPhone();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const openId = params.get(name);
  // Opened from the list as a step of its own: closing it steps back.
  const fromList = !!(location.state as { fromList?: boolean } | null)?.fromList;
  const withValue = (id: string | null) => (current: URLSearchParams) => {
    const next = new URLSearchParams(current);
    if (id) next.set(name, id);
    else next.delete(name);
    return next;
  };

  function open(id: string) {
    if (id === openId) return; // already open (e.g. saved from its edit form): no new step
    const push = isPhone && !openId;
    setParams(withValue(id), { replace: !push, state: push || fromList ? { fromList: true } : undefined });
  }

  function close() {
    if (fromList) navigate(-1);
    else setParams(withValue(null), { replace: true });
  }

  return { openId, open, close };
}
