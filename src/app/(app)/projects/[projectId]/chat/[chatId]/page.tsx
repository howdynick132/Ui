import { ChatRoomGate } from "@/components/ChatRoomGate";

export default async function ProjectChatPage({
  params,
}: {
  params: Promise<{ projectId: string; chatId: string }>;
}) {
  const { projectId, chatId } = await params;
  return (
    <ChatRoomGate
      chatId={chatId}
      projectBackHref={`/projects/${projectId}`}
      projectBackLabel="Project"
    />
  );
}
