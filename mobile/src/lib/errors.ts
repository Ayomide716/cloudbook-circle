/** An error in words a person can act on (the same rules as the web app's friendlyError). */
export function friendlyError(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error && "message" in error
        ? String((error as { message: unknown }).message)
        : String(error ?? "");
  const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code ?? "") : "";
  if (/failed to fetch|networkerror|load failed|network request failed|fetch failed|timed? ?out|aborted/i.test(message)) {
    return "Couldn't connect. Check your connection and try again.";
  }
  if (/invalid login credentials/i.test(message)) return "That email and password don't match.";
  if (/user is banned|banned/i.test(message)) return "This account has been suspended by Ember's admins.";
  if (/email not confirmed/i.test(message)) return "Open the link we emailed you first, then log in.";
  if (/user already registered/i.test(message)) return "There's already an account with that email. Try logging in.";
  if (code === "PGRST116" || /JSON object requested/i.test(message)) return "We couldn't find that. It may have been deleted.";
  if (code === "23505" || /duplicate key/i.test(message)) return "That's already done.";
  if (code === "42501" || /row-level security|permission denied/i.test(message)) return "You can't do that here.";
  if (/jwt|refresh token/i.test(message)) return "Your session ended. Please sign in again.";
  if (
    /^PGRST/.test(code) ||
    /^[0-9A-Z]{5}$/.test(code) ||
    /violates|syntax error|does not exist|invalid input syntax|schema cache/i.test(message)
  ) {
    return "Something went wrong on our side. Please try again.";
  }
  return message || "Something went wrong. Please try again.";
}
