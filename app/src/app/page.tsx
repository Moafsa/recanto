import Nav from "@/components/Nav";
import Hero from "@/components/Hero";
import SmoothScroll from "@/components/SmoothScroll";
import { Gallery, HorizontalReel, LagoaBand } from "@/components/Gallery";
import ChatWidget from "@/components/ChatWidget";
import { getPrices } from "@/lib/tickets";
import { aiEnabled } from "@/lib/config";
import { Marquee, Manifesto, Attractions, Stats, Membership, Hours, Location, FAQ, LeadForm, Footer } from "@/components/Sections";

// os preços dos ingressos são editáveis no painel: a página é montada a cada acesso
export const dynamic = "force-dynamic";

export default async function Home() {
  const ai = await aiEnabled();
  const prices = await getPrices();
  return (
    <main>
      <SmoothScroll />
      <Nav />
      <Hero />
      <Marquee />
      <Manifesto />
      <Attractions />
      <HorizontalReel />
      <Stats />
      <Membership prices={prices} />
      <Gallery />
      <Hours />
      <LagoaBand />
      <Location />
      <FAQ prices={prices} />
      <LeadForm />
      <Footer />
      {ai && <ChatWidget />}
    </main>
  );
}
