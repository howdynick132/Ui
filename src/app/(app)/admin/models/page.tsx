import { redirect } from "next/navigation";

export default function AdminModelsRedirectPage() {
  redirect("/admin/settings?tab=models");
}
