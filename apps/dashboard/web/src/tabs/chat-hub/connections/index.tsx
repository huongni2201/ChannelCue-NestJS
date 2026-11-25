import { ChatHubProvider } from "../context";
import { useApp } from "../context";
import { Button } from "@/components/ui/button";
import { FacebookCard } from "./facebook-card";
import { Muted } from "./shared";
import { TelegramCard } from "./telegram-card";
import { WebsiteCard } from "./website-card";
import { WooCommerceCard } from "./woocommerce-card";
import { ZaloOaCard } from "./zalo-oa-card";
import { ZaloPersonalCard } from "./zalo-personal-card";

export function ConnectionsPage() {
  const { draft, saveConfig } = useApp();
  if (!draft) return null;
  return (
    <section className="max-w-[980px] px-[26px] pb-[60px] pt-[22px] max-md:p-4">
      <h1 className="mb-1 text-[21px] font-bold tracking-tight">Kết nối kênh</h1>
      <Muted>Nối kênh nào dùng kênh đó. Tin của mọi kênh về chung Hộp thư.</Muted>
      <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-3.5">
        <ZaloPersonalCard />
        <WooCommerceCard />
        <FacebookCard />
        <TelegramCard />
        <WebsiteCard />
        <ZaloOaCard />
      </div>
      <div className="sticky bottom-0 mt-4 flex items-center justify-between gap-3 rounded-xl border bg-card px-3.5 py-2.5 shadow-[0_-2px_10px_rgba(20,30,25,.06)]">
        <span className="text-[13px] text-muted-foreground">Token và phiên đăng nhập chỉ lưu trên máy này.</span>
        <Button variant="default" onClick={saveConfig}>Lưu kết nối</Button>
      </div>
    </section>
  );
}

export const ChatHubConnectionsTab = () => <ChatHubProvider><ConnectionsPage /></ChatHubProvider>;
