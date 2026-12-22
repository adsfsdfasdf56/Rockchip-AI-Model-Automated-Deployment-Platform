import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import type { DirList } from '../api/types';
import { Modal } from './Modal';
import { Button } from './ui';
import { Icon } from './Icons';
import { useApp } from '../store/AppContext';

export function DirPicker({
  initialPath,
  onSelect,
  onClose,
}: {
  initialPath: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}) {
  const { toast } = useApp();
  const [cur, setCur] = useState(initialPath || '.');
  const [list, setList] = useState<DirList | null>(null);
  const [loading, setLoading] = useState(false);
  const [newDir, setNewDir] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async (p: string) => {
    setLoading(true);
    try {
      const data = await api.fs.list(p === '.' ? '' : p);
      setList(data);
      setCur(data.path);
    } catch (e) {
      toast(e instanceof Error ? e.message : '读取目录失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { void load(initialPath || '.'); }, [initialPath, load]);

  const parent = () => {
    if (!cur || cur === '.') return;
    const parts = cur.split('/');
    parts.pop();
    void load(parts.join('/') || '.');
  };

  const createDir = async () => {
    const name = newDir.trim();
    if (!name) {
      toast('请输入新目录名称', 'warning');
      return;
    }
    setCreating(true);
    try {
      const r = await api.fs.mkdir(cur === '.' ? '' : cur, name);
      setNewDir('');
      toast(`目录已创建：${r.path}`, 'success');
      await load(r.path);
    } catch (e) {
      toast(e instanceof Error ? e.message : '创建目录失败', 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal
      title="选择保存目录"
      onClose={onClose}
      width={560}
      footer={
        <>
          <span style={{ fontSize: 12, color: 'var(--text-3)' }}>根目录：{list?.root || 'data/models'}（仅可选择根目录内的路径）</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="ghost" onClick={onClose}>取消</Button>
            <Button onClick={() => onSelect(cur === '.' ? '' : cur)} disabled={!list?.writable}>
              <Icon name="check" size={14} /> 选择当前目录
            </Button>
          </div>
        </>
      }
    >
      <div className="dir-bar">
        <Button variant="ghost" size="sm" onClick={parent} disabled={!cur || cur === '.'}>
          <Icon name="arrow-left" size={14} /> 上级
        </Button>
        <div className="dir-path">/{cur === '.' ? '' : cur}</div>
        <Button variant="ghost" size="sm" onClick={() => void load(cur)} disabled={loading}>
          <Icon name="refresh" size={14} /> 刷新
        </Button>
      </div>
      <div className="dir-list">
        {loading && <div className="empty">正在读取目录…</div>}
        {!loading && list && list.dirs.length === 0 && <div className="empty">当前目录下没有子目录</div>}
        {!loading && list?.dirs.map((d) => (
          <button key={d.path} className="dir-item" onClick={() => void load(d.path)}>
            <Icon name="folder" size={16} />
            <span>{d.name}</span>
            <Icon name="chevron-right" size={14} style={{ marginLeft: 'auto', color: 'var(--text-3)' }} />
          </button>
        ))}
      </div>
      <div className="dir-create">
        <input
          className="input"
          placeholder="新建子目录名称"
          value={newDir}
          onChange={(e) => setNewDir(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void createDir(); }}
        />
        <Button variant="soft" onClick={() => void createDir()} disabled={creating}>
          <Icon name="plus" size={14} /> 新建目录
        </Button>
      </div>
    </Modal>
  );
}
