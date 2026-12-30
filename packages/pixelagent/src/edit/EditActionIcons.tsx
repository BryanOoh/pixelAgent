interface IconProps {
  className?: string;
}

export function IconUndo(props: IconProps) {
  return <StrokeIcon {...props} d="M6 9.33 2.67 6 6 2.67M2.67 6h7a3.67 3.67 0 0 1 0 7.33H7.33" />;
}

export function IconTransform(props: IconProps) {
  return (
    <StrokeIcon
      {...props}
      d="M8 1.5 14 5v6l-6 3.5L2 11V5zM2 5l6 3.5L14 5M8 8.5V14.5"
      solid="M8 1.5 14 5 8 8.5 2 5z"
    />
  );
}

export function IconMotion(props: IconProps) {
  return <StrokeIcon {...props} d="M2 13c5 0 4-10 12-10M2 13h2.5M11.5 3H14" />;
}

/** `solid` is the part that fills in while the icon's rail section is open. */
function StrokeIcon({
  className,
  d,
  dash,
  solid,
}: IconProps & { d: string; dash?: string; solid?: string }) {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      {solid ? <path className="pa-icon-solid" fill="currentColor" d={solid} /> : null}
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
      solid="M12.5 8a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0z"
    />
  );
}

export function IconContent(props: IconProps) {
  return (
    <StrokeIcon
      {...props}
      d="M10.5 2.75l2.75 2.75L6 12.75l-3.25.5.5-3.25z"
      solid="M10.5 2.75l2.75 2.75L6 12.75l-3.25.5.5-3.25z"
    />
  );
}

export function IconTypography(props: IconProps) {
  return <StrokeIcon {...props} d="M3.5 4.5V3h9v1.5M8 3v10M6.25 13h3.5" />;
}

export function IconLayout(props: IconProps) {
  return (
    <StrokeIcon
      {...props}
      d="M2.75 2.75h10.5v10.5H2.75zM2.75 6.5h10.5M6.5 6.5v6.75"
      solid="M2.75 2.75h10.5v3.75H2.75zM2.75 6.5h3.75v6.75H2.75z"
    />
  );
}

export function IconFill(props: IconProps) {
  return (
    <StrokeIcon
      {...props}
      d="M8 2.25c2.2 2.6 3.75 4.6 3.75 6.75a3.75 3.75 0 0 1-7.5 0c0-2.15 1.55-4.15 3.75-6.75z"
      solid="M8 2.25c2.2 2.6 3.75 4.6 3.75 6.75a3.75 3.75 0 0 1-7.5 0c0-2.15 1.55-4.15 3.75-6.75z"
    />
  );
}

export function IconBorder(props: IconProps) {
  return (
    <StrokeIcon
      {...props}
      d="M2.75 2.75h10.5v10.5H2.75z"
      dash="2.6 2.1"
      solid="M5.25 5.25h5.5v5.5h-5.5z"
    />
  );
}

export function IconVariables(props: IconProps) {
  return <StrokeIcon {...props} d="M5 2.75c-1.6 1.4-2.25 3.2-2.25 5.25S3.4 11.85 5 13.25M11 2.75c1.6 1.4 2.25 3.2 2.25 5.25s-.65 3.85-2.25 5.25M6 6l4 4M10 6l-4 4" />;
}

export function IconSpill(props: IconProps) {
  return <StrokeIcon {...props} d="M9.5 3.75H2.75v8.5H9.5M5.5 8h8M11.5 6l2 2-2 2" />;
}

export function IconClipped(props: IconProps) {
  return <StrokeIcon {...props} d="M2.75 3.75h10.5v8.5H2.75zM5 8h3.25M10.25 8h.01M11.75 8h.01" />;
}

export function IconPageScroll(props: IconProps) {
  return <StrokeIcon {...props} d="M2.5 8h11M4.5 6l-2 2 2 2M11.5 6l2 2-2 2" />;
}

export function IconNote(props: IconProps) {
  return <StrokeIcon {...props} d="M2.75 3.25h10.5v7.5H7.5l-2.75 2.5v-2.5h-2zM8 5.25v3.5M6.25 7h3.5" />;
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

export function IconMore(props: IconProps) {
  return <StrokeIcon {...props} d="M4 6.25 8 10.25l4-4" />;
}
