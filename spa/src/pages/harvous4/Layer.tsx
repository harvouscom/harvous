/** Something over the page: a card in the middle on a computer, a sheet from the bottom on a phone. */
import { useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Drawer, DrawerContent } from '@/components/ui/drawer';
import { useProtoShell } from '../../layouts/proto-shell-context';
import { useProtoDialogFocus } from '../../hooks/useProtoDialogFocus';

type Props = { label: string; onClose: () => void; children: ReactNode; foot?: ReactNode; width?: number };

function Card({ label, onClose, children, foot, width }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useProtoDialogFocus({ open: true, dialogRef: ref, onDismiss: onClose });
  return createPortal(
    <div
      className="h4-settings h4-layer__veil"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className="h4-layer h4-layer--card"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        style={width ? { ['--h4-layer-w' as string]: `${width}px` } : undefined}
      >
        <div className="h4-layer__body">{children}</div>
        {foot ? <footer className="h4-layer__foot">{foot}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}

export default function Layer(props: Props) {
  const { isMobileSidebar } = useProtoShell();
  return <LayerOn phone={isMobileSidebar} {...props} />;
}

/** For a page outside the app's shell, which says itself whether it is on a phone. */
export function LayerOn({ phone, ...props }: Props & { phone: boolean }) {
  if (!phone) return <Card {...props} />;
  const { label, onClose, children, foot } = props;
  return (
    <Drawer.Root open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DrawerContent
        onOverlayClick={onClose}
        overlayClassName="proto-settings-sheet-overlay"
        className="h4-settings h4-half h4-layer h4-layer--sheet"
        aria-describedby={undefined}
      >
        <Drawer.Title className="h4-half__title">{label}</Drawer.Title>
        <span className="h4-half__grip" aria-hidden />
        <div className="h4-layer__body">{children}</div>
        {foot ? <footer className="h4-layer__foot">{foot}</footer> : null}
      </DrawerContent>
    </Drawer.Root>
  );
}
