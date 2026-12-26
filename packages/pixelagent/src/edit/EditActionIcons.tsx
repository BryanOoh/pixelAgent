interface IconProps {
  className?: string;
}

export function IconUndo(props: IconProps) {
  return <StrokeIcon {...props} d="M6 9.33 2.67 6 6 2.67M2.67 6h7a3.67 3.67 0 0 1 0 7.33H7.33" />;
}

export function IconMotion(props: IconProps) {
  return <StrokeIcon {...props} d="M2 13c5 0 4-10 12-10M2 13h2.5M11.5 3H14" />;
}

export function IconReset(props: IconProps) {
  return (
    <StrokeIcon
      {...props}
      d="M2 8a6 6 0 1 0 6-6 6.5 6.5 0 0 0-4.49 1.83L2 5.33M2 2v3.33h3.33"
    />
  );
}

function StrokeIcon({ className, d, dash }: IconProps & { d: string; dash?: string }) {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={dash}
        d={d}
      />
    </svg>
  );
}

export function IconTargeting(props: IconProps) {
  return (
    <StrokeIcon
      {...props}
      d="M12.5 8a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0zM8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3"
    />
  );
}

export function IconContent(props: IconProps) {
  return <StrokeIcon {...props} d="M10.5 2.75l2.75 2.75L6 12.75l-3.25.5.5-3.25z" />;
}

export function IconTypography(props: IconProps) {
  return <StrokeIcon {...props} d="M3.5 4.5V3h9v1.5M8 3v10M6.25 13h3.5" />;
}

export function IconLayout(props: IconProps) {
  return <StrokeIcon {...props} d="M2.75 2.75h10.5v10.5H2.75zM2.75 6.5h10.5M6.5 6.5v6.75" />;
}

export function IconFill(props: IconProps) {
  return (
    <StrokeIcon
      {...props}
      d="M8 2.25c2.2 2.6 3.75 4.6 3.75 6.75a3.75 3.75 0 0 1-7.5 0c0-2.15 1.55-4.15 3.75-6.75z"
    />
  );
}

export function IconBorder(props: IconProps) {
  return <StrokeIcon {...props} d="M2.75 2.75h10.5v10.5H2.75z" dash="2.6 2.1" />;
}

export function IconApply(props: IconProps) {
  return <StrokeIcon {...props} d="M3.5 8.5l3 3 6-7" />;
}

export function IconPointer(props: IconProps) {
  return <StrokeIcon {...props} d="M3.25 2.75l9.5 4.1-4.1 1.3-1.3 4.1z" />;
}

export function IconFile(props: IconProps) {
  return <StrokeIcon {...props} d="M4 2.25h5l3 3v8.5H4zM9 2.25v3h3" />;
}
