import { redirect } from "next/navigation";

export default function AdminWebSearchRedirectPage() {
  redirect("/admin/settings?tab=web-search");
}
