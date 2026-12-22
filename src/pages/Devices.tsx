import React, { useState } from 'react';
import { Badge, Button, GlassCard } from '../components/ui';
import { Icon } from '../components/Icons';
import { Modal } from '../components/Modal';
import { api } from '../api/client';
import type { Device, DeviceInput, DeviceOverrides } from '../api/types';
import { useApp } from '../store/AppContext';

function fmtTime(iso?: string): string {
  if (!iso) return '未知';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '未知' : d.toLocaleString();
}

interface FormState {
  name: string;
  ip: string;
  port: string;
  username: string;
  password: string;
  note: string;
  modelsDir: string;
}

const EMPTY_FORM: FormState = {
  name: '', ip: '', port: '22', username: 'root', password: '', note: '', modelsDir: '/userdata/models',
};

export function Devices() {
  const { devices, refreshDevices, currentDeviceId, setCurrentDeviceId, toast } = useApp();
  const [editing, setEditing] = useState<Device | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [overrideFor, setOverrideFor] = useState<Device | null>(null);
  const [ovForm, setOvForm] = useState({ os: '', npuDriver: '', rknnRuntime: '', models: '', currentTasks: '' });
  const [ovSaving, setOvSaving] = useState(false);
  const [deleting, setDeleting] = useState<Device | null>(null);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  };

  const openEdit = (d: Device) => {
    setEditing(d);
    setForm({
      name: d.name, ip: d.ip, port: String(d.port), username: d.username,
      password: '', note: d.note || '', modelsDir: d.modelsDir,
    });
    setShowForm(true);
  };

  const submitForm = async () => {
    if (saving) return;
    if (!form.name.trim()) { toast('设备名称不能为空', 'warning'); return; }
    if (!form.ip.trim()) { toast('设备 IP 地址不能为空', 'warning'); return; }
    if (!/^[^\s/]+$/.test(form.name.trim())) { /* 名称允许常规字符 */ }
    if (form.username.trim() !== 'root') {
      toast('权限不足：仅支持 root 账号 SSH 登录（不做 sudo 提权）', 'error');
      return;
    }
    if (!editing && !form.password) { toast('请填写 SSH 密码（仅支持密码认证）', 'warning'); return; }
    const port = Number(form.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) { toast('SSH 端口必须在 1-65535 之间', 'warning'); return; }
    const input: DeviceInput = {
      name: form.name.trim(), ip: form.ip.trim(), port, username: 'root',
      note: form.note.trim(), modelsDir: form.modelsDir.trim() || '/userdata/models',
    };
    if (form.password) input.password = form.password;
    setSaving(true);
    try {
      if (editing) {
        await api.devices.update(editing.id, input);
        toast('设备已更新', 'success');
      } else {
        const d = await api.devices.create(input);
        toast('设备已创建', 'success');
        setCurrentDeviceId(d.id);
      }
      await refreshDevices();
      setShowForm(false);
    } catch (e) {
      toast(e instanceof Error ? e.message : '保存设备失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const testConnection = async (d: Device) => {
    setBusyId(d.id);
    try {
      const r = await api.devices.test(d.id);
      toast(`${r.message}（延迟 ${r.latencyMs} ms）`, 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '连接测试失败', 'error');
    } finally {
      setBusyId('');
    }
  };

  const probe = async (d: Device) => {
    setBusyId(d.id);
    try {
      await api.devices.probe(d.id);
      await refreshDevices();
      toast('设备探测完成，已更新系统与运行时信息', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '设备探测失败', 'error');
    } finally {
      setBusyId('');
    }
  };

  const openOverrides = (d: Device) => {
    setOverrideFor(d);
    setOvForm({
      os: d.display.os, npuDriver: d.display.npuDriver, rknnRuntime: d.display.rknnRuntime,
      models: d.display.models.join(', '), currentTasks: d.display.currentTasks.join(', '),
    });
  };

  const saveOverrides = async () => {
    if (!overrideFor || ovSaving) return;
    const splitList = (s: string) => s.split(/[,，\n]/).map((x) => x.trim()).filter(Boolean);
    const payload: DeviceOverrides = {
      os: ovForm.os.trim(),
      npuDriver: ovForm.npuDriver.trim(),
      rknnRuntime: ovForm.rknnRuntime.trim(),
      models: splitList(ovForm.models),
      currentTasks: splitList(ovForm.currentTasks),
    };
    setOvSaving(true);
    try {
      await api.devices.overrides(overrideFor.id, payload);
      await refreshDevices();
      toast('手动覆盖信息已保存', 'success');
      setOverrideFor(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : '保存手动覆盖失败', 'error');
    } finally {
      setOvSaving(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api.devices.remove(deleting.id);
      await refreshDevices();
      toast('设备已删除', 'success');
      setDeleting(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : '删除设备失败', 'error');
    }
  };

  return (
    <div className="page-enter">
      <div className="page-head">
        <div>
          <h1>
            设备管理 <span className="grad">Devices</span>
          </h1>
          <p>为每台 RK3576 独立维护设备 ID、IP、SSH 配置、系统与 NPU/RKNN Runtime 版本、已部署模型和当前运行任务。</p>
        </div>
        <Button onClick={openCreate}>
          <Icon name="plus" size={15} /> 添加设备
        </Button>
      </div>

      {devices.length === 0 && (
        <GlassCard>
          <div className="empty">
            暂无设备。点击右上角「添加设备」录入 RK3576 的 IP、SSH 密码（仅支持 root 账号密码认证）。
          </div>
        </GlassCard>
      )}

      <div className="device-grid">
        {devices.map((d) => {
          const c = d.cache;
          const busy = busyId === d.id;
          return (
            <GlassCard key={d.id} className={`device-card ${currentDeviceId === d.id ? 'current' : ''}`}>
              <div className="card-head">
                <div className="card-title">
                  <span className="ico"><Icon name="board" size={14} /></span>
                  {d.name}
                  {currentDeviceId === d.id && <Badge tone="primary" style={{ marginLeft: 8 }}>当前设备</Badge>}
                </div>
                <Badge tone={c?.reachable ? 'success' : 'neutral'}>
                  <span className={`status-dot ${c?.reachable ? '' : 'offline'}`} style={{ marginRight: 6 }} />
                  {c?.reachable ? '最近探测可达' : '未探测/不可达'}
                </Badge>
              </div>
              <div className="card-body">
                <dl className="kv device-kv">
                  <dt>设备 ID</dt><dd className="mono">{d.id}</dd>
                  <dt>IP 地址</dt><dd>{d.ip}:{d.port}</dd>
                  <dt>SSH 配置</dt>
                  <dd>root · 密码认证 {d.hasPassword ? '（已设置，不显示明文）' : '（未设置）'}</dd>
                  <dt>系统版本</dt>
                  <dd>
                    {d.display.os || '未知'}
                    {d.display.osOverridden && <span className="tag" style={{ marginLeft: 6 }}>手动覆盖</span>}
                  </dd>
                  <dt>NPU 驱动</dt>
                  <dd>
                    {d.display.npuDriver || '未知'}
                    {d.display.npuDriverOverridden && <span className="tag" style={{ marginLeft: 6 }}>手动覆盖</span>}
                  </dd>
                  <dt>RKNN Runtime</dt>
                  <dd>
                    {d.display.rknnRuntime || '未知'}
                    {d.display.rknnRuntimeOverridden && <span className="tag" style={{ marginLeft: 6 }}>手动覆盖</span>}
                  </dd>
                  <dt>已部署模型</dt>
                  <dd>
                    {d.display.models.length
                      ? d.display.models.join('、')
                      : '无 / 未知'}
                    {d.display.modelsOverridden && <span className="tag" style={{ marginLeft: 6 }}>手动覆盖</span>}
                  </dd>
                  <dt>当前运行任务</dt>
                  <dd>
                    {d.display.currentTasks.length
                      ? d.display.currentTasks.join('、')
                      : '无 / 未知'}
                    {d.display.currentTasksOverridden && <span className="tag" style={{ marginLeft: 6 }}>手动覆盖</span>}
                  </dd>
                  <dt>板端模型目录</dt><dd className="mono">{d.modelsDir}</dd>
                  <dt>最近探测</dt><dd>{fmtTime(c?.probedAt)}{c?.error ? `（${c.error}）` : ''}</dd>
                </dl>

                <div className="device-actions">
                  <Button size="sm" variant="soft" onClick={() => void testConnection(d)} disabled={busy}>
                    <Icon name="wifi" size={13} /> 测试连接
                  </Button>
                  <Button size="sm" variant="soft" onClick={() => void probe(d)} disabled={busy}>
                    <Icon name={busy ? 'refresh' : 'search'} size={13} className={busy ? 'spin' : ''} /> 重新探测
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => openOverrides(d)}>
                    <Icon name="edit" size={13} /> 手动覆盖
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => openEdit(d)}>
                    <Icon name="settings" size={13} /> 编辑
                  </Button>
                  <Button size="sm" variant="danger-soft" onClick={() => setDeleting(d)}>
                    <Icon name="trash" size={13} /> 删除
                  </Button>
                </div>
              </div>
            </GlassCard>
          );
        })}
      </div>

      {showForm && (
        <Modal
          title={editing ? '编辑设备' : '添加设备'}
          onClose={() => setShowForm(false)}
          width={560}
          footer={
            <>
              <span style={{ fontSize: 12, color: 'var(--text-3)' }}>仅支持 root 账号密码认证，不支持 sudo 提权</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button variant="ghost" onClick={() => setShowForm(false)}>取消</Button>
                <Button onClick={() => void submitForm()} disabled={saving}>
                  <Icon name="check" size={14} /> {saving ? '保存中…' : '保存'}
                </Button>
              </div>
            </>
          }
        >
          <div className="form-grid">
            <label className="field">
              <span>设备名称</span>
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="例如：客厅 RK3576 开发板" />
            </label>
            <label className="field">
              <span>IP 地址</span>
              <input className="input" value={form.ip} onChange={(e) => setForm({ ...form, ip: e.target.value })} placeholder="例如：192.168.31.42" />
            </label>
            <label className="field">
              <span>SSH 端口</span>
              <input className="input" value={form.port} onChange={(e) => setForm({ ...form, port: e.target.value })} placeholder="22" />
            </label>
            <label className="field">
              <span>SSH 用户名（仅 root）</span>
              <input className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
            </label>
            <label className="field" style={{ gridColumn: '1 / -1' }}>
              <span>SSH 密码{editing ? '（留空表示不修改）' : ''}</span>
              <input
                className="input"
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder={editing ? '不修改请留空' : '仅用于后端 SSH 登录，不向前端回传明文'}
                autoComplete="new-password"
              />
            </label>
            <label className="field" style={{ gridColumn: '1 / -1' }}>
              <span>板端模型目录</span>
              <input className="input" value={form.modelsDir} onChange={(e) => setForm({ ...form, modelsDir: e.target.value })} placeholder="/userdata/models" />
            </label>
            <label className="field" style={{ gridColumn: '1 / -1' }}>
              <span>备注</span>
              <input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="可选" />
            </label>
          </div>
        </Modal>
      )}

      {overrideFor && (
        <Modal
          title={`手动覆盖设备信息 · ${overrideFor.name}`}
          onClose={() => setOverrideFor(null)}
          width={560}
          footer={
            <>
              <span style={{ fontSize: 12, color: 'var(--text-3)' }}>无法自动探测时手动填写；留空表示回退到自动探测值（未知）</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button variant="ghost" onClick={() => setOverrideFor(null)}>取消</Button>
                <Button onClick={() => void saveOverrides()} disabled={ovSaving}>
                  <Icon name="check" size={14} /> {ovSaving ? '保存中…' : '保存覆盖'}
                </Button>
              </div>
            </>
          }
        >
          <div className="form-grid">
            <label className="field" style={{ gridColumn: '1 / -1' }}>
              <span>系统版本</span>
              <input className="input" value={ovForm.os} onChange={(e) => setOvForm({ ...ovForm, os: e.target.value })} placeholder="例如：Linux 6.1.75 aarch64 / Debian 12" />
            </label>
            <label className="field">
              <span>NPU 驱动版本</span>
              <input className="input" value={ovForm.npuDriver} onChange={(e) => setOvForm({ ...ovForm, npuDriver: e.target.value })} placeholder="例如：0.9.8" />
            </label>
            <label className="field">
              <span>RKNN Runtime 版本</span>
              <input className="input" value={ovForm.rknnRuntime} onChange={(e) => setOvForm({ ...ovForm, rknnRuntime: e.target.value })} placeholder="例如：1.6.0" />
            </label>
            <label className="field" style={{ gridColumn: '1 / -1' }}>
              <span>已部署模型列表（逗号分隔）</span>
              <input className="input" value={ovForm.models} onChange={(e) => setOvForm({ ...ovForm, models: e.target.value })} placeholder="例如：qwen2.5.rknn, yolov8n.rknn" />
            </label>
            <label className="field" style={{ gridColumn: '1 / -1' }}>
              <span>当前运行任务（逗号分隔）</span>
              <input className="input" value={ovForm.currentTasks} onChange={(e) => setOvForm({ ...ovForm, currentTasks: e.target.value })} placeholder="例如：rkllm_server" />
            </label>
          </div>
        </Modal>
      )}

      {deleting && (
        <Modal
          title="删除设备"
          onClose={() => setDeleting(null)}
          width={420}
          footer={
            <div style={{ display: 'flex', gap: 8 }}>
              <Button variant="ghost" onClick={() => setDeleting(null)}>取消</Button>
              <Button variant="danger-soft" onClick={() => void remove()}>
                <Icon name="trash" size={14} /> 确认删除
              </Button>
            </div>
          }
        >
          <p style={{ fontSize: 13, lineHeight: 1.8, color: 'var(--text-2)' }}>
            确定删除设备「{deleting.name}」（{deleting.ip}）吗？删除后其 SSH 密码、探测缓存与部署前检查记录将一并移除。
          </p>
        </Modal>
      )}
    </div>
  );
}
