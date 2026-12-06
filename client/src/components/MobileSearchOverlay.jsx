import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { HiOutlineMagnifyingGlass, HiOutlineXMark, HiOutlineArrowRight } from 'react-icons/hi2';
import { generalServicesData } from '../data/generalServicesData';
import { servicesRegistry } from '../data/servicesRegistry';

export default function MobileSearchOverlay({ isOpen, onClose }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const inputRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!isOpen) return undefined;
    const timer = setTimeout(() => inputRef.current?.focus(), 60);
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  const catalogEntries = useMemo(() => {
    const svcItems = (servicesRegistry || []).map((s) => ({
      id: `svc-${s.id}`,
      title: t(s.nameKey, s.id.replace(/-/g, ' ')),
      subtitle: `${s.category.replace(/-/g, ' ')} · ₹${s.basePrice}`,
      path: `/customer/services/${s.category}/${s.id}`,
    }));
    const catItems = (generalServicesData || []).flatMap((cat) => [
      {
        id: `cat-${cat.id}`,
        title: cat.label,
        subtitle: 'Service Category',
        path: cat.path,
      },
      ...(cat.services || []).map((svc, idx) => ({
        id: `gsvc-${cat.id}-${idx}`,
        title: svc,
        subtitle: `in ${cat.label}`,
        path: cat.path,
      })),
    ]);
    return [...svcItems, ...catItems];
  }, [t]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return catalogEntries.slice(0, 8);
    }
    return catalogEntries
      .filter((item) => item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q))
      .slice(0, 12);
  }, [query, catalogEntries]);

  if (!isOpen) return null;

  const handleSelect = (path) => {
    setQuery('');
    onClose();
    navigate(path);
  };

  return (
    <div
      className="sc-search-overlay-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Search services"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sc-search-overlay-panel">
        <div className="sc-search-overlay-bar">
          <HiOutlineMagnifyingGlass style={{ fontSize: '1.25rem', color: 'var(--blue)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="search"
            className="sc-search-overlay-input"
            placeholder="Search services (e.g., AC Repair, Plumber, Cleaning)..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search services"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                border: 'none',
                background: 'rgba(22, 70, 214, 0.08)',
                color: 'var(--ink2)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <HiOutlineXMark size={18} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              border: '1px solid rgba(22, 70, 214, 0.14)',
              background: '#ffffff',
              color: 'var(--ink)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <HiOutlineXMark size={20} />
          </button>
        </div>

        <div className="sc-search-overlay-results">
          {results.length > 0 ? (
            results.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.path)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  width: '100%',
                  minHeight: '46px',
                  padding: '10px 12px',
                  borderRadius: '12px',
                  border: 'none',
                  background: 'transparent',
                  textAlign: 'left',
                  cursor: 'pointer',
                  color: 'var(--ink)',
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.title}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--ink2)', textTransform: 'capitalize' }}>
                    {item.subtitle}
                  </div>
                </div>
                <HiOutlineArrowRight size={16} style={{ color: 'var(--blue)', flexShrink: 0 }} />
              </button>
            ))
          ) : (
            <div style={{ padding: '24px 12px', textAlign: 'center', color: 'var(--ink2)', fontSize: '0.88rem' }}>
              No services found for &ldquo;{query}&rdquo;.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
