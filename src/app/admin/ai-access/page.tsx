import { redirect } from "next/navigation";
import { ADMIN_AI_ACCESS_PATH } from "@/lib/admin-config";

export default function AiAccessRedirect() {
  redirect(ADMIN_AI_ACCESS_PATH);
}
