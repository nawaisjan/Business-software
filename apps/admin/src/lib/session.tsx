import * as React from "react";
import { mayCall, type AdminCall, type AdminUser } from "@business-suite/api/admin";

const AdminContext = React.createContext<AdminUser | null>(null);
export const AdminProvider = AdminContext.Provider;

/** Who is signed in; only used on pages behind the sign-in. */
export function useAdmin(): AdminUser {
  const admin = React.useContext(AdminContext);
  if (!admin) throw new Error("useAdmin is for signed-in pages");
  return admin;
}

/** Whether this person may make a call: the server's own rule, so the panel never offers a refused action. */
export const useMay = (name: AdminCall) => mayCall(useAdmin().role, name);
