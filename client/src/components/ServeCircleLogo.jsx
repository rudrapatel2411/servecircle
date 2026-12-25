import React from 'react';

export function ServeCircleMark({ size = 36 }) {
  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        background: '#ffffff',
        border: '1.5px solid rgba(22, 70, 214, 0.22)',
        boxShadow: '0 6px 16px -6px rgba(22, 70, 214, 0.25)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        flexShrink: 0,
        userSelect: 'none',
      }}
      aria-hidden="true"
    >
      <img
        src="/servecircle-logo.jpg"
        alt="ServeCircle"
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          display: 'block',
        }}
      />
    </span>
  );
}

export default function ServeCircleLogo({ size = 36, showText = true, light = false }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
      <ServeCircleMark size={size} />
      {showText && (
        <span
          style={{
            fontFamily: 'Outfit, Inter, sans-serif',
            fontWeight: 800,
            fontSize: size >= 40 ? '1.3rem' : '1.15rem',
            letterSpacing: '-0.025em',
            color: light ? '#FFFFFF' : '#0B1E4F',
            lineHeight: 1,
          }}
        >
          Serve<span style={{ color: light ? '#93C5FD' : '#1646D6' }}>Circle</span>
        </span>
      )}
    </span>
  );
}
