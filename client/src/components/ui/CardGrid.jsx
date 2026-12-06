export function CardGrid({ children, className = '', style = {} }) {
  return (
    <div className={`sc-card-grid ${className}`.trim()} style={style}>
      {children}
    </div>
  );
}
