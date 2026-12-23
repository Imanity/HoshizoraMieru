import { type ReactNode, useEffect, useRef } from 'react';
import { Icon } from './icons.tsx';

/** 居中的长文对话框：内容可滚动，操作固定在底部。点击空白处或按 Esc 关闭 */
export function Dialog({
  title,
  actions,
  children,
  onClose,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  onClose(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: 点击空白处关闭，键盘用户可按 Esc
    <dialog
      ref={dialog}
      className="sheet"
      aria-label={title}
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current.close()}
    >
      <div className="sheet-body">
        <h2>{title}</h2>
        {children}
      </div>
      {actions && <div className="sheet-actions">{actions}</div>}
      <button
        type="button"
        className="icon-button"
        aria-label="关闭"
        onClick={() => dialog.current?.close()}
      >
        <Icon name="close" />
      </button>
    </dialog>
  );
}
