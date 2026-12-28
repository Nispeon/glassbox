import type { SVGProps } from 'react';
import type { StepRuntimeStatus } from '../../core/types.js';

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> {
  size?: number;
}

const BASE_ICON_PROPS: SVGProps<SVGSVGElement> = {
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: 'false',
};

function mergeClassName(base: string, extra?: string): string {
  return extra ? `${base} ${extra}` : base;
}

/** Back arrow icon (browser navigation). */
export function ArrowLeftIcon({ size = 16, className, ...props }: IconProps) {
  return (
    <svg
      {...BASE_ICON_PROPS}
      width={size}
      height={size}
      className={mergeClassName('gb-icon', className)}
      {...props}
    >
      <path d="M13 8H3.5" />
      <path d="M7.5 4L3.5 8l4 4" />
    </svg>
  );
}

/** Forward arrow icon (browser navigation). */
export function ArrowRightIcon({ size = 16, className, ...props }: IconProps) {
  return (
    <svg
      {...BASE_ICON_PROPS}
      width={size}
      height={size}
      className={mergeClassName('gb-icon', className)}
      {...props}
    >
      <path d="M3 8h9.5" />
      <path d="M8.5 4l4 4-4 4" />
    </svg>
  );
}

/** Circular reload icon (browser refresh). */
export function ReloadIcon({ size = 16, className, ...props }: IconProps) {
  return (
    <svg
      {...BASE_ICON_PROPS}
      width={size}
      height={size}
      className={mergeClassName('gb-icon', className)}
      {...props}
    >
      <path d="M13 8a5 5 0 1 1-1.35-3.42" />
      <path d="M13 2.5v2.75h-2.75" />
    </svg>
  );
}

/** Cross/close icon (dismiss modals, stop loading). */
export function CloseIcon({ size = 16, className, ...props }: IconProps) {
  return (
    <svg
      {...BASE_ICON_PROPS}
      width={size}
      height={size}
      className={mergeClassName('gb-icon', className)}
      {...props}
    >
      <path d="M4 4l8 8" />
      <path d="M12 4l-8 8" />
    </svg>
  );
}

/** Collapse left sidebar panel icon. */
export function PanelLeftCloseIcon({ size = 16, className, ...props }: IconProps) {
  return (
    <svg
      {...BASE_ICON_PROPS}
      width={size}
      height={size}
      className={mergeClassName('gb-icon', className)}
      {...props}
    >
      <rect x="2.25" y="2.75" width="11.5" height="10.5" rx="1.75" />
      <path d="M6 2.75v10.5" />
      <path d="M10.75 6.25L8.75 8l2 1.75" />
    </svg>
  );
}

/** Expand left sidebar panel icon. */
export function PanelLeftOpenIcon({ size = 16, className, ...props }: IconProps) {
  return (
    <svg
      {...BASE_ICON_PROPS}
      width={size}
      height={size}
      className={mergeClassName('gb-icon', className)}
      {...props}
    >
      <rect x="2.25" y="2.75" width="11.5" height="10.5" rx="1.75" />
      <path d="M6 2.75v10.5" />
      <path d="M8.75 6.25L10.75 8l-2 1.75" />
    </svg>
  );
}

/** Right-pointing chevron for collapsible drawers (rotates via CSS when open). */
export function ChevronRightIcon({
  size = 16,
  open = false,
  className,
  ...props
}: IconProps & { open?: boolean }) {
  return (
    <svg
      {...BASE_ICON_PROPS}
      width={size}
      height={size}
      className={mergeClassName(
        open ? 'gb-icon gb-chevron gb-chevron--open' : 'gb-icon gb-chevron',
        className,
      )}
      {...props}
    >
      <path d="M6 4l4 4-4 4" />
    </svg>
  );
}

/** Plus icon (zoom in, add line selection). */
export function PlusIcon({ size = 16, className, ...props }: IconProps) {
  return (
    <svg
      {...BASE_ICON_PROPS}
      width={size}
      height={size}
      className={mergeClassName('gb-icon', className)}
      {...props}
    >
      <path d="M8 3.25v9.5" />
      <path d="M3.25 8h9.5" />
    </svg>
  );
}

/** Minus icon (zoom out). */
export function MinusIcon({ size = 16, className, ...props }: IconProps) {
  return (
    <svg
      {...BASE_ICON_PROPS}
      width={size}
      height={size}
      className={mergeClassName('gb-icon', className)}
      {...props}
    >
      <path d="M3.25 8h9.5" />
    </svg>
  );
}

/** Non-color-only status icon for transport step pills. */
export function StepStatusIcon({
  status,
  size = 12,
  className,
  ...props
}: IconProps & { status: StepRuntimeStatus }) {
  const baseClass = `gb-icon gb-step-status-svg gb-step-status-svg--${status}`;
  switch (status) {
    case 'running':
      return (
        <svg
          {...BASE_ICON_PROPS}
          strokeWidth={2}
          width={size}
          height={size}
          className={mergeClassName(baseClass, className)}
          {...props}
        >
          <circle cx="8" cy="8" r="5.5" strokeOpacity="0.3" />
          <path d="M8 2.5A5.5 5.5 0 0 1 13.5 8" />
        </svg>
      );
    case 'paused':
      return (
        <svg
          {...BASE_ICON_PROPS}
          strokeWidth={1.75}
          width={size}
          height={size}
          className={mergeClassName(baseClass, className)}
          {...props}
        >
          <circle cx="8" cy="8" r="5.5" fill="currentColor" fillOpacity="0.2" />
          <path d="M5.5 8.1l1.7 1.7L10.6 6.2" />
        </svg>
      );
    case 'failed':
      return (
        <svg
          {...BASE_ICON_PROPS}
          strokeWidth={1.75}
          width={size}
          height={size}
          className={mergeClassName(baseClass, className)}
          {...props}
        >
          <circle cx="8" cy="8" r="5.5" fill="currentColor" fillOpacity="0.2" />
          <path d="M5.9 5.9l4.2 4.2" />
          <path d="M10.1 5.9l-4.2 4.2" />
        </svg>
      );
    case 'pending':
      return (
        <svg
          {...BASE_ICON_PROPS}
          strokeWidth={1.6}
          width={size}
          height={size}
          className={mergeClassName(baseClass, className)}
          {...props}
        >
          <circle cx="8" cy="8" r="4.5" strokeOpacity="0.85" />
        </svg>
      );
  }
}
