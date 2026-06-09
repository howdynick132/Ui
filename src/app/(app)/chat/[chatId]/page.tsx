import { ChatRoomGate } from "@/components/ChatRoomGate";

export default async function ChatPage({
  params,
}: {
  params: Promise<{ chatId: string }>;
}) {
  const { chatId } = await params;
  return <ChatRoomGate chatId={chatId} />;
}
