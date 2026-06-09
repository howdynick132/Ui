import { redirect } from "next/navigation";

export default function AdminConnectionsRedirectPage() {
  redirect("/admin/settings?tab=connections");
}
