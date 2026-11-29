import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { useAppLocale } from "@/i18n/AppLocaleProvider";
import { authService } from "@/services/authService";
import { Button } from "@/components/ui/button";

type Status = "loading" | "ok" | "error" | "missing";

export default function VerifyEmail() {
  const { t } = useAppLocale();
  const [status, setStatus] = useState<Status>("loading");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token");
    if (!token) {
      setStatus("missing");
      return;
    }
    let cancelled = false;
    void (async () => {
      const { error } = await authService.verifyEmail(token);
      if (cancelled) return;
      if (error) {
        setMessage(error);
        setStatus("error");
      } else {
        setStatus("ok");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="max-w-md text-center space-y-4">
        {status === "loading" ? (
          <>
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-muted-foreground" />
            <p className="text-muted-foreground">{t("pages.account.verifyingEmail")}</p>
          </>
        ) : status === "ok" ? (
          <>
            <CheckCircle2 className="mx-auto h-10 w-10 text-primary" />
            <h1 className="text-xl font-bold text-foreground">{t("pages.account.emailVerifiedTitle")}</h1>
            <p className="text-muted-foreground">{t("pages.account.emailVerifiedBody")}</p>
          </>
        ) : (
          <>
            <XCircle className="mx-auto h-10 w-10 text-destructive" />
            <h1 className="text-xl font-bold text-foreground">{t("pages.account.verifyEmailFailedTitle")}</h1>
            <p className="text-muted-foreground">{message || t("pages.account.verifyEmailFailedBody")}</p>
          </>
        )}
        <Button asChild>
          <Link to="/">{t("pages.account.goToApp")}</Link>
        </Button>
      </div>
    </div>
  );
}
