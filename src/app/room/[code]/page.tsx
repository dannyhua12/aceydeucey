import type { Metadata } from "next";
import { GameRoom } from "@/components/GameRoom";

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const { code } = await params;
  return {
    title: `Table ${code.toUpperCase()} · Acey Deucey`,
    description: "You've been invited to an In-Between (Acey Deucey) table. Grab a seat!",
  };
}

export default async function RoomPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <GameRoom code={code.toUpperCase()} />;
}
