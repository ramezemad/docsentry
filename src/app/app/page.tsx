import { redirect } from "next/navigation";
import { Workspace } from "@/components/Workspace";
import { currentUser } from "@/lib/http";

export default async function AppPage() {
  const user = await currentUser();
  if (!user) redirect("/");
  return <Workspace login={user.login} kind={user.kind} />;
}
