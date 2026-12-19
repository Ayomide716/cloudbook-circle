import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { EmailOtpType } from "@supabase/supabase-js";
import { Loader2 } from "@/components/icons";
import { supabase } from "@/integrations/supabase/client";
import { useSEO } from "@/hooks/useSEO";
import { Button } from "@/components/ui/button";
import AuthShell, { AuthBrand } from "@/components/auth/AuthShell";

const OTP_TYPES = ["email", "signup", "invite", "magiclink", "recovery", "email_change"];

/**
 * Where the "confirm your email" link lands when the Ember app isn't installed (on a phone with
 * the app, the same link opens the app instead). It confirms the address and signs you in.
 */
const AuthConfirm = () => {
  const navigate = useNavigate();
  useSEO({ title: "Confirm your email", description: "Confirm your email for Ember." });
  const [failed, setFailed] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      const q = new URLSearchParams(window.location.search);
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      try {
        const err = q.get("error_description") ?? hash.get("error_description");
        if (err) throw new Error(err);
        const tokenHash = q.get("token_hash");
        if (tokenHash) {
          const raw = q.get("type") ?? "email";
          const type = (OTP_TYPES.includes(raw) ? (raw === "signup" ? "email" : raw) : "email") as EmailOtpType;
          const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
          if (error) throw error;
          if (type === "recovery") return navigate("/reset-password", { replace: true });
        } else {
          // Older links carry the session after the #, which the client picks up by itself.
          await new Promise((r) => setTimeout(r, 400));
          const { data } = await supabase.auth.getSession();
          if (!data.session) throw new Error("This link is missing its code.");
        }
        if (alive) navigate("/", { replace: true });
      } catch (e) {
        const msg = e instanceof Error ? e.message : "";
        if (alive)
          setFailed(
            /expired|invalid/i.test(msg)
              ? "This link has expired or was already used. Sign in, and Ember can send a new one if your email still needs confirming."
              : msg || "Ember couldn't confirm this link."
          );
      }
    })();
    return () => {
      alive = false;
    };
  }, [navigate]);

  return (
    <AuthShell showPanel={false}>
      <AuthBrand />
      {failed ? (
        <div className="space-y-4 text-center">
          <h1 className="font-serif text-2xl">Couldn't confirm</h1>
          <p className="text-muted-foreground">{failed}</p>
          <Button asChild className="w-full rounded-full">
            <Link to="/auth">Go to sign in</Link>
          </Button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 py-8 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin" />
          <p>Confirming your email…</p>
        </div>
      )}
    </AuthShell>
  );
};

export default AuthConfirm;
