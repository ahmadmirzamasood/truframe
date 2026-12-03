import type { Metadata } from "next";
import Badge from "@/components/Badge";

export const metadata: Metadata = {
  title: "Home",
};

export default function HomePage() {
  return (
    <main className="body flex flex-col w-full h-fit">
      <h2 className="fade-in text-2xl zc-anim zc-view-once [--zc-opacity:0]">
        Fade in
      </h2>
      <h2
        className="slide-up text-2xl zc-anim zc-load [--zc-opacity:0] [--zc-y:24px]"
      >
        Slide up
      </h2>
      <h2
        className="slide-in-left text-2xl zc-anim zc-view-once [--zc-opacity:0] [--zc-x:-40px]"
      >
        Slide in left
      </h2>
      <h2
        className="slide-in-right text-2xl zc-anim zc-load [--zc-opacity:0] [--zc-x:40px]"
      >
        Slide in right
      </h2>
      <h2
        className="scale-in text-2xl zc-anim zc-view-once [--zc-opacity:0] [--zc-scale:0.9]"
      >
        Scale in
      </h2>
      <h2
        className="blur-in text-2xl zc-anim zc-load zc-blur [--zc-opacity:0] [--zc-blur:8px]"
      >
        Blur in
      </h2>
      <div className="spacer flex-none h-350" />
      <p
        className="every-time zc-anim zc-view [--zc-opacity:0] [--zc-y:40px] [--zc-ease:ease-in-out]"
      >
        Every time
      </p>
      <p
        className="loop zc-anim zc-loop [--zc-scale:1.05] [--zc-duration:1500ms] [--zc-ease:ease-in-out]"
      >
        Loop
      </p>
      <p
        className="custom zc-anim zc-load zc-blur [--zc-opacity:0.2] [--zc-x:-12px] [--zc-y:8px] [--zc-scale:0.95] [--zc-rotate:-4deg] [--zc-blur:2px] [--zc-duration:450ms] [--zc-delay:250ms] [--zc-ease:cubic-bezier(0.34,1.56,0.64,1)]"
      >
        Custom
      </p>
      <p
        className="off-on-mobile zc-anim zc-load [--zc-opacity:0] [--zc-ease:linear] mobile:[animation:none]"
      >
        Off on mobile
      </p>
      <p
        className="off-on-tablet zc-anim zc-load [--zc-opacity:0] [--zc-ease:ease] tablet:[animation:none] mobile:[animation:revert-layer]"
      >
        Off on tablet
      </p>
      <div className="cards grid grid-cols-3 gap-4">
        <div
          className="one p-4 zc-anim zc-view-once [--zc-opacity:0] [--zc-y:24px] [--zc-delay:50ms]"
        />
        <div
          className="two p-4 zc-anim zc-view-once [--zc-opacity:0] [--zc-y:24px] [--zc-delay:150ms]"
        />
        <div
          className="three p-4 zc-anim zc-view-once [--zc-opacity:0] [--zc-y:24px] [--zc-delay:250ms]"
        />
      </div>
      <Badge
        className="badge-2 zc-anim zc-view-once [--zc-opacity:0] [--zc-scale:0.9]"
      />
    </main>
  );
}
