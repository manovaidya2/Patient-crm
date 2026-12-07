import { X } from 'lucide-react';

// `slide`: the panel comes in from the right edge (see .drawer-slide in index.css).
const Drawer = ({ open, onClose, title, children, widthClass = 'max-w-sm', slide = false }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-charcoal/35 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div role="dialog" aria-modal="true" aria-label={title} className={`app-dialog relative min-w-0 w-full ${widthClass} ${slide ? 'drawer-slide' : ''} bg-offwhite-100 border-l border-cardline shadow-card h-full overflow-y-auto p-3.5 sm:p-6`}>
        <div className="flex items-start justify-between gap-3 mb-4 sm:mb-5">
          <h2 className="min-w-0 break-words font-display text-base sm:text-lg font-bold text-charcoal">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="shrink-0 text-charcoal/55 hover:text-charcoal hover:bg-sage-muted/20 rounded-md p-1 transition"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

export default Drawer;
