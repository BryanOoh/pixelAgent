import type { ReactNode } from 'react';

interface EditSectionProps {
  title: string;
  active: boolean;
  children: ReactNode;
  /** Optional icon-only control rendered after the title. */
  headerAction?: ReactNode;
}

export function EditSection({ title, active, children, headerAction }: EditSectionProps) {
  if (!active) return null;

  return (
    <section className="pa-edit-section">
      <div className="pa-edit-section-header">
        <h4 className="pa-edit-section-title">{title}</h4>
        {headerAction}
      </div>
      <div className="pa-edit-section-body">{children}</div>
    </section>
  );
}
