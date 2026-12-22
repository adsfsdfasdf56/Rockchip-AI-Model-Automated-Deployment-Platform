import React from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icons';

export function Modal({
  title,
  onClose,
  children,
  footer,
  width = 520,
}: {
  title: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
}) {
  // 通过 Portal 挂到 body：避免页面容器（page-enter 动画 transform / 毛玻璃）成为 fixed 定位的包含块导致弹窗偏移
  return createPortal(
    <div className="modal-wrap">
      <div className="modal-mask" onClick={onClose} />
      <div className="modal" style={{ width }} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div style={{ fontSize: 15, fontWeight: 700 }}>{title}</div>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="关闭">
            <Icon name="x" size={15} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
