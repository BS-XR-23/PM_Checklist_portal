/**
 * The soft decorative background behind a dashboard page: blurred glows in
 * the semantic colors (brand blue, sky, warn amber, good green), a faint dot
 * grid fading out downwards, and thin wave lines across the top. Purely
 * decorative: hidden from screen readers, ignores the pointer, and sits
 * behind the page's content (give the content `relative`). The glows drift
 * slowly unless the viewer asked for reduced motion (globals.css).
 *
 * Use inside a `relative overflow-hidden` wrapper. Put content on frosted
 * cards (bg-white/85 backdrop-blur) so text keeps its contrast.
 */
export function DecorBackground() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="decor-glow absolute -right-44 -top-64 h-[820px] w-[820px] rounded-full bg-[radial-gradient(circle_at_35%_35%,rgba(37,99,235,0.42),rgba(99,102,241,0.18)_40%,rgba(37,99,235,0)_68%)]" />
      <div className="decor-glow absolute left-[28%] top-10 h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.30),rgba(56,189,248,0)_65%)] [animation-duration:18s]" />
      <div className="decor-glow absolute right-[14%] top-[520px] h-[460px] w-[460px] rounded-full bg-[radial-gradient(circle,rgba(245,158,11,0.22),rgba(245,158,11,0)_65%)] [animation-duration:20s]" />
      <div className="decor-glow absolute -bottom-72 left-[6%] h-[780px] w-[780px] rounded-full bg-[radial-gradient(circle,rgba(16,185,129,0.26),rgba(16,185,129,0)_65%)] [animation-duration:16s]" />
      <div className="decor-dots absolute inset-0" />
      <svg viewBox="0 0 1440 320" preserveAspectRatio="none" className="absolute left-0 top-0 h-80 w-full">
        <path d="M0 210 C 240 120 420 300 720 190 C 1000 90 1180 250 1440 140" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="2" />
        <path d="M0 240 C 260 150 460 320 760 220 C 1040 120 1200 280 1440 175" fill="none" stroke="rgba(37,99,235,0.18)" strokeWidth="1.5" />
        <path d="M0 270 C 280 190 500 330 800 250 C 1080 160 1230 300 1440 215" fill="none" stroke="rgba(16,185,129,0.18)" strokeWidth="1.5" />
      </svg>
      <svg viewBox="0 0 300 300" className="absolute -top-16 right-16 hidden h-72 w-72 md:block">
        <circle cx="150" cy="150" r="60" fill="none" stroke="rgba(255,255,255,0.7)" strokeWidth="1.5" />
        <circle cx="150" cy="150" r="95" fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" />
        <circle cx="150" cy="150" r="130" fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5" />
      </svg>
    </div>
  );
}
