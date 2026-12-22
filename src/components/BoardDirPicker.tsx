import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import type { RemoteDirListing } from '../api/types';
import { Modal } from './Modal';
import { Button } from './ui';
import { Icon } from './Icons';
import { useApp } from '../store/AppContext';

/** 板端目录选择器：通过 SSH 浏览开发板文件系统，选择模型部署位置 */
export function BoardDirPicker({
  deviceId,
  initialPath,
  onSelect,
  onClose,
}: {
  deviceId: string;
  initialPath: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}) {
  const { toast } = useApp();
  const [cur, setCur] = useState(initialPath || '/');
  const [list, setList] = useState<RemoteDirListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [newDir, setNewDir] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(
    async (p: string) => {
      setLoading(true);
      try {
        const data = await api.deviceFs.list(deviceId, p);
        setList(data);
        setCur(data.path);
      } catch (e) {
        toast(e instanceof Error ? e.message : '读取板端目录失败', 'error');
      } finally {
        setLoading(false);
      }
    },
    [deviceId, toast],
  );

  useEffect(() => {
    void load(initialPath || '/');
  }, [initialPath, load]);

  const parent = () => {
    if (!list?.parent) return;
    void load(list.parent);
  };

  const createDir = async () => {
    const name = newDir.trim();
    if (!name) {
      toast('请输入新目录名称', 'warning');
      return;
    }
    const target = `${cur.replace(/\/+$/, '')}/${name}`;
    setCreating(true);
    try {
      const r = await api.deviceFs.mkdir(deviceId, target);
      setNewDir('');
      toast(`板端目录已创建：${r.path}`, 'success');
      await load(r.path);
    } catch (e) {
      toast(e instanceof Error ? e.message : '创建板端目录失败', 'error');
    } finally {
      setCreating(false);
    }
  };

  const dirs = (list?.entries || []).filter((x) => x.isDirectory);

  return (
    <Modal
      title="选择板端部署目录"
      onClose={onClose}
      width={560}
      footer={
        <>
          <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
            当前：{cur}{list ? `（${list.via === 'sftp' ? 'SFTP' : 'SSH 命令'}读取）` : ''}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="ghost" onClick={onClose}>取消</Button>
            <Button onClick={() => onSelect(cur)}>
              <Icon name="check" size={14} /> 选择当前目录
            </Button>
          </div>
        </>
      }
    >
      <div className="dir-bar">
        <Button variant="ghost" size="sm" onClick={parent} disabled={!list?.parent}>
          <Icon name="arrow-left" size={14} /> 上级
        </Button>
        <div className="dir-path">{cur}</div>
        <Button variant="ghost" size="sm" onClick={() => void load(cur)} disabled={loading}>
          <Icon name="refresh" size={14} /> 刷新
        </Button>
      </div>
      <div className="dir-list">
        {loading && <div className="empty">正在读取板端目录…</div>}
        {!loading && dirs.length === 0 && <div className="empty">当前目录下没有子目录</div>}
        {!loading &&
          dirs.map((d) => (
            <button key={d.path} className="dir-item" onClick={() => void load(d.path)}>
              <Icon name="folder" size={16} />
              <span>{d.name}</span>
              {!d.writable && (
                <span style={{ marginLeft: 'auto', fontSize: 10.5, color: 'var(--text-3)' }}>只读</span>
              )}
              <Icon name="chevron-right" size={14} style={{ marginLeft: 'auto', color: 'var(--text-3)' }} />
            </button>
          ))}
      </div>
      <div className="dir-create">
        <input
          className="input"
          placeholder={`在 ${cur} 下新建子目录名称`}
          value={newDir}
          onChange={(e) => setNewDir(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void createDir();
          }}
        />
        <Button variant="soft" onClick={() => void createDir()} disabled={creating}>
          <Icon name="plus" size={14} /> 新建目录
        </Button>
      </div>
    </Modal>
  );
}
