import { Link } from 'react-router-dom';

interface CardLinkProps {
  /** Undefined = the user can't open the target, so the card stays plain. */
  to?: string;
  /** Read by screen readers — the link itself has no visible text. */
  label: string;
}

/**
 * Makes a whole card or row clickable by stretching a real link over it, so
 * keyboard focus, middle-click and "open in new tab" all work. The parent must
 * be positioned (`position: relative`).
 */
export default function CardLink({ to, label }: CardLinkProps) {
  if (!to) return null;
  return <Link to={to} className="card-link" aria-label={label} />;
}
