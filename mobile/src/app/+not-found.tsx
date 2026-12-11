import { Redirect } from "expo-router";

/** A link to a page that doesn't exist lands on Home. */
export default function NotFound() {
  return <Redirect href="/" />;
}
