import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const TONE_CLASSES = {
  default: 'text-slate-700 hover:bg-slate-100 hover:text-slate-900',
  primary: 'text-[#0f2942] hover:bg-slate-100',
  success: 'text-emerald-700 hover:bg-emerald-50',
  warning: 'text-amber-800 hover:bg-amber-50',
  danger: 'text-rose-700 hover:bg-rose-50',
};

export default function RowActionsMenu({ actions = [], label = 'Row actions' }) {
  const visibleActions = actions.filter((action) => action && !action.hidden);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, right: 0 });

  useEffect(() => {
    if (!open) return undefined;

    function handleClickOutside(event) {
      if (
        triggerRef.current?.contains(event.target) ||
        menuRef.current?.contains(event.target)
      ) {
        return;
      }
      setOpen(false);
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    function handleViewportChange() {
      setOpen(false);
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleViewportChange, true);
    window.addEventListener('resize', handleViewportChange);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleViewportChange, true);
      window.removeEventListener('resize', handleViewportChange);
    };
  }, [open]);

  if (visibleActions.length === 0) {
    return null;
  }

  function handleToggle() {
    if (open) {
      setOpen(false);
      return;
    }

    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;

    const estimatedHeight = visibleActions.length * 36 + 12;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < estimatedHeight + 12 && rect.top > estimatedHeight;
    const top = openUpward
      ? Math.max(8, rect.top - estimatedHeight - 4)
      : Math.min(window.innerHeight - estimatedHeight - 8, rect.bottom + 4);
    const right = Math.max(8, window.innerWidth - rect.right);

    setPosition({ top, right });
    setOpen(true);
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={handleToggle}
        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition cursor-pointer ${
          open
            ? 'border-[#0f2942] bg-slate-100 text-[#0f2942]'
            : 'border-transparent text-slate-500 hover:border-slate-200 hover:bg-slate-100 hover:text-slate-800'
        }`}
      >
        <svg
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        >
          <circle cx="12" cy="5" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="12" cy="19" r="2" />
        </svg>
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ top: `${position.top}px`, right: `${position.right}px` }}
            className="fixed z-50 min-w-40 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
          >
            {visibleActions.map((action, idx) => (
              <button
                key={`${action.label}-${idx}`}
                type="button"
                role="menuitem"
                disabled={action.disabled}
                onClick={() => {
                  setOpen(false);
                  action.onClick?.();
                }}
                className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-xs font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  TONE_CLASSES[action.tone || 'default'] || TONE_CLASSES.default
                }`}
              >
                {action.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
