import type { Session } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { queryClient } from "./query";
import { supabase } from "./supabase";

type SessionValue = { session: Session | null; ready: boolean };
const SessionContext = createContext<SessionValue>({ session: null, ready: false });

/** Who's signed in, kept on the phone and refreshed as the app opens. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<SessionValue>({ session: null, ready: false });
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setValue({ session: data.session, ready: true }));
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      // Signing out forgets everything the last person loaded.
      if (event === "SIGNED_OUT") queryClient.clear();
      setValue({ session, ready: true });
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  return useContext(SessionContext);
}

export function useUserId() {
  return useContext(SessionContext).session?.user.id ?? null;
}

export type MyProfile = {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  is_verified: boolean | null;
  created_at?: string | null;
};

/** Your own name and photo (the tab bar, the composer, your story bubble). */
export function useMyProfile() {
  const id = useUserId();
  return useQuery({
    queryKey: ["profile", id],
    enabled: !!id,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<MyProfile | null> => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, full_name, avatar_url, is_verified, created_at")
        .eq("id", id!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}
