export function Toast({
  visible,
  emoji,
  text,
}: {
  visible: boolean;
  emoji: string;
  text: string;
}) {
  return (
    <div
      className={`fixed top-20 right-4 z-50 pointer-events-none transition-all duration-300 ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
      }`}
      aria-live="polite"
    >
      <div className="bg-white/95 backdrop-blur-md border border-sky-200 shadow-soft rounded-2xl px-4 py-3 flex items-center gap-2.5 max-w-xs sm:max-w-sm">
        <span className="text-xl shrink-0">{emoji}</span>
        <span className="text-sm font-display font-medium text-ink">{text}</span>
      </div>
    </div>
  );
}
