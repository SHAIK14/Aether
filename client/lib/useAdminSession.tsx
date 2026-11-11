"use client";

import { useAuth } from "@clerk/nextjs";
import { createContext, useContext, useEffect, useState } from "react";
import { api } from "@/lib/api";

type AdminSession = {
  getToken: ReturnType<typeof useAuth>["getToken"];
  isAdmin: boolean;
  isCheckingAdmin: boolean;
};

const AdminSessionContext = createContext<AdminSession | null>(null);

export function AdminSessionProvider({ children }: { children: React.ReactNode }) {
  const { isSignedIn, getToken } = useAuth();
  const [isAdmin, setIsAdmin] = useState(false);
  const [isCheckingAdmin, setIsCheckingAdmin] = useState(true);

  useEffect(() => {
    if (!isSignedIn) {
      setIsAdmin(false);
      setIsCheckingAdmin(false);
      return;
    }

    let active = true;
    setIsCheckingAdmin(true);
    void getToken()
      .then((token) => api.me(token))
      .then((me) => {
        if (active) setIsAdmin(me.is_admin);
      })
      .catch(() => {
        if (active) setIsAdmin(false);
      })
      .finally(() => {
        if (active) setIsCheckingAdmin(false);
      });

    return () => {
      active = false;
    };
  }, [getToken, isSignedIn]);

  return (
    <AdminSessionContext.Provider value={{ getToken, isAdmin, isCheckingAdmin }}>
      {children}
    </AdminSessionContext.Provider>
  );
}

export function useAdminSession(): AdminSession {
  const session = useContext(AdminSessionContext);
  if (!session) throw new Error("useAdminSession must be used inside AdminSessionProvider");
  return session;
}
